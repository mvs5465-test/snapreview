# SnapReview

Focused GitHub pull request review workspace.

## Quick Start

```bash
npm install
npm run dev
```

The app loads local secrets from `~/.secrets/snapreview.json` or `~/.secrets/snapreview.env` unless you override `SNAPREVIEW_SECRETS_FILE`. Legacy `octo-pane` filenames and `OCTO_PANE_SECRETS_FILE` still work as fallback.

Production deployments are expected to run behind HTTPS with OAuth enabled. The current chart defaults assume proxy-terminated TLS, secure cookies, and Redis-backed sessions.

## Core Endpoints

- `/` review workspace
- `/metrics` Prometheus metrics
- `/livez`, `/readyz`, `/healthz` health checks

## Repo Guide

Deeper project notes live in `AGENTS.md`.
