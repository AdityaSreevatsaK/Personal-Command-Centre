# Personal Command Centre (PCC)

A modular, private-by-design personal workspace: a daily briefing, personal organisation, health and analytics, and an application gateway. Source is public; authorised access and personal data must remain private. The design target is zero incremental cost, desktop-browser first, with responsive navigation.

**Current delivery (21 December 2026):** authenticated Cloudflare Pages production is active, with protected personalised homepage release `c5a331e9` verified in [deployment run 50851221867](https://github.com/AdityaSreevatsaK/Personal-Command-Centre/actions/runs/50851221867). The previous Worker remains disabled. Ordinary planner, application directory, derived reminders and cached public news use separately admitted policies; signed owner acceptance of this newest release remains distinct from synthetic CI. Sensitive wellness/medical data, email delivery, public AI and scheduled acquisition are not authorised merely by this deployment. See the dated state and exact operational gates.

## Start here

- [AI agent and engineering instructions](AGENTS.md): mandatory current-state discovery and safe delivery.
- [Current state and roadmap](docs/PROJECT-STATE.md): implementation versus deployment, evidence, priorities.
- [Architecture and repository map](docs/architecture/FOUNDATION.md): entry points, modules, storage and integrations.
- [Development and deployment](docs/operations/DEVELOPMENT.md): exact local commands, CI and release procedure.
- [Security boundaries](docs/security/BOUNDARIES.md) and [acceptance gates](docs/operations/ACCEPTANCE.md).
- [Project evolution and decisions](docs/DECISIONS.md): durable rationale and lessons.
- [Productivity](docs/modules/productivity.md), [gateway](docs/modules/gateway.md), [shortcut usage](docs/modules/gateway-shortcuts.md), [job policy](docs/operations/jobs.md).

## Local development

Use the Node version and exact dependencies in [package.json](package.json), the committed lock and reviewed digest. See development instructions before installing. On a reviewed checkout:

```sh
sha256sum -c reviewed-lock.sha256
node scripts/validate-lock.mjs
npm ci --ignore-scripts --no-audit --no-fund --registry=https://registry.npmjs.org/ --fetch-retries=1 --fetch-timeout=30000
npm run check:snapshot
npm run check:local
npm run check:web
npm run build:web
npm run test:worker
```

Run only the relevant affected checks during iteration. The local Worker/D1 and browser fixtures are synthetic and disposable; never deploy them. A static web build by itself is not an authenticated application.

## Repository family

This repository owns the web application and Worker. [PCC-Shared-Core](https://github.com/AdityaSreevatsaK/PCC-Shared-Core) owns shared contracts/tokens; [PCC-Integrations](https://github.com/AdityaSreevatsaK/PCC-Integrations) provider adapters; [PCC-Automation](https://github.com/AdityaSreevatsaK/PCC-Automation) execution contracts; [PCC-Health-Connect](https://github.com/AdityaSreevatsaK/PCC-Health-Connect) Android companion. They are source repositories, not separate deployed services. Independent apps remain authoritative. Always inspect current refs and actual runtime before relying on this overview.
