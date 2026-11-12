import { Totp } from '../routes/totp/totp.model.js';
import { AdminPasskey } from '../routes/passkey/passkey.model.js';
import { adminAccessComplete } from '../utils/adminSession.js';

/**
 * Back-office gate. A session is admin only after the username allowlist,
 * a TOTP code, and a passkey. One boolean is not enough: the three proofs
 * have to be on the session, and a passkey must still exist.
 *
 * Not mounted on /health, the API-key routes, /v1/auth, /v1/games,
 * /totp, or /passkey. Those ceremonies enforce their own rules.
 */
export async function adminAuth(req, res, next) {
  try {
    const totpCount = await Totp.countDocuments();
    if (totpCount === 0) {
      return res.redirect('/totp/setup');
    }

    if (adminAccessComplete(req.session)) {
      const passkeys = await AdminPasskey.countDocuments({
        adminUsername: req.session.adminUsername,
      });
      if (passkeys > 0) return next();
      return res.redirect('/passkey/register');
    }

    if (!req.session?.pendingTotp || !req.session?.pendingUsername) {
      return res.redirect('/totp/verify');
    }

    const passkeyCount = await AdminPasskey.countDocuments({
      adminUsername: req.session.pendingUsername,
    });
    if (passkeyCount === 0) {
      return res.redirect('/passkey/register');
    }
    return res.redirect('/passkey/login');
  } catch (err) {
    next(err);
  }
}
