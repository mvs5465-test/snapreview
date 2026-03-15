# SnapReview Repo Guide

## Product
- SnapReview is a focused GitHub pull request review workspace.
- The current app is a small Node 20 Express service with server-rendered HTML plus static frontend assets in `public/`.
- The repo directory is `snapreview`, and the product and GitHub repo name are also `snapreview`.

## Architecture
- `src/bootstrap.js` starts OpenTelemetry, then loads the app.
- `src/server.js` owns routing, OAuth/session flow, page rendering, health endpoints, metrics exposure, and audit logging hooks.
- `src/github.js` owns GitHub API access through Octokit and now emits GitHub operation metrics and spans.
- `src/access-control.js` owns allowlist parsing and enforcement for users, orgs, and repositories.
- `src/preauth.js` owns the optional trusted-header pre-auth gate (used behind oauth2-proxy or similar).
- `src/logger.js`, `src/metrics.js`, and `src/tracing.js` are the observability baseline.
- `chart/` contains the Helm chart used for cluster deployment.

## Observability
- Logs are structured JSON via `pino`, which makes them Loki-friendly.
- Metrics are Prometheus-format on `/metrics`, suitable for Alloy scraping and Mimir/Grafana ingestion.
- Traces use OpenTelemetry and export over OTLP HTTP when `OTEL_EXPORTER_OTLP_ENDPOINT` is set, which makes Tempo/Alloy integration straightforward.
- Health endpoints:
  - `/livez` for process liveness
  - `/readyz` for lightweight readiness
  - `/healthz` for combined summary
- Audit events are logged for OAuth start/success/failure, logout, review submission, inline comments, merges, and closes.

## Runtime Config
- Required baseline:
  - `GITHUB_ORG`
- OAuth mode requires:
  - `GITHUB_CLIENT_ID`
  - `GITHUB_CLIENT_SECRET`
  - `SESSION_SECRET`
  - `ALLOWED_GITHUB_USERS`
  - optional `ALLOWED_GITHUB_ORGS`
  - optional `ALLOWED_GITHUB_REPOSITORIES`
  - `APP_BASE_URL`
  - optional `PREAUTH_MODE=trusted-header`
  - optional `PREAUTH_IDENTITY_HEADER`
  - optional `PREAUTH_EMAIL_HEADER`
  - optional `PREAUTH_GROUPS_HEADER`
  - optional `PREAUTH_ALLOWED_GROUPS`
- Production mode is OAuth-only.
- Production OAuth deployments are expected to use `SESSION_STORE=redis` with `REDIS_URL`.
- Observability knobs:
  - `LOG_LEVEL`
  - `OTEL_SERVICE_NAME`
  - `OTEL_EXPORTER_OTLP_ENDPOINT`
  - `OTEL_RESOURCE_ATTRIBUTES`
  - `CACHE_TTL_MS`
  - `CACHE_MAX_SIZE`
- Session knobs:
  - `SESSION_STORE`
  - `SESSION_TTL_SECONDS`
  - `SESSION_COOKIE_SECURE`
  - `SESSION_COOKIE_DOMAIN`
  - `SESSION_COOKIE_NAME`
  - `TRUST_PROXY`
  - `REDIS_URL`
  - `SESSION_STORE_PREFIX`
- Request-hardening knobs:
  - `ALLOWED_GITHUB_USERS`
  - `ALLOWED_GITHUB_ORGS`
  - `ALLOWED_GITHUB_REPOSITORIES`
  - `PREAUTH_MODE`
  - `PREAUTH_IDENTITY_HEADER`
  - `PREAUTH_EMAIL_HEADER`
  - `PREAUTH_GROUPS_HEADER`
  - `PREAUTH_ALLOWED_GROUPS`
  - `ALLOWED_ORIGINS`
  - `REQUEST_BODY_LIMIT`
  - `LOGIN_RATE_LIMIT_MAX`
  - `WRITE_RATE_LIMIT_MAX`

## Working Notes
- Use `apply_patch` for manual edits.
- Prefer incremental PRs. The current security/production hardening path starts with observability and auditability before session-store and CSRF work.
- `PLAN.md` is the repo-local implementation backlog for open in-repo TODO items.
- For the planned work deployment behind an Istio VirtualService and Route 53 hostname on a VPN-only endpoint, keep proxy trust and secure-cookie behavior aligned with TLS termination instead of assuming direct app-facing HTTPS.
- Write endpoints are expected to enforce both trusted-origin checks and CSRF headers from the review workspace.
- If you touch observability code, verify:
  - app boot still works with no OTLP endpoint configured
  - `/metrics`, `/livez`, `/readyz`, and `/healthz` all respond
  - write actions still behave correctly and emit audit logs

## Security Testing

SnapReview manages real GitHub OAuth tokens with real write permissions (approve, merge, comment, request changes) across multiple users. Security is high priority.

### Key Documents
- `BATTLEGROUNDS.md` — primary security testing log. AI-optimized format. Contains all test entries, findings, attack vectors, evidence, and remediation notes. **This is the source of truth for security testing state.**
- `BATTLEGROUNDS_HUMAN.md` — human-friendly summary of BATTLEGROUNDS.md. Plain language, no jargon. Kept in sync with BATTLEGROUNDS.md.
- `SECURITY.md` — three sections: Security Summary (what the app is and why it matters), Security Model (layered defense architecture with known gaps per layer), and Security Backlog (prioritized TODO list for all known security action items, identified by BACK-XXX IDs). **This is the authoritative security TODO list.**
- `CLAUDE.md` — exists only as a redirect stub. Do not use it for instructions; read AGENTS.md instead.

### Sync Instructions for AI
- Whenever you update `BATTLEGROUNDS.md` (add a test, update a status, record evidence, mark something mitigated), **also update `BATTLEGROUNDS_HUMAN.md`** to reflect the change in plain language.
- The sync should happen in the same commit. Never let the two files diverge.
- `BATTLEGROUNDS_HUMAN.md` does not need to match field-for-field — it should summarize the current state of each test in 1-3 plain sentences. Focus on: what was tested, what was found, what was fixed (or not yet).

### Deployment Phases & Test Scope
Security testing is phased to match deployment:

**Phase 1 — Local Node.js server**
- Focus: logic flaws, auth flow, input validation, config-dependent bypasses
- Best tests: TEST-011, TEST-012, TEST-013, TEST-003, TEST-015, TEST-016, TEST-022, TEST-023
- Not yet relevant: infrastructure tests (TEST-004, TEST-005, TEST-017, TEST-018)

**Phase 2 — Colima k8s / ArgoCD (local-k8s-argocd + local-k8s-apps cluster)**
- Focus: infrastructure security, secrets management, network exposure, ingress TLS, preauth header stripping
- New concerns: Is `/metrics` reachable outside cluster? Is Redis locked down? Is `APP_BASE_URL` set correctly in Helm values? Pod running as root (TEST-004)? Are preauth headers stripped at ingress before reaching app (TEST-025)?
- Relevant tests: TEST-001, TEST-004, TEST-005, TEST-007, TEST-017, TEST-018, TEST-019, TEST-025

**Phase 3 — Private work endpoint (VPN/private URL, not shared until tested)**
- Focus: real-world attack surface, rate limiting, session security, allowlist enforcement, preauth proxy trust
- New concerns: Is "private" truly private or just obscure? Who can reach it? Is TLS end-to-end? Is the preauth proxy correctly stripping and rewriting identity headers?
- Relevant tests: TEST-014, TEST-020, TEST-021, TEST-024, TEST-025, all prior tests re-validated in prod config
