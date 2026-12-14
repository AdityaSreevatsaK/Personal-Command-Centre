export const CONTRACT_VERSION = '0.1.0-foundation' as const;
export type OpaqueId = string;
export type UtcInstant = string;
export type LocalDate = string;
export type Revision = number;
export type ErrorCode = 'INVALID_INPUT' | 'UNAUTHENTICATED' | 'FORBIDDEN' |
  'NOT_FOUND' | 'STEP_UP_REQUIRED' | 'CONFLICT' | 'PRECONDITION_FAILED' | 'PRECONDITION_REQUIRED' | 'RATE_LIMITED' | 'UNAVAILABLE' | 'INTERNAL';
export type ApiError = { code: ErrorCode; correlationId: OpaqueId };
export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ApiError };
export type Page<T> = { items: readonly T[]; nextCursor: string | null };
export type Freshness =
  | { status: 'fresh' | 'stale'; observedAt: UtcInstant }
  | { status: 'unavailable'; observedAt: UtcInstant | null };
export type Coverage = 'complete' | 'partial' | 'unknown';
export type Projection<T> =
  | { freshness: Extract<Freshness, {status: 'fresh' | 'stale'}>; coverage: Coverage; data: T }
  | { freshness: Extract<Freshness, {status: 'unavailable'}>; coverage: 'unknown'; data: null };
export type RecordVersion = { id: OpaqueId; revision: Revision; createdAt: UtcInstant; updatedAt: UtcInstant };
export type SourceReference = { source: string; externalId: OpaqueId | null; observedAt: UtcInstant | null; importedAt: UtcInstant; localDate: LocalDate | null; timeZone: string | null };
export type DeliveryState = 'pending' | 'claimed' | 'accepted' | 'delivered' | 'failed' | 'cancelled' | 'uncertain';
export type Channel = 'in_app' | 'email';
export type OccurrenceIdentity = Readonly<{ ownerScope: OpaqueId; recipientScope: OpaqueId; domain: string; type: string; sourceId: OpaqueId; ruleId: string; logicalOccurrenceId: OpaqueId; generation: number; channel: Channel }>;
export type NotificationRef = Readonly<{ id: OpaqueId; sourceId: OpaqueId; scheduledForUtc: UtcInstant; safeTitle: string; channel: Channel; state: DeliveryState; readAt: UtcInstant | null }>;
export type ActivityRef = { id: OpaqueId; source: string; sourceId: OpaqueId; occurredAt: UtcInstant; safeLabel: string };
export type DispatchEligibility = { eligible: boolean; safeCode: string | null; notBeforeUtc: UtcInstant | null; attempts: number; maxAttempts: number };
export type JobResult = { status: 'completed' | 'checkpointed' | 'retryable' | 'failed' | 'blocked' | 'uncertain'; safeCode: string; counters: Readonly<Record<string, number>>; cursor?: string; notBeforeUtc?: UtcInstant };
export const HTTP_STATUS: Readonly<Record<ErrorCode, number>> = Object.freeze({INVALID_INPUT:400, UNAUTHENTICATED:401, FORBIDDEN:403, NOT_FOUND:404, STEP_UP_REQUIRED:403, CONFLICT:409, PRECONDITION_FAILED:412, PRECONDITION_REQUIRED:428, RATE_LIMITED:429, UNAVAILABLE:503, INTERNAL:500});
// Identity is a structured tuple; server validates/derives all scope components before persistence.
export function occurrenceKey(x: OccurrenceIdentity): string {
  const values = [x.ownerScope,x.recipientScope,x.domain,x.type,x.sourceId,x.ruleId,x.logicalOccurrenceId];
  const opaque = [x.ownerScope,x.recipientScope,x.domain,x.type,x.sourceId,x.logicalOccurrenceId];
  // Rule names are canonical semantic identifiers, not opaque scope identifiers.
  if (opaque.some(v=>typeof v !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(v) || /[^A-Za-z0-9_-]/.test(v)) ||
      typeof x.ruleId !== 'string' || x.ruleId.length > 128 || !/^[a-z][a-z0-9_-]*(?:\.[a-z][a-z0-9_-]*)*$/.test(x.ruleId) || /[^a-z0-9_.-]/.test(x.ruleId) || !Number.isSafeInteger(x.generation) || x.generation < 0 || !['in_app','email'].includes(x.channel)) throw new TypeError('Invalid occurrence identity');
  return JSON.stringify([...values,x.generation,x.channel]);
}
export function revisionHeader(revision: Revision): string {
  if (!Number.isSafeInteger(revision) || revision < 1) throw new TypeError('Invalid revision');
  return `"${revision}"`;
}
export function parseIfMatch(value: string | null): {ok:true;revision:Revision} | {ok:false;code:'PRECONDITION_REQUIRED'|'INVALID_INPUT'} {
  if (value === null) return {ok:false,code:'PRECONDITION_REQUIRED'};
  if (!/^"[1-9][0-9]{0,15}"$/.test(value)) return {ok:false,code:'INVALID_INPUT'};
  const revision = Number(value.slice(1,-1));
  return Number.isSafeInteger(revision) ? {ok:true,revision} : {ok:false,code:'INVALID_INPUT'};
}

// Parse bounded integer query values; absent uses the documented default.
export function parsePageSize(value: unknown): number | null {
  if (value === undefined) return 25;
  if (typeof value !== 'string' || !/^[1-9][0-9]{0,2}$/.test(value)) return null;
  const n = Number(value);
  return n <= 100 ? n : null;
}

export function isUtcInstant(value: unknown): value is UtcInstant {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return false;
  const d = new Date(value);
  return Number.isFinite(d.getTime()) && d.toISOString() === value;
}
