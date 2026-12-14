// Pure policy model. Context MUST originate from verified server session state.
// This module is not wired to HTTP, OAuth, cookies, storage or device authentication.
export type VerifiedContext = Readonly<{
  ownerVerified: boolean; revoked: boolean; expiresAtMs: number;
  allowedScopeIds: readonly string[]; stepUpExpiresAtMs: number | null;
}>;
export type Policy = Readonly<{ kind: 'owner' | 'scoped'; stepUp: boolean }>;
export type Decision = 'allow' | 'unauthenticated' | 'forbidden' | 'step_up_required';
export function decideAccess(policy: Policy | undefined, session: VerifiedContext | null, nowMs: number, scopeId?: string): Decision {
  if (!policy || !Number.isSafeInteger(nowMs) || nowMs < 0) return 'forbidden';
  if (!session || session.revoked || !Number.isSafeInteger(session.expiresAtMs) || session.expiresAtMs <= nowMs) return 'unauthenticated';
  if (!session.ownerVerified) return 'forbidden';
  if (policy.kind !== 'owner' && policy.kind !== 'scoped') return 'forbidden';
  if (policy.kind === 'scoped' && (!scopeId || !session.allowedScopeIds.includes(scopeId))) return 'forbidden';
  if (policy.stepUp && (session.stepUpExpiresAtMs === null || !Number.isSafeInteger(session.stepUpExpiresAtMs) || session.stepUpExpiresAtMs <= nowMs || session.stepUpExpiresAtMs > session.expiresAtMs)) return 'step_up_required';
  return 'allow';
}
