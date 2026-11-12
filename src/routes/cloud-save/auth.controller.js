import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { Player } from './player.model.js';
import { config } from '../../utils/configLoader.js';

// Computed once at startup and compared against on every login where the
// account doesn't exist, so a missing account takes the same time as a
// wrong password — otherwise the bcrypt.compare skip is a timing oracle
// an attacker can use to enumerate registered emails.
const DUMMY_PASSWORD_HASH = bcrypt.hashSync('not-a-real-account', 12);

function signAccessToken(player) {
  return jwt.sign(
    { sub: player._id, username: player.username },
    config.jwtSecret,
    {
      algorithm: 'HS256',
      expiresIn: config.jwtExpiresIn,
      issuer: config.jwtIssuer,
      audience: config.jwtAudience,
    },
  );
}

// Refresh tokens are random opaque strings; only their hash is stored, so a
// DB leak does not hand out usable tokens.
function hashRefreshToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function newRefreshToken() {
  const token = crypto.randomBytes(32).toString('hex');
  return {
    token,
    hash: hashRefreshToken(token),
    expiresAt: new Date(Date.now() + config.refreshTokenTtlDays * 24 * 60 * 60 * 1000),
  };
}

function buildTokenResponse(player, accessToken, refreshToken) {
  const { iat, exp } = jwt.decode(accessToken);
  return {
    success: true,
    accessToken,
    refreshToken,
    expiresIn: exp - iat,
    player: {
      id: player._id,
      username: player.username,
      email: player.email,
    },
  };
}

// Issues a fresh access + refresh pair and stores the refresh hash on the
// player, replacing (and so invalidating) any previous session.
async function startSession(player) {
  const refresh = newRefreshToken();
  await Player.updateOne(
    { _id: player._id },
    { refreshTokenHash: refresh.hash, refreshTokenExpiresAt: refresh.expiresAt },
  );
  return buildTokenResponse(player, signAccessToken(player), refresh.token);
}

/**
 * POST /v1/auth/register
 *
 * Body: { username, email, password }
 * Returns { accessToken, refreshToken, expiresIn, player } on success.
 */
export async function register(req, res) {
  const { username, email, password } = req.body ?? {};

  if (!username || !email || !password) {
    return res.status(400).json({
      success: false,
      message: '`username`, `email`, and `password` are required',
    });
  }

  if (typeof username !== 'string' || username.trim().length < 3) {
    return res.status(400).json({
      success: false,
      message: 'Username must be at least 3 characters',
    });
  }

  if (typeof email !== 'string' || !email.includes('@')) {
    return res.status(400).json({
      success: false,
      message: 'A valid email is required',
    });
  }

  // bcrypt silently truncates at 72 bytes — enforce a max to avoid surprises
  if (typeof password !== 'string' || password.length < 8 || password.length > 72) {
    return res.status(400).json({
      success: false,
      message: 'Password must be 8–72 characters',
    });
  }

  const normalizedEmail = email.toLowerCase().trim();
  const normalizedUsername = username.trim().slice(0, 100);

  const existing = await Player.findOne({
    $or: [{ username: normalizedUsername }, { email: normalizedEmail }],
  });

  if (existing) {
    return res.status(409).json({
      success: false,
      message: 'Username or email already taken',
    });
  }

  const passwordHash = await bcrypt.hash(password, 12);

  const player = await Player.create({
    username: normalizedUsername,
    email: normalizedEmail,
    passwordHash,
  });

  return res.status(201).json(await startSession(player));
}

/**
 * POST /v1/auth/login
 *
 * Body: { email, password }
 * Returns { accessToken, refreshToken, expiresIn, player } on success.
 */
export async function login(req, res) {
  const { email, password } = req.body ?? {};

  if (!email || !password) {
    return res.status(400).json({
      success: false,
      message: '`email` and `password` are required',
    });
  }

  if (typeof email !== 'string' || typeof password !== 'string' || password.length > 72) {
    return res.status(401).json({ success: false, message: 'Invalid credentials' });
  }

  const player = await Player.findOne({ email: email.toLowerCase().trim() });

  // Always run bcrypt.compare, even for a non-existent account, against a
  // fixed dummy hash — keeps response time constant so it can't be used to
  // enumerate which emails are registered.
  const valid = await bcrypt.compare(password, player ? player.passwordHash : DUMMY_PASSWORD_HASH);

  if (!player || !valid) {
    return res.status(401).json({
      success: false,
      message: 'Invalid credentials',
    });
  }

  return res.status(200).json(await startSession(player));
}

/**
 * POST /v1/auth/refresh
 *
 * Body: { refreshToken }
 * Rotates the refresh token: the presented one stops working and a new
 * access + refresh pair is returned.
 */
export async function refresh(req, res) {
  const { refreshToken } = req.body ?? {};

  if (typeof refreshToken !== 'string' || !refreshToken) {
    return res.status(400).json({
      success: false,
      message: '`refreshToken` is required',
    });
  }

  const next = newRefreshToken();

  // Single atomic match-and-swap so two concurrent refreshes with the same
  // token cannot both succeed.
  const player = await Player.findOneAndUpdate(
    {
      refreshTokenHash: hashRefreshToken(refreshToken),
      refreshTokenExpiresAt: { $gt: new Date() },
    },
    { refreshTokenHash: next.hash, refreshTokenExpiresAt: next.expiresAt },
    { new: true },
  );

  if (!player) {
    return res.status(401).json({
      success: false,
      message: 'Invalid or expired refresh token',
    });
  }

  return res.status(200).json(buildTokenResponse(player, signAccessToken(player), next.token));
}

/**
 * POST /v1/auth/logout
 *
 * Body: { refreshToken }
 * Invalidates the session. Always 200 for a well-formed request so it can't
 * be used to probe tokens; the access token expires on its own
 * (max JWT_EXPIRES_IN).
 */
export async function logout(req, res) {
  const { refreshToken } = req.body ?? {};

  if (typeof refreshToken !== 'string' || !refreshToken) {
    return res.status(400).json({
      success: false,
      message: '`refreshToken` is required',
    });
  }

  await Player.updateOne(
    { refreshTokenHash: hashRefreshToken(refreshToken) },
    { $unset: { refreshTokenHash: 1, refreshTokenExpiresAt: 1 } },
  );

  return res.status(200).json({ success: true });
}
