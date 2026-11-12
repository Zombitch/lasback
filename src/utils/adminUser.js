import { config } from './configLoader.js';

/**
 * Map a typed username to the allowlist entry, preserving the configured
 * casing. Null when it is not an admin. Comparison is case-insensitive.
 */
export function canonicalAdminUsername(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return (
    config.adminUsernames.find((name) => name.toLowerCase() === trimmed.toLowerCase()) ??
    null
  );
}
