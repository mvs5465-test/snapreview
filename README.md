# SnapReview

Focused GitHub pull request review workspace.

## Quick Start

```bash
npm install
npm run dev
```

The app loads local secrets from `~/.secrets/snapreview.json` or `~/.secrets/snapreview.env` unless you override `SNAPREVIEW_SECRETS_FILE`.

Production deployments are expected to run behind HTTPS with OAuth enabled. The current chart defaults assume proxy-terminated TLS, secure cookies, and Redis-backed sessions.
Access is deny-by-default until `ALLOWED_GITHUB_USERS` is configured with explicit GitHub logins.
Repository access can be narrowed further with `ALLOWED_GITHUB_ORGS` and `ALLOWED_GITHUB_REPOSITORIES`. If `ALLOWED_GITHUB_REPOSITORIES` is left empty, SnapReview permits every repository inside the allowed org set.
Optional workforce pre-auth can be enabled with `PREAUTH_MODE=trusted-header` behind `oauth2-proxy` or a similar trusted ingress layer, and narrowed further with `PREAUTH_ALLOWED_GROUPS`. If `PREAUTH_ALLOWED_GROUPS` is left empty in trusted-header mode, every authenticated upstream identity is permitted through the group gate.
`/metrics` can optionally require `Authorization: Bearer <token>` when `METRICS_TOKEN` is set.

## Local Running

For local development, the app can run without Redis as long as you are not using `NODE_ENV=production`. In that mode it uses in-memory sessions, which is fine for one local process but resets all sessions on restart and does not support multi-instance sharing.

If you want a production-like local setup, run Redis locally and start the app with `SESSION_STORE=redis` and `REDIS_URL=redis://127.0.0.1:6379`. A quick option is `docker run --name snapreview-redis -p 6379:6379 redis:7`, or use Homebrew with `brew install redis` and `brew services start redis`.

For local workforce pre-auth testing, keep the app-side gate optional. Set `PREAUTH_MODE=trusted-header` only when you want to simulate `oauth2-proxy` or a similar front door, and pass the expected headers manually in requests. Leave it disabled for normal local development.

## Core Endpoints

- `/` review workspace
- `/metrics` Prometheus metrics
- `/livez`, `/readyz`, `/healthz` health checks

## Repo Guide

Deeper project notes live in `AGENTS.md`.
