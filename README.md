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
Repository access can be narrowed further with `ALLOWED_GITHUB_ORGS` and `ALLOWED_GITHUB_REPOSITORIES`.
Optional workforce pre-auth can be enabled with `PREAUTH_MODE=trusted-header` behind `oauth2-proxy` or a similar trusted ingress layer, and narrowed further with `PREAUTH_ALLOWED_GROUPS`.

## Core Endpoints

- `/` review workspace
- `/metrics` Prometheus metrics
- `/livez`, `/readyz`, `/healthz` health checks

## Repo Guide

Deeper project notes live in `AGENTS.md`.
