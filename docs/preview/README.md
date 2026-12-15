# Local synthetic MVP preview

This preview is an isolated React/Vite entry, not a deployed PCC or an authentication bypass. Use the dedicated mvp-synthetic-preview branch. The existing reviewed gateway domain supplies synthetic in-memory CRUD; no production API, Worker, D1, actual authentication, account information, persistence, remote resources or outbound destination requests. All example destinations use the reserved .invalid suffix and are inspected locally, never opened. All labels should be fictional. Refresh resets the preview.

## Run locally

Use the existing reviewed lock and Node 22.24.0. From repository root, verify reviewed-lock.sha256 against package-lock.json (on PowerShell use Get-FileHash package-lock.json -Algorithm SHA256), then run:

    npm ci --ignore-scripts --no-audit --no-fund
    npm exec --offline -- vite apps/preview --host 127.0.0.1 --port 4173 --strictPort

Open http://127.0.0.1:4173/ on the same machine. Stop with Ctrl+C. Do not expose the dev server, use --host 0.0.0.0, deploy this preview, or connect actual accounts. Only use the existing locked Vite executable; do not download another tool if it is missing.

Build separately from production:

    npm exec --offline -- vite build apps/preview --outDir ../../dist/preview --emptyOutDir

Preview source is independent of apps/web and production entry/config; output dist/preview must not be deployed. No package, lock, root workflow, route or migration changes.

## Interactions

Overview navigates to every allocated module and shows actual integrated-module count. Sidebar collapse, theme, palette and density controls change the host UI. The gateway supports category and application add/edit/delete, explicit order, search, category filter, bounded HTTPS .invalid validation and local destination inspection. Nonempty categories cannot be deleted. Module state remains in memory while changing screens. Until reviewed peer modules are included, their navigation shows an explicit unavailable screen rather than inert controls.

## Integration contract

The host uses an explicit Vite glob allowlist of default component exports from features/{gateway,intelligence,productivity,health-analytics,automation,auth}/index.tsx. Modules are mounted once and hidden when inactive. Each module owns its local scoped styles and in-memory synthetic state; no network, actual account identifiers, persistence, external navigation or production handler calls. CSS variables: --bg, --surface, --surface-2, --text, --muted, --border, --accent, --accent-soft, --on-accent, --radius, --space. Host owns navigation and theme/density. No additional dependencies.

This source is a synthetic preview candidate. A successful build and real browser interaction checks are required before claiming a demonstrated running UI. Production security, native sync, recovery and guarded-write gates remain unchanged.
