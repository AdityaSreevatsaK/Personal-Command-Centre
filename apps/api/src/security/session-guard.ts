import type { Principal, Purpose } from '../auth/context';

/** Only a trusted server resolver may supply these records after token verification.
 * This module does not authenticate tokens, verify WebAuthn, or access persistence.
 * Re-read current authority on each request; guarded writes must recheck it atomically.
 */
type OwnerPrincipal = Extract<Principal, { kind: 'owner' }>;
type Row = Record<string, unknown>;
export const MAX_ELEVATION_MS = 5 * 60 * 1000;

function row(value: unknown): Row | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Row : null;
}
function opaque(value: unknown, min = 1): value is string {
  return typeof value === 'string' && value.length >= min && value.length <= 128
    && !/[^A-Za-z0-9_-]/.test(value);
}
function identity(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 1 && value.length <= 512
    && !/[\u0000-\u0020\u007f-\u009f]/u.test(value);
}
function instant(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}
function epoch(value: unknown): value is number {
  return instant(value) && value > 0;
}
function purpose(value: unknown): value is Purpose {
  return value === 'export' || value === 'manage-device' || value === 'purge';
}

/** A persisted, already verified elevation is optional. Invalid or stale grants
 * confer no elevation; they never turn an invalid session into a valid one.
 * The trusted resolver must enforce UV, single-use challenge consumption and
 * session rotation before persisting a grant; this code cannot prove those facts.
 */
export function deriveOwnerPrincipal(
  sessionValue: unknown,
  authorityValue: unknown,
  grantValue: unknown,
  now: number,
): OwnerPrincipal | null {
  const session = row(sessionValue), authority = row(authorityValue);
  if (!instant(now) || !session || !authority || authority.active !== true
      || session.revoked !== false || !opaque(session.ownerId)
      || !opaque(authority.ownerId) || session.ownerId !== authority.ownerId
      || !opaque(session.sessionId) || !identity(session.issuer) || !identity(session.subject)
      || session.issuer !== authority.issuer || session.subject !== authority.subject
      || !epoch(session.authorityEpoch) || !epoch(authority.authorityEpoch)
      || session.authorityEpoch !== authority.authorityEpoch
      || !instant(session.issuedAtMs) || !instant(session.expiresAtMs)
      || session.issuedAtMs > now || session.expiresAtMs <= now
      || session.expiresAtMs <= session.issuedAtMs || !opaque(session.csrf, 32)) return null;

  const grant = row(grantValue);
  let elevation: OwnerPrincipal['elevation'] = null;
  if (grant && grant.revoked === false && grant.ownerId === session.ownerId
      && grant.sessionId === session.sessionId && grant.authorityEpoch === authority.authorityEpoch
      && purpose(grant.purpose) && instant(grant.verifiedAtMs) && instant(grant.expiresAtMs)
      && grant.verifiedAtMs >= session.issuedAtMs && grant.verifiedAtMs <= now
      && grant.expiresAtMs > now && grant.expiresAtMs <= session.expiresAtMs
      && grant.expiresAtMs - grant.verifiedAtMs <= MAX_ELEVATION_MS) {
    elevation = Object.freeze({ purpose: grant.purpose, expiresAtMs: grant.expiresAtMs });
  }
  return Object.freeze({ kind: 'owner', ownerId: session.ownerId, sessionId: session.sessionId,
    expiresAtMs: session.expiresAtMs, revoked: false, issuer: session.issuer,
    subject: session.subject, csrf: session.csrf, elevation });
}
