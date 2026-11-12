import { Router } from 'express';
import * as OTPAuth from 'otpauth';
import QRCode from 'qrcode';
import rateLimit from 'express-rate-limit';
import { Totp } from './totp.model.js';
import { AdminPasskey } from '../passkey/passkey.model.js';
import { logger } from '../../utils/logger.js';
import { config } from '../../utils/configLoader.js';
import { timingSafeEqual } from '../../middlewares/apiKeyAuth.js';
import { canonicalAdminUsername } from '../../utils/adminUser.js';
import {
  adminAccessComplete,
  regenerateSession,
  saveSession,
} from '../../utils/adminSession.js';

const router = Router();

/**
 * Rate limiter for TOTP endpoints to prevent brute-force of 6-digit codes.
 * 6 digits = 1 000 000 combinations; 5 attempts per 15 min makes brute-force infeasible.
 */
const totpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: 'Too many attempts, please try again later.',
});

const ISSUER = 'LuxAnimaStudio';
const TOTP_WINDOW = 2; // ±2 time-steps (±60 s) to tolerate clock drift
const TOTP_PERIOD = 30;

/**
 * Sanitise the 6-digit code coming from the form:
 *  - trim surrounding whitespace
 *  - strip any inner spaces (some apps display "123 456")
 *  - left-pad with zeros so "1234" → "001234"
 */
function sanitizeCode(raw) {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/\s/g, '').padStart(6, '0');
}

function setupTokenOk(provided) {
  if (!config.totpSetupToken) return true;
  return timingSafeEqual(
    config.totpSetupToken,
    typeof provided === 'string' ? provided : '',
  );
}

function totpFor(secretBase32) {
  const env = process.env.NODE_ENV || 'development';
  return new OTPAuth.TOTP({
    issuer: ISSUER,
    label: env,
    algorithm: 'SHA1',
    digits: 6,
    period: TOTP_PERIOD,
    secret: OTPAuth.Secret.fromBase32(secretBase32),
  });
}

/**
 * Returns the absolute 30s step the code matched, or null.
 * `timestamp` is passed in so the step we store is the one validate used.
 */
function matchedStep(secretBase32, code) {
  const timestamp = Date.now();
  const delta = totpFor(secretBase32).validate({
    token: code,
    window: TOTP_WINDOW,
    timestamp,
  });
  if (delta === null) return null;
  return Math.floor(timestamp / 1000 / TOTP_PERIOD) + delta;
}

async function consumeStep(id, step) {
  return Totp.findOneAndUpdate(
    {
      _id: id,
      $or: [
        { lastAcceptedStep: { $lt: step } },
        { lastAcceptedStep: { $exists: false } },
      ],
    },
    { $set: { lastAcceptedStep: step } },
    { new: true },
  );
}

/**
 * Checks the shared admin code and consumes its time step.
 * A code already used for login cannot be reused to add a passkey, and the reverse.
 * Returns false for a bad code and for a replay. Callers must not distinguish them.
 */
export async function consumeFreshTotpCode(rawCode) {
  const code = sanitizeCode(rawCode);
  if (!code) return false;
  const secrets = await Totp.find();
  let matched = null;
  for (const entry of secrets) {
    const step = matchedStep(entry.secret, code);
    if (step !== null) {
      matched = { id: entry._id, step };
      break;
    }
  }
  if (!matched) return false;
  return Boolean(await consumeStep(matched.id, matched.step));
}

async function passkeyNextPath(username) {
  const count = await AdminPasskey.countDocuments({ adminUsername: username });
  return count === 0 ? '/passkey/register' : '/passkey/login';
}

function renderTokenForm(res, { error, status = 200 } = {}) {
  return res.status(status).render('totp-setup', { needToken: true, error });
}

async function renderQr(req, res, { error, username = '' } = {}) {
  let secretBase32 = req.session.pendingTotpSecret;
  if (!secretBase32) {
    secretBase32 = new OTPAuth.Secret().base32;
    req.session.pendingTotpSecret = secretBase32;
    logger.debug('[TOTP-SETUP] Generated new secret');
  } else {
    logger.debug('[TOTP-SETUP] Reusing existing pending secret from session');
  }

  const qrDataUrl = await QRCode.toDataURL(totpFor(secretBase32).toString());
  return res.render('totp-setup', {
    needToken: false,
    qrDataUrl,
    secret: secretBase32,
    error,
    username,
  });
}

// ─── GET /totp/setup ────────────────────────────────────────────────────────
// Blocked once a TOTP secret exists. The setup token is entered in the form,
// never read from the query string (that landed in logs, history, Referer).
router.get('/setup', async (req, res, next) => {
  try {
    const count = await Totp.countDocuments();
    if (count > 0) {
      return res.redirect('/totp/verify');
    }

    if (config.totpSetupToken && !req.session.setupAuthorized) {
      return renderTokenForm(res);
    }

    logger.info('[TOTP-SETUP] Rendering setup page');
    return renderQr(req, res);
  } catch (err) {
    next(err);
  }
});

// ─── POST /totp/setup ───────────────────────────────────────────────────────
// First a token (when configured), then a username + code. Success does not
// open the back office: it only marks TOTP pending and continues to passkey.
router.post('/setup', totpLimiter, async (req, res, next) => {
  try {
    const count = await Totp.countDocuments();
    if (count > 0) {
      return res.redirect('/totp/verify');
    }

    const rawCode = req.body?.code;
    const codePresent = typeof rawCode === 'string' && rawCode.trim() !== '';

    if (!codePresent) {
      if (!setupTokenOk(req.body?.token)) {
        logger.warn('[TOTP-SETUP] Rejected setup token');
        return renderTokenForm(res, {
          status: 403,
          error: 'Jeton de configuration invalide.',
        });
      }
      await regenerateSession(req);
      if (config.totpSetupToken) req.session.setupAuthorized = true;
      await saveSession(req);
      return res.redirect('/totp/setup');
    }

    if (
      config.totpSetupToken &&
      !req.session.setupAuthorized &&
      !setupTokenOk(req.body?.token)
    ) {
      logger.warn('[TOTP-SETUP] Rejected code post without setup token');
      return renderTokenForm(res, {
        status: 403,
        error: 'Jeton de configuration invalide.',
      });
    }

    const pendingSecret = req.session.pendingTotpSecret;
    if (!pendingSecret) {
      logger.warn(
        '[TOTP-SETUP] No pendingTotpSecret in session — redirecting to GET /setup',
      );
      return res.redirect('/totp/setup');
    }

    const username = canonicalAdminUsername(req.body?.username);
    const step = matchedStep(pendingSecret, sanitizeCode(rawCode));
    if (!username || step === null) {
      logger.warn({ usernameValid: Boolean(username) }, '[TOTP-SETUP] Rejected');
      return renderQr(req, res, {
        error: "Nom d'utilisateur ou code invalide. Veuillez réessayer.",
        username:
          typeof req.body?.username === 'string' ? req.body.username.slice(0, 100) : '',
      });
    }

    await Totp.create({
      label: 'admin',
      secret: pendingSecret,
      lastAcceptedStep: step,
    });

    const keepSetup = req.session.setupAuthorized === true;
    await regenerateSession(req);
    req.session.pendingTotp = true;
    req.session.pendingUsername = username;
    if (keepSetup) req.session.setupAuthorized = true;
    await saveSession(req);

    logger.info({ username }, '[TOTP-SETUP] Enrolled, passkey still required');
    return res.redirect(await passkeyNextPath(username));
  } catch (err) {
    next(err);
  }
});

// ─── GET /totp/verify ───────────────────────────────────────────────────────
router.get('/verify', async (req, res, next) => {
  try {
    const count = await Totp.countDocuments();
    if (count === 0) {
      return res.redirect('/totp/setup');
    }

    if (adminAccessComplete(req.session)) {
      return res.redirect('/');
    }

    if (req.session?.pendingTotp && req.session?.pendingUsername) {
      return res.redirect(await passkeyNextPath(req.session.pendingUsername));
    }

    res.render('totp-verify', {});
  } catch (err) {
    next(err);
  }
});

// ─── POST /totp/verify ──────────────────────────────────────────────────────
// Username allowlist AND the code. Both checks always run. A matching code
// is consumed so it cannot be replayed inside the validation window.
// This does not open the back office; the passkey step does.
router.post('/verify', totpLimiter, async (req, res, next) => {
  try {
    const count = await Totp.countDocuments();
    if (count === 0) {
      return res.redirect('/totp/setup');
    }

    const rawUsername =
      typeof req.body.username === 'string' ? req.body.username.trim() : '';
    const username = canonicalAdminUsername(rawUsername);
    const code = sanitizeCode(req.body.code);
    const secrets = await Totp.find();

    logger.info({ storedSecrets: secrets.length }, '[TOTP-VERIFY] Verification attempt');

    let matched = null;
    for (const entry of secrets) {
      const step = matchedStep(entry.secret, code);
      if (step !== null) {
        matched = { id: entry._id, step };
        break;
      }
    }

    let consumed = null;
    if (username && matched) {
      consumed = await consumeStep(matched.id, matched.step);
    }

    if (!username || !matched || !consumed) {
      logger.warn(
        {
          usernameValid: Boolean(username),
          codeValid: Boolean(matched),
          replay: Boolean(matched) && !consumed,
        },
        '[TOTP-VERIFY] Rejected',
      );
      return res.render('totp-verify', {
        error: "Nom d'utilisateur ou code invalide. Veuillez réessayer.",
        username: rawUsername.slice(0, 100),
      });
    }

    await regenerateSession(req);
    req.session.pendingTotp = true;
    req.session.pendingUsername = username;
    await saveSession(req);

    logger.info({ username }, '[TOTP-VERIFY] TOTP accepted, passkey still required');
    return res.redirect(await passkeyNextPath(username));
  } catch (err) {
    next(err);
  }
});

export default router;
