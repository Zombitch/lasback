import dotenv from 'dotenv';
import crypto from 'crypto';

dotenv.config();

const env = process.env.NODE_ENV || 'development';
const isProd = env === 'production';

function getEnvVar(name, { required = true } = {}) {
  const value = process.env[name];
  if (required && (value === undefined || value === '')) {
    throw new Error(`Missing required env var: ${name}`);
  }
  return value;
}

/**
 * In production, SESSION_SECRET and JWT_SECRET MUST be set explicitly.
 * Auto-generating them means every restart invalidates all sessions/tokens,
 * and multi-instance deployments would each have different secrets.
 */
function getSecret(envName) {
  const value = getEnvVar(envName, { required: false });
  if (value) return value;
  if (isProd) {
    throw new Error(
      `${envName} must be set in production. ` +
        "Generate one with: node -e \"console.log(require('crypto').randomBytes(32).toString('hex'))\"",
    );
  }
  return crypto.randomBytes(32).toString('hex');
}

function parseList(name, { required }) {
  return (getEnvVar(name, { required }) || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
}

export const config = {
  env,
  isProd,
  isDev: env === 'development',
  port: parseInt(getEnvVar('PORT', { required: false }) || '4000', 10),

  corsAllowedOrigins: (
    getEnvVar('CORS_ALLOWED_ORIGINS', {
      required: false,
    }) || ''
  )
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean),

  apiKeys: getEnvVar('API_KEYS', { required: false })
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean),

  /**
   * Bearer tokens for the MCP (Model Context Protocol) server exposing the
   * Lux Atlas Map read/update tools to AI agents. Separate from API_KEYS so
   * agent credentials can be issued and revoked independently of the app's
   * own API keys. Not required at startup: if unset, mcpApiKeys is empty and
   * every MCP call is rejected with 401 (fails closed) until one is set.
   */
  mcpApiKeys: parseList('MCP_API_KEYS', { required: false }),

  /**
   * Allowlist of usernames that may log in via TOTP (src/routes/totp).
   * The login form's username is checked against this list — it's not tied
   * to a specific TOTP secret, all admins still share the same secret pool.
   */
  adminUsernames: (getEnvVar('ADMIN_USERNAMES', { required: false }) || '')
    .split(',')
    .map((u) => u.trim())
    .filter(Boolean),

  sessionSecret: getSecret('SESSION_SECRET'),
  jwtSecret: getSecret('JWT_SECRET'),

  /** Fixed claims binding access tokens to this app; enforced on verify. */
  jwtIssuer: 'las-back',
  jwtAudience: 'las-back-players',

  jwtExpiresIn: getEnvVar('JWT_EXPIRES_IN', { required: false }) || '15m',

  /** Lifetime of the opaque refresh token issued with each access token (days, fractions allowed). */
  refreshTokenTtlDays:
    parseFloat(getEnvVar('REFRESH_TOKEN_TTL_DAYS', { required: false }) || '1') || 1,

  /**
   * One-time bootstrap token required to complete initial TOTP enrollment
   * (POST/GET /totp/setup while no admin TOTP exists yet).
   *
   * Without this, the very first person to reach /totp/setup on a fresh
   * deployment — not necessarily the real operator — permanently becomes
   * the admin and locks everyone else out. Required in production; optional
   * in dev so local setup stays frictionless.
   */
  totpSetupToken: isProd
    ? getEnvVar('TOTP_SETUP_TOKEN')
    : getEnvVar('TOTP_SETUP_TOKEN', { required: false }) || null,

  /**
   * WebAuthn relying party for the admin passkey. The back office is the
   * only client. Production must name the real site; an origin that does
   * not match fails verification. Development defaults to localhost.
   */
  passkeyRpId: isProd
    ? getEnvVar('PASSKEY_RP_ID')
    : getEnvVar('PASSKEY_RP_ID', { required: false }) || 'localhost',
  passkeyRpName: getEnvVar('PASSKEY_RP_NAME', { required: false }) || 'Lux Anima Studio',
  passkeyOrigins: parseList(
    'PASSKEY_ORIGINS',
    isProd ? { required: true } : { required: false },
  ),
};

if (config.passkeyOrigins.length === 0) {
  config.passkeyOrigins.push(`http://localhost:${config.port}`);
}
