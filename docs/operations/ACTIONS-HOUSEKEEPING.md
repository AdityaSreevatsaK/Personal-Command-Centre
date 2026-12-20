# GitHub Actions housekeeping and zero-cost policy

Applies to PCC source work. Follow [AGENTS](../../AGENTS.md), [development](DEVELOPMENT.md) and [security](../security/BOUNDARIES.md). This policy is not permission to bypass protection, delete required evidence or expand credentials. Keep the project within free capacity. Review at release closure, dependency/workflow changes and storage-quota alerts; no new scheduled cleanup workflow.

## Retention and workflow policy

| Output | Default | Exception / handling |
| --- | --- | --- |
| Routine CI and reproducible candidate output | 1 day, only when another job or reviewer actually needs it | Prefer test summaries and existing logs over uploading routine files. |
| Necessary failure diagnostics | Up to 7 days, failure-only | Do not upload routine successful logs; diagnostic storage failure must not hide genuine test failure. Keep security-sensitive material out of logs and artefacts. |
| Deployment artefacts required for rollback or recovery | 7 days where a real reviewed retention need exists | Current PCC immutable release package is a same-run handoff to validation and deployment, not the independent rollback store. Keep its existing 1 day retention to minimise storage, retain source pins and deployment evidence, and do not assume a package is recoverable after expiry. Extend only when the recovery plan demonstrably requires it and quota is available. |
| Longer retention | Explicitly justified and reviewed | Preserve necessary audit, rollback or incident evidence; record expiry/owner and keep within free capacity. |

Do not introduce general dependency caching by default. Existing setup-node calls disable package-manager-cache and locked installs verify the exact dependency digest. Cache only when measured benefit, isolation, integrity, key scope and eviction policy justify it. Do not cache credentials, private data, build secrets or untrusted cross-branch execution.

Use narrow triggers and concurrency appropriate to the task. Manual foundation lock/runtime jobs coalesce queued duplicate requests for the same immutable commit; let current evidence complete. Required Verify/CodeQL triggers remain unchanged: their exact workflow blobs are part of trusted source/control equality in scripts/pcc-release-source.mjs. Change their trigger/concurrency only in a coordinated reviewed release promotion, retaining required check names and current release evidence. Never cancel in-flight credentialed deployment or reconciliation, remove validation, combine trust domains, or use paths-ignore that leaves required checks pending. Preserve existing release serialization.

## Inventory and removal procedure

1. Verify repo/branch, current Git changes, active PRs, registered workflows including historical-only entries, exact workflow paths on default/release/active branches, rule and required check dependencies, all paginated runs and artefacts, cache usage and retention settings where authorised. Mark unsupported/inaccessible surfaces unknown rather than empty.
2. Classify each candidate retain, retire, or uncertain. Review actual consuming jobs, source/ref and recovery/evidence references; retain current deployments, ambiguous effects and audit evidence. Age or a workflow name alone does not prove obsolescence. Never delete active runs, active package handoffs, required evidence or protected source history.
3. Remove demonstrably obsolete definitions via ordinary reviewed PRs. Delete only individually approved-by-scope, confirmed unnecessary artefacts, caches or historical runs through supported authorised operations. Re-list and measure exact before/after counts and bytes; expired/unlisted is not evidence of a successful deletion. Do not create a privileged cleanup workflow, broaden a token or rewrite history to work around unavailable deletion tools.
4. Recheck required CI and release pins. Record dated inventory coverage, exact removals/reasons, bytes actually reclaimed, retention changes, and unresolved access/quota limitations. Synchronise material changes with Engineering Control Centre through the private coordination process. No paid storage/compute, indiscriminate deletion, or repeated status-only runs.

## Inventory baseline (20 December 2026)

Five current default definitions: foundation-lock and foundation-runtime (manual, no credentialed activation), pcc-verify-release, pcc-release-codeql and pcc-auto-deploy (required/release control). PR29 already retired three completed definitions. Historical run registrations are not active default workflows. The complete paginated run inventory returned 248 distinct completed runs; no active runs at observation. Eight listed release package artefacts total 1,200,085 bytes; all have one-day expiry. Four superseded dry-run packages (472,747 bytes, runs 50532715066, 50529713551, 50509696214, 50472020666) are potential retirement candidates after fresh evidence/dependency review. Retain successful and ambiguous deployment evidence. Cache inventory and repository-wide default retention unavailable through the current connector; no deletion operation supported. No reclaimed bytes claimed. Do not infer account-level storage from repository artefact sums or assume immediately recalculated quota. Recheck live inventory rather than reusing these counts.
