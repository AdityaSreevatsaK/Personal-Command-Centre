# Project evolution and decision log

This is the non-sensitive engineering rationale, not a transcript or current deployment authority. For status use [project state](PROJECT-STATE.md); verify Git history and code before relying on past choices.

| Evolution | Decision / lesson |
| --- | --- |
| Discovery (14 Dec 2026) | A private personal desktop homepage evolved into a modular personal OS with briefing, productivity, health, finance, gateway, analytics and automation. Public non-sensitive source across five repos, one hosted application; independently owned adapters/contracts rather than more services. Strict zero incremental cost. |
| Foundation | React/TypeScript/Vite and same-origin Worker/D1; fail-closed policy bootstrap, reviewed source snapshots, isolated loopback tests. Pin dependencies and lock; bounded registry review and targeted override when vendor dependency provenance/advisories required correction. No arbitrary installs. |
| Identity and persistence | Real OIDC with fixed issuer/subject, PKCE, signed claims, revocable session and independently checked scope. Neutral sign-in only; private app assets through Worker. Atomic same-primary admission/receipt/recovery, separate sensitive gates. Never equate fixture identity with provider identity. |
| Domain integration | Merge reusable source into explicit assembled ports and session-bound module factories. Distinguish read/write/recovery authority, retain original command identity and terminal receipts; ordinary correction cancels obsolete pending work, explicit generation required for reissue. Uncertain external outcome is not safe retry. |
| Hosted pilot | Existing isolated synthetic read-only Worker/D1. Root readiness and callback transport investigations showed that static/root success, provider redirect and successful package/deploy do not prove login. Use bounded diagnostics with no sensitive output, exact provider redirect semantics (fetch_redirect_error compatibility) and independent scope read. |
| Release reconciliation | Historical publication failed with ambiguous write outcome; disabled-target mismatch later established and corrected. Bounded version lookup does not establish absence of a write. Prefer fresh reviewed exact artifact/provider postflight, not historical replay or repeated variable toggles. |
| Browser-first reprioritisation (20 Dec) | Deliver Windows browser sign-in, persistent CRUD, non-sensitive migration and actual live news first; health sync next, Android deferred. Existing source preserved. PR19–22 assembled host/canonical storage, PR23–26 scoped navigation/CRUD-migration split/live storage/receipt route, PR27/28 exact release. |
| Existing-session navigation | START409 indicated recognised session cookie, not scoped dashboard. PR23 fixed native same-origin navigation only after canonical scope; API conflict remains and denied scope fails closed. Provider static asset failures were observed, cause unproven. |
| Deployment and integration | 50594632989 and 50604544957 verified disabled artifact deployments. PR30 browser original-receipt recovery merged afterwards. Canonical captured-command grant work is incremental, not actual provider. Do not release another detached compatibility change solely to claim progress. |
| Housekeeping | PR29 retired three completed dated workflow definitions while preserving essential checks, historical refs/tests and necessary audit evidence. Periodic review at safe boundaries, no redundant scheduled cleanup workflow; sidebar visibility is distinct from YAML removal. |

## Persistent engineering rules

- Prefer real end-to-end functionality over status-only work or duplicate prototypes; use targeted evidence, protected merges and explicit owner-visible acceptance.
- Do not publish private records or coordination transcripts. Sensitive integrations, provider rights, costs and recovery are separate gates. Keep external apps authoritative.
- Update status and technical instructions when behaviour changes; retain the historical rationale here and in Git/PR history, not outdated instructions that claim old proposals are current.
