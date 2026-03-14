# SnapReview Repo Guide

## Product
- SnapReview is a focused GitHub pull request review workspace.
- The current app is a small Node 20 Express service with server-rendered HTML plus static frontend assets in `public/`.
- The repo directory is still `octo-pane`, but the product direction and GitHub repo name are `snapreview`.

## Architecture
- `src/bootstrap.js` starts OpenTelemetry, then loads the app.
- `src/server.js` owns routing, OAuth/session flow, page rendering, health endpoints, metrics exposure, and audit logging hooks.
- `src/github.js` owns GitHub API access through Octokit and now emits GitHub operation metrics and spans.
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
  - one of `GITHUB_TOKEN` or full OAuth config
- OAuth mode requires:
  - `GITHUB_CLIENT_ID`
  - `GITHUB_CLIENT_SECRET`
  - `SESSION_SECRET`
  - `APP_BASE_URL`
- Production mode defaults to OAuth-only. Shared-token production is blocked unless `ALLOW_SHARED_TOKEN_IN_PRODUCTION=true` is set explicitly.
- Production OAuth deployments are expected to use `SESSION_STORE=redis` with `REDIS_URL`.
- Observability knobs:
  - `LOG_LEVEL`
  - `OTEL_SERVICE_NAME`
  - `OTEL_EXPORTER_OTLP_ENDPOINT`
  - `OTEL_RESOURCE_ATTRIBUTES`
  - `CACHE_TTL_MS`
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
