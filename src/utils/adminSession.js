import { config } from './configLoader.js';
import { canonicalAdminUsername } from './adminUser.js';

export const adminCookieName = config.isProd ? '__Host-las_sid' : '__las_sid';

export const adminCookieBase = {
  httpOnly: true,
  secure: config.isProd,
  sameSite: 'lax',
  path: '/',
};

export const adminCookieOptions = {
  ...adminCookieBase,
  maxAge: 24 * 60 * 60 * 1000,
};

/**
 * Record that this session passed the username allowlist, the TOTP code,
 * and a passkey. Protected pages accept nothing less.
 */
export function grantAdminAccess(session, username) {
  session.adminAuthenticated = true;
  session.adminUsername = username;
  session.adminFactors = { login: true, totp: true, passkey: true, username };
}

export function adminAccessComplete(session) {
  const username = canonicalAdminUsername(session?.adminUsername);
  const factors = session?.adminFactors;
  if (!username || !factors) return false;
  return (
    factors.login === true &&
    factors.totp === true &&
    factors.passkey === true &&
    factors.username === username
  );
}

export function regenerateSession(req) {
  return new Promise((resolve, reject) => {
    req.session.regenerate((err) => (err ? reject(err) : resolve()));
  });
}

export function saveSession(req) {
  return new Promise((resolve, reject) => {
    req.session.save((err) => (err ? reject(err) : resolve()));
  });
}
