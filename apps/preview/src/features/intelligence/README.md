# Intelligence and festivals | synthetic preview only

Default export from `index.tsx`; mount as `<Intelligence />` inside the preview shell. The optional typed `IntelligenceReadPort` is synchronous and for trusted preview fixture adapters only. `model.ts` mirrors the existing published cache freshness/coverage/data-null semantics (PCC-Integrations 0f8908a691c9e1953a3a93ca9e39700cb3f3b1a1bf020317be2977b79db7f938), without a cross-repository import, production authority simulation or cache rewrite. Six example headlines are a synthetic aggregate view, not an accepted single-source cache batch. Calendar examples are deliberately fictional, not actual festival dates. No network, external link, AI, localStorage or production routes. Demo date fixed to 2026-12-15; calendar navigation bounded to 2025–2028; coverage remains unknown for events and partial for available headline examples. Local CSS inherits shell colour and uses --surface/--border/--accent with fallbacks; all selectors scoped to .pcc-intel.

Interact: choose fresh/stale/unavailable, filter any of six categories and search title/topic, clear filters, expand individual headline details, select upcoming fictional event, navigate months and select any calendar day, return to demo date. No real refresh or actual provider action. Unavailable clears displayed stories, stale retains original timestamps. No claiming verified religious dates or live headlines.

From repo root, run focused pure model tests with existing Node 22.24.0 (tested locally 22.16.0):

```
node --experimental-strip-types --disable-warning=ExperimentalWarning --test apps/preview/src/features/intelligence/model.test.mjs
```

S06 assembles the preview-only branch using existing locked React/Vite and the reviewed local loopback entry. This component does not add package/root/config changes. No full React typecheck or browser build performed in S03 environment (locked React, React DOM, Vite and types unavailable); local strict model compile, TSX syntax transpile and focused model tests passed. UI event bindings are implemented, but browser interactions still require actual integrated smoke test. Never import demo fixtures into production. The synthetic module is not production cache, auth, live data, calendar or runtime acceptance.
