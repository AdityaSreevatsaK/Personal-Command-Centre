# Application shortcuts and link-first views

Open Applications in the authenticated workspace when the directory capability is available. The page opens on a tile grid grouped by category. The header holds search, a category filter and a view selector; All applications is the default view. Pin an approved link with the star on its tile (shown on hover or keyboard focus, and always under Manage), then choose the Favourites view; pressing the star again removes it. A favourite stays when its application is edited and goes when it is deleted. Recently launched lists up to 20 distinct deliberately clicked directory links, newest first; Clear recent launches clears that list. Search combines with the selected view. External destinations have their own independent authentication.

## Persistence and recovery

With the separate reviewed gateway-shortcuts capability, preferences use revision-bound references in the authorised shared store, not browser storage. A successful mounted synthetic test verified pin/unpin/pin, held receipt reconciliation without replay, reload persistence and logout denial. When the capability is absent the launcher explicitly uses session-only shortcuts. An unavailable persistent reader does not fall back to local writes. Use Try again at the top of the page after a failure, or Refresh saved shortcuts under Manage. A star whose answer was lost is [looked up by the page itself](gateway.md#when-an-answer-is-lost); Check again appears only if that fails. A star that another tab has already set or removed is reported as already done. When saved shortcuts cannot be read, Favourites and Recently launched say that they are loading or could not be loaded, rather than showing an empty list. Targeted mounted CI 50471711925 verified this distinction, disabled pinning, retained links and zero unintended commands; the correction is merged.

Recent launches record directory clicks, not browser history or successful external visits. Links always open, and a launch that could not be recorded is dropped without a message. Directory mutations are separate; current shared assembly mounts directory reads only. No default accounts or destinations are inserted.

## Entertainment and Engineering

These views filter authorised links by categories named Entertainment or Engineering (case-insensitive exact names). Use approved links when directory editing becomes available. Media backlog, recommendations, GitHub metrics/issues/PRs and career records are not implemented by these link views. No provider access is required to open links.

For maintainers: the mounted client uses dedicated capability, current directory view, request-scoped CSRF, independent admission/receipt proof and retirement on scope loss. Synthetic mounted CI 50281918710 is accepted; no real grants, production retention or deployment acceptance is inferred. Do not repeat accepted tests or use personal data in fixtures.
