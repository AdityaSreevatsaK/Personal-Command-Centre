# Acceptance gates

Before implementation dependency installation: verify runtime and supported versions; review provenance and lock exact direct and transitive dependencies. Before enabling CI: use standard eligible runners, pinned action SHAs, read-only permissions, no secrets, synthetic fixtures and no deployment workflow. Check billing controls and retention. Before provisioning: verify account-level limits, available capacity and zero incremental spend; stop on unknown billing exposure.

Before release: run type, unit, integration and Chromium/Firefox/WebKit checks; verify keyboard use, focus, contrast and responsive behaviour; measure cold/warm homepage latency and payload on defined conditions. Verify real provider login and non-owner denial, anonymous asset/API bypass, session revocation, CSRF, step-up, quota failures and recovery in isolated staging. Require independent security and restore evidence. No production readiness claim from local prototype checks or CI alone.
