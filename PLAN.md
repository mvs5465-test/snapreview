# SnapReview Plan

This file tracks the open in-repo implementation backlog for SnapReview.

## Open TODO

- [ ] Replace the default in-memory `express-session` store with a shared production-ready session backend.
- [ ] Harden session and proxy behavior for work deployment: `trust proxy`, secure cookies, session TTL policy, and explicit production env guidance.
- [ ] Add CSRF protection for all PR write actions (`review`, `inline comment`, `merge`, `close`).
- [ ] Add request hardening: `helmet`, body-size limits, and basic rate limiting for auth and write endpoints.
- [ ] Add explicit server-side permission and scope checks before merge/close/review actions and return clearer insufficient-access errors.
- [ ] Validate OAuth write scopes and real PR behavior for merge/close flows in a live GitHub environment.
- [ ] Enrich traces with app-level spans around dashboard load, OAuth callback, and PR write routes.
- [ ] Add trace/log correlation fields so logs can be pivoted from Tempo traces in Grafana.
- [ ] Verify the observability pipeline end-to-end with Alloy, Loki, Mimir, and Tempo in the target cluster.
- [ ] Rename remaining `octo-pane` identifiers, secrets, cookie names, and chart metadata to `snapreview`.
- [ ] Decide whether work deployment should support shared-token mode or require OAuth-only access.

## Notes

- Keep this file repo-local and implementation-focused.
- Cross-repo and cross-session tracking still lives in `/Users/matthewschwartz/TASKS.md`.
