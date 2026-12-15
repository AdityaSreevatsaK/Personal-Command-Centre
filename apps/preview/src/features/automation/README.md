# Notifications and automation preview

Default import `AutomationPreview` from `./features/automation`. No props, dependencies or production imports. Host owns navigation, theme, density and mounting. CSS is scoped under `.pcc-automation` and uses inherited colour plus shell token fallbacks (`--panel`, `--surface`, `--border`, `--muted`, `--accent`, `--on-accent`, `--accent-soft`, `--radius`, `--space`, `--panel-padding`). The fixed fictional agenda is not real scheduling. The component uses the pure `AutomationPreviewPort` reducer with in-memory state only. Read/unread, mark all read, category/status/search filters, job selection, simulation and reset are interactive. Completed simulations create one local result and notice; backup is deliberately blocked because no verified recovery evidence is present. Repeated manual simulations get distinct sequence IDs; retain at most 24 runs and 40 notices. No real scheduler, email, provider, timer, network, credentials, persistence, production routes or API calls. S06 keeps each feature mounted and toggles visibility, so navigation preserves this in-memory state. Host unmount resets the demo; preview is not production eligibility or acceptance evidence.

Focused model checks from this directory with existing TypeScript and Node, no install:

```sh
OUT=$(mktemp -d)
tsc --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --target ES2022 --module commonjs --outDir "$OUT" model.ts
MODEL_JS="$OUT/model.js" node --test model.test.cjs
rm -r "$OUT"
```

S06 owns integrated preview build and local browser acceptance using the existing reviewed lock. No root package, config, shared or production edits. The feature is not production wiring.
