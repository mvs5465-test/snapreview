# SnapReview

Focused GitHub pull request review workspace.

## Quick Start

```bash
npm install
npm run dev
```

The app loads local secrets from `~/.secrets/octo-pane.json` or `~/.secrets/octo-pane.env` unless you override `OCTO_PANE_SECRETS_FILE`.

## Core Endpoints

- `/` review workspace
- `/metrics` Prometheus metrics
- `/livez`, `/readyz`, `/healthz` health checks

## Repo Guide

Deeper project notes live in `AGENTS.md`.
