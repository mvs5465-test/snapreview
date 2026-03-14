# Security

SnapReview is a focused internal GitHub pull request review workspace. This document describes the current security posture of the app, what protections are implemented today, and what is still intentionally incomplete.

## Security Suite

The app currently includes:

- OAuth-based per-user access with server-side sessions.
- Production Redis-backed session support.
- Secure-cookie and proxy-aware session configuration for TLS-terminated deployments.
- Session regeneration on OAuth login to reduce session fixation risk.
- CSRF protection on mutating review actions.
- Trusted-origin checks for write requests.
- Rate limiting on login and write endpoints.
- `helmet` security headers and request body size limits.
- Server-side GitHub permission and scope checks before review, comment, merge, and close actions.
- Structured JSON logs with audit events for login, logout, review, inline comment, merge, and close flows.
- Prometheus metrics, health endpoints, and OpenTelemetry tracing with trace/log correlation fields.

## Current Strengths

- Per-user OAuth mode is the intended production path, which preserves actor attribution and avoids a single shared GitHub identity for all coworkers.
- Production deployments are biased toward secure defaults: OAuth-only, Redis sessions, trusted proxy support, and secure cookies.
- Mutating routes are guarded at multiple layers: authentication, origin validation, CSRF validation, rate limiting, and GitHub-side permission checks.
- Audit logging and traces make operational review materially better than a typical lightweight internal tool.
- The app fits well behind a VPN-only endpoint and an Istio ingress path where TLS termination and upstream proxy behavior are controlled.

## Current Weaknesses

These are known limitations, not hidden surprises:

- Live OAuth scope validation for real merge/close behavior has not been fully verified in a production-like GitHub environment yet.
- End-to-end observability validation with Alloy, Loki, Mimir, and Tempo is still an operational follow-up item.
- Shared-token mode still exists as a compatibility option. It is discouraged for production because it weakens attribution and concentrates GitHub privileges.
- The app does not currently provide a separate app-level authorization model beyond what GitHub permissions and token scopes allow.
- This is still a small internal tool, not a hardened internet-facing multi-tenant platform.

## Deployment Assumptions

The current security posture assumes:

- the app is deployed behind HTTPS
- `TRUST_PROXY` matches the real ingress/proxy topology
- production OAuth deployments use `SESSION_STORE=redis`
- secrets are injected securely and rotated outside the app
- access is restricted to trusted internal users, ideally through a VPN-only endpoint

If those assumptions are not true, the effective security posture is weaker than described here.

## Recommended Production Mode

For work deployment, prefer:

- GitHub OAuth per user
- Redis-backed sessions
- secure cookies enabled
- explicit allowed origins
- TLS termination at the trusted ingress layer
- structured logs, metrics, and traces exported into the cluster observability stack

Avoid shared-token mode unless there is a temporary operational reason and the blast radius is understood.

## Security Reporting

There is no formal private disclosure workflow documented for this repo yet. For now, security issues should be reported through the team’s normal internal channel rather than opened as a public issue.
