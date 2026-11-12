import crypto from 'crypto';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import { AdminPasskey } from './passkey.model.js';
import { consumeFreshTotpCode } from '../totp/totp.route.js';
import { config } from '../../utils/configLoader.js';
import { logger } from '../../utils/logger.js';
import { timingSafeEqual } from '../../middlewares/apiKeyAuth.js';
import {
  adminAccessComplete,
  adminCookieBase,
  adminCookieName,
  grantAdminAccess,
  regenerateSession,
  saveSession,
} from '../../utils/adminSession.js';

const router = Router();

const CHALLENGE_TTL_MS = 5 * 60 * 1000;

// A logged-in session may add a passkey only after a fresh TOTP code.
// The same window as the WebAuthn challenge: long enough to finish, not a day.
const REGISTER_TOTP_TTL_MS = 5 * 60 * 1000;

// Bump this when registration options change. A ceremony stays in the
// session for five minutes, and reloading the page would otherwise keep
// sending the options that the phone already rejected.
const CEREMONY_VERSION = 2;

// ES256 only. Psono on iOS creates a P-256 key and cancels the request
// unless ES256 is offered. Windows does not skip an algorithm the phone
// cannot use: RS256, EdDSA, or ML-DSA fails the QR flow when the phone
// confirms, after "Device connected".
const SUPPORTED_ALGORITHMS = [-7];
const USER_HANDLE_MAX_BYTES = 64;

const passkeyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: 'Too many attempts, please try again later.',
});

const GENERIC_ERROR = "Clé d'accès refusée. Veuillez réessayer.";

function passkeyUserId(username) {
  // UTF-8, never a raw digest. Psono reads this handle after "Add passkey"
  // and rejects an empty one. The Windows QR path turns a non-UTF-8 handle
  // into an empty value, then reports a generic failure.
  const text = Buffer.from(`las-admin:${username}`, 'utf8');
  if (text.length <= USER_HANDLE_MAX_BYTES) return new Uint8Array(text);
  return new Uint8Array(
    Buffer.from(crypto.createHash('sha256').update(text).digest('hex'), 'utf8'),
  );
}

function readField(body, name) {
  const raw = body?.[name];
  return Array.isArray(raw) ? raw[raw.length - 1] : raw;
}

function readCredential(body) {
  const raw = readField(body, 'credential');
  if (typeof raw !== 'string' || !raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function registerTotpFresh(req) {
  const at = req.session?.passkeyRegisterTotpAt;
  return typeof at === 'number' && Date.now() - at < REGISTER_TOTP_TTL_MS;
}

function setupTokenOk(req) {
  if (!config.totpSetupToken) return true;
  if (req.session.setupAuthorized === true) return true;
  const token = readField(req.body, 'token');
  return timingSafeEqual(config.totpSetupToken, typeof token === 'string' ? token : '');
}

function reusableCeremony(req, kind, username) {
  const ceremony = req.session.passkeyCeremony;
  if (!ceremony || ceremony.version !== CEREMONY_VERSION) return null;
  if (ceremony.kind !== kind || ceremony.username !== username) return null;
  if (typeof ceremony.expiresAt !== 'number' || ceremony.expiresAt <= Date.now())
    return null;
  if (!ceremony.options?.challenge) return null;
  return ceremony;
}

async function registrationOptions(username) {
  const existing = await AdminPasskey.find({ adminUsername: username }).lean();
  return generateRegistrationOptions({
    rpName: config.passkeyRpName,
    rpID: config.passkeyRpId,
    userName: username,
    userID: passkeyUserId(username),
    userDisplayName: username,
    timeout: CHALLENGE_TTL_MS,
    attestationType: 'none',
    supportedAlgorithmIDs: SUPPORTED_ALGORITHMS,
    // Preferred, not required. Psono still creates a discoverable credential
    // and sets the user-verified flag. A hard requirement is what the hybrid
    // transport rejects once the phone has accepted the QR code.
    authenticatorSelection: {
      residentKey: 'preferred',
      userVerification: 'preferred',
    },
    excludeCredentials: existing.map((cred) => ({
      id: cred.credentialId,
      transports: cred.transports,
    })),
  });
}

async function authenticationOptions(username) {
  const existing = await AdminPasskey.find({ adminUsername: username }).lean();
  return generateAuthenticationOptions({
    rpID: config.passkeyRpId,
    timeout: CHALLENGE_TTL_MS,
    userVerification: 'required',
    allowCredentials: existing.map((cred) => ({
      id: cred.credentialId,
      transports: cred.transports,
    })),
  });
}

async function beginCeremony(req, kind, username) {
  const existing = reusableCeremony(req, kind, username);
  if (existing) {
    return { ...existing.options, timeout: existing.expiresAt - Date.now() };
  }
  const options =
    kind === 'registration'
      ? await registrationOptions(username)
      : await authenticationOptions(username);
  req.session.passkeyCeremony = {
    version: CEREMONY_VERSION,
    kind,
    username,
    expiresAt: Date.now() + CHALLENGE_TTL_MS,
    options,
  };
  await saveSession(req);
  return options;
}

function takeCeremony(req, kind, username) {
  const ceremony = reusableCeremony(req, kind, username);
  delete req.session.passkeyCeremony;
  return ceremony;
}

function safeOptionsJson(options) {
  return JSON.stringify(options).replace(/</g, '\\u003c');
}

function renderLogin(res, options, error, status = 200) {
  return res.status(status).render('passkey-login', {
    optionsJson: safeOptionsJson(options),
    error,
  });
}

function renderRegister(
  res,
  { options, error, askToken, adding, needTotp, status = 200 },
) {
  return res.status(status).render('passkey-register', {
    optionsJson: options ? safeOptionsJson(options) : '',
    error,
    askToken,
    adding,
    needTotp: Boolean(needTotp),
  });
}

async function loginContext(req) {
  if (adminAccessComplete(req.session)) return { redirect: '/' };
  if (!req.session?.pendingTotp || !req.session?.pendingUsername) {
    return { redirect: '/totp/verify' };
  }
  const username = req.session.pendingUsername;
  const count = await AdminPasskey.countDocuments({ adminUsername: username });
  if (count === 0) return { redirect: '/passkey/register' };
  return { username };
}

async function registerContext(req) {
  if (adminAccessComplete(req.session)) {
    return {
      username: req.session.adminUsername,
      adding: true,
      askToken: false,
      // The session already proved TOTP once, up to a day ago. Adding a key
      // must prove it again, or a stolen session can plant a passkey.
      needTotp: !registerTotpFresh(req),
    };
  }
  if (!req.session?.pendingTotp || !req.session?.pendingUsername) {
    return { redirect: '/totp/verify' };
  }
  const username = req.session.pendingUsername;
  const count = await AdminPasskey.countDocuments({ adminUsername: username });
  if (count > 0) return { redirect: '/passkey/login' };
  return {
    username,
    adding: false,
    askToken: Boolean(config.totpSetupToken) && req.session.setupAuthorized !== true,
  };
}

router.get('/login', async (req, res, next) => {
  try {
    const ctx = await loginContext(req);
    if (ctx.redirect) return res.redirect(ctx.redirect);
    const options = await beginCeremony(req, 'authentication', ctx.username);
    return renderLogin(res, options);
  } catch (err) {
    next(err);
  }
});

router.post('/login', passkeyLimiter, async (req, res, next) => {
  try {
    const ctx = await loginContext(req);
    if (ctx.redirect) return res.redirect(ctx.redirect);

    const credential = readCredential(req.body);
    const ceremony = takeCeremony(req, 'authentication', ctx.username);
    if (!credential || !ceremony) {
      const options = await beginCeremony(req, 'authentication', ctx.username);
      return renderLogin(
        res,
        options,
        'La vérification a expiré. Veuillez réessayer.',
        400,
      );
    }

    const stored = await AdminPasskey.findOne({
      credentialId: credential.id,
      adminUsername: ctx.username,
    });
    if (!stored) {
      logger.warn({ username: ctx.username }, '[PASSKEY-LOGIN] Unknown credential');
      const options = await beginCeremony(req, 'authentication', ctx.username);
      return renderLogin(res, options, GENERIC_ERROR, 401);
    }

    let verification;
    try {
      verification = await verifyAuthenticationResponse({
        response: credential,
        expectedChallenge: ceremony.options.challenge,
        expectedOrigin: config.passkeyOrigins,
        expectedRPID: config.passkeyRpId,
        requireUserVerification: true,
        credential: {
          id: stored.credentialId,
          publicKey: new Uint8Array(Buffer.from(stored.publicKey)),
          counter: stored.counter,
          transports: stored.transports,
        },
      });
    } catch (err) {
      logger.warn({ err, username: ctx.username }, '[PASSKEY-LOGIN] Verification failed');
      const options = await beginCeremony(req, 'authentication', ctx.username);
      return renderLogin(res, options, GENERIC_ERROR, 401);
    }

    if (!verification.verified || !verification.authenticationInfo.userVerified) {
      const options = await beginCeremony(req, 'authentication', ctx.username);
      return renderLogin(res, options, GENERIC_ERROR, 401);
    }

    await AdminPasskey.updateOne(
      { _id: stored._id },
      {
        counter: verification.authenticationInfo.newCounter,
        lastUsedAt: new Date(),
      },
    );

    await regenerateSession(req);
    grantAdminAccess(req.session, ctx.username);
    await saveSession(req);

    logger.info({ username: ctx.username }, '[PASSKEY-LOGIN] Accepted');
    return res.redirect('/');
  } catch (err) {
    next(err);
  }
});

router.get('/register', async (req, res, next) => {
  try {
    const ctx = await registerContext(req);
    if (ctx.redirect) return res.redirect(ctx.redirect);
    if (ctx.needTotp) {
      return renderRegister(res, {
        askToken: false,
        adding: true,
        needTotp: true,
      });
    }
    const options = await beginCeremony(req, 'registration', ctx.username);
    return renderRegister(res, {
      options,
      askToken: ctx.askToken,
      adding: ctx.adding,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/register', passkeyLimiter, async (req, res, next) => {
  try {
    const ctx = await registerContext(req);
    if (ctx.redirect) return res.redirect(ctx.redirect);

    if (ctx.needTotp) {
      const accepted = await consumeFreshTotpCode(readField(req.body, 'code'));
      if (!accepted) {
        logger.warn({ username: ctx.username }, '[PASSKEY-REGISTER] TOTP rejected');
        return renderRegister(res, {
          askToken: false,
          adding: true,
          needTotp: true,
          status: 401,
          error: 'Code invalide. Veuillez réessayer.',
        });
      }
      req.session.passkeyRegisterTotpAt = Date.now();
      await saveSession(req);
      logger.info({ username: ctx.username }, '[PASSKEY-REGISTER] TOTP accepted');
      return res.redirect('/passkey/register');
    }

    if (!ctx.adding && !setupTokenOk(req)) {
      logger.warn({ username: ctx.username }, '[PASSKEY-REGISTER] Rejected setup token');
      const options = await beginCeremony(req, 'registration', ctx.username);
      return renderRegister(res, {
        options,
        askToken: true,
        adding: false,
        status: 403,
        error: 'Jeton de configuration invalide.',
      });
    }

    const credential = readCredential(req.body);
    const ceremony = takeCeremony(req, 'registration', ctx.username);
    if (!credential || !ceremony) {
      const options = await beginCeremony(req, 'registration', ctx.username);
      return renderRegister(res, {
        options,
        askToken: ctx.askToken,
        adding: ctx.adding,
        status: 400,
        error: 'La vérification a expiré. Veuillez réessayer.',
      });
    }

    let verification;
    try {
      verification = await verifyRegistrationResponse({
        response: credential,
        expectedChallenge: ceremony.options.challenge,
        expectedOrigin: config.passkeyOrigins,
        expectedRPID: config.passkeyRpId,
        requireUserVerification: true,
        supportedAlgorithmIDs: SUPPORTED_ALGORITHMS,
      });
    } catch (err) {
      logger.warn(
        { err, username: ctx.username },
        '[PASSKEY-REGISTER] Verification failed',
      );
      const options = await beginCeremony(req, 'registration', ctx.username);
      return renderRegister(res, {
        options,
        askToken: ctx.askToken,
        adding: ctx.adding,
        status: 401,
        error: GENERIC_ERROR,
      });
    }

    if (!verification.verified || !verification.registrationInfo.userVerified) {
      const options = await beginCeremony(req, 'registration', ctx.username);
      return renderRegister(res, {
        options,
        askToken: ctx.askToken,
        adding: ctx.adding,
        status: 401,
        error: GENERIC_ERROR,
      });
    }

    const created = verification.registrationInfo.credential;
    try {
      await AdminPasskey.create({
        credentialId: created.id,
        publicKey: Buffer.from(created.publicKey),
        counter: created.counter,
        transports: created.transports ?? [],
        adminUsername: ctx.username,
        lastUsedAt: new Date(),
      });
    } catch (err) {
      if (err?.code !== 11000) throw err;
      logger.warn(
        { username: ctx.username },
        '[PASSKEY-REGISTER] Credential already stored',
      );
      const options = await beginCeremony(req, 'registration', ctx.username);
      return renderRegister(res, {
        options,
        askToken: ctx.askToken,
        adding: ctx.adding,
        status: 409,
        error: 'Cette clé est déjà enregistrée.',
      });
    }

    if (ctx.adding) {
      delete req.session.passkeyRegisterTotpAt;
      await saveSession(req);
      logger.info(
        { username: ctx.username },
        '[PASSKEY-REGISTER] Additional passkey stored',
      );
      return res.redirect('/');
    }

    await regenerateSession(req);
    grantAdminAccess(req.session, ctx.username);
    await saveSession(req);

    logger.info({ username: ctx.username }, '[PASSKEY-REGISTER] Enrolled');
    return res.redirect('/');
  } catch (err) {
    next(err);
  }
});

router.post('/logout', (req, res, next) => {
  req.session.destroy((err) => {
    if (err) return next(err);
    res.clearCookie(adminCookieName, adminCookieBase);
    return res.redirect('/totp/verify');
  });
});

export default router;
