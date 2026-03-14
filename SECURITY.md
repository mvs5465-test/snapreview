# Security

SnapReview is an internal GitHub pull request review workspace. The app is OAuth-only: each user signs in with their own GitHub account, and GitHub reads and write actions run with that user's access token.

## Security Model

The current security posture is built around:

- per-user GitHub OAuth
- an explicit GitHub user allowlist
- explicit organization and repository scope restrictions
- optional upstream workforce pre-authentication through a trusted ingress header
- server-side sessions
- CSRF and trusted-origin protection on mutating routes
- a strict Content Security Policy and URL sanitization on rendered links and images
- rate limiting and basic HTTP hardening
- GitHub-side permission and scope checks before write actions
- structured logs, audit events, metrics, and traces for reviewability
- tests that verify tokens are redacted from logs and omitted from client-facing responses

This is designed for an internal deployment behind controlled network boundaries, not for public multi-tenant exposure.

## Startup Auth Material

At startup, the app is expected to load a small set of server-side secrets and auth configuration into process environment variables:

- `GITHUB_CLIENT_ID`: identifies the OAuth application to GitHub
- `GITHUB_CLIENT_SECRET`: proves the server is the legitimate OAuth client during code exchange
- `SESSION_SECRET`: signs and protects the server-managed session cookie
- `ALLOWED_GITHUB_USERS`: defines which GitHub logins are allowed to use the app
- `ALLOWED_GITHUB_ORGS`: defines which GitHub orgs are in scope for the app
- `ALLOWED_GITHUB_REPOSITORIES`: optionally narrows access to specific repositories inside the allowed org scope
- `APP_BASE_URL`: defines the OAuth callback origin for the running deployment
- `REDIS_URL`: connects the app to Redis when production session storage is enabled
- `PREAUTH_MODE`: optionally requires a trusted upstream identity header before the app serves normal routes
- `PREAUTH_IDENTITY_HEADER`: names the trusted upstream principal header when pre-auth mode is enabled
- `PREAUTH_EMAIL_HEADER`: names the trusted upstream email header when pre-auth mode is enabled
- `PREAUTH_GROUPS_HEADER`: names the trusted upstream groups header when group-based pre-auth is enabled
- `PREAUTH_ALLOWED_GROUPS`: optionally requires at least one configured trusted group before the app serves normal routes

The app boots with OAuth client credentials and session-protection secrets, then obtains per-user GitHub access tokens only after a user completes login.

In local development, those values may be loaded by [src/env.js](/Users/matthewschwartz/projects/github/snapreview/src/env.js). In Kubernetes, they are expected to come from Secret-backed environment variables wired by [chart/templates/deployment.yaml](/Users/matthewschwartz/projects/github/snapreview/chart/templates/deployment.yaml).

## Stored Data

The app stores a small amount of security-relevant data server-side.

Access policy:
- When `PREAUTH_MODE=trusted-header`, normal app routes require a trusted upstream identity header before GitHub login begins.
- When `PREAUTH_ALLOWED_GROUPS` is set, the trusted upstream groups header must include at least one configured group before the request is allowed through to GitHub login.
- The GitHub user allowlist is loaded from `ALLOWED_GITHUB_USERS`.
- Access is deny-by-default when the allowlist is empty.
- OAuth login is rejected for users who are not explicitly allowlisted, and existing sessions are denied if the viewer is not on the allowlist.
- Organization access is limited to the configured org scope, and repository APIs reject repos outside the allowed org/repo policy.

Session state:
- Managed by `express-session` in [src/session.js](/Users/matthewschwartz/projects/github/snapreview/src/session.js).
- Each authenticated session stores `githubAuth.accessToken`, `githubAuth.viewer`, temporary `oauthState`, and `returnTo`.
- The user's GitHub access token is stored server-side in the session record, not exposed directly to browser JavaScript, and the browser only receives an `HttpOnly` session identifier cookie.
- Session cookies are signed and protected with `SESSION_SECRET`, use `SameSite=Lax`, and can be marked `Secure` so they are sent only over HTTPS.
- Session lifetime is constrained by an idle timeout and an absolute timeout, which limits how long a stolen session cookie remains useful.
- The app also redacts access tokens from structured logs in [src/logger.js](/Users/matthewschwartz/projects/github/snapreview/src/logger.js), which reduces accidental token disclosure through telemetry.
- The remaining realistic attack paths are therefore server-side rather than frontend convenience leaks: compromise of the app process, compromise of the Redis session backend, theft of a valid session cookie, weak TLS or proxy configuration, or an upstream OAuth token theft at the GitHub/account level.
- The browser cookie stores only the session identifier, not the full session payload.

CSRF state:
- A signed CSRF token cookie is created and validated by [src/security.js](/Users/matthewschwartz/projects/github/snapreview/src/security.js).
- That token is separate from the session payload and must match the frontend-supplied header on mutating requests.

Cached GitHub data:
- A short in-memory TTL cache in [src/cache.js](/Users/matthewschwartz/projects/github/snapreview/src/cache.js) and [src/github.js](/Users/matthewschwartz/projects/github/snapreview/src/github.js) reduces API churn.
- This cache is process-local, non-durable, and not the source of truth for session state.

Operational telemetry:
- Structured logs and audit events come from [src/logger.js](/Users/matthewschwartz/projects/github/snapreview/src/logger.js).
- Metrics come from [src/metrics.js](/Users/matthewschwartz/projects/github/snapreview/src/metrics.js).
- Traces come from [src/tracing.js](/Users/matthewschwartz/projects/github/snapreview/src/tracing.js), [src/server.js](/Users/matthewschwartz/projects/github/snapreview/src/server.js), and [src/github.js](/Users/matthewschwartz/projects/github/snapreview/src/github.js).
- Access tokens are redacted from logs, but logs and traces still include operational metadata such as request IDs, actor login, repo names, and PR numbers.

## Sessions And Redis

Sessions are isolated by unique session IDs and server-side storage:

- each browser gets its own session cookie
- each session record is stored separately by `express-session`
- session IDs are regenerated after successful OAuth login to reduce fixation risk
- session records are not shared between users except through the backing store itself

In production, Redis is the intended session store. Redis is an external prebuilt system, not code owned by this repo, and SnapReview uses it for one main security-relevant job: durable shared session storage.

That matters because:

- the app does not need to keep authenticated session state only in one Node process
- multiple app replicas can share the same session backend
- restarts do not immediately drop every active user session
- session isolation depends partly on Redis availability and security controls

Redis therefore becomes part of the trusted computing base. If Redis is misconfigured or exposed, session confidentiality and integrity are at risk.

## Local Code And External Trust

Security-sensitive behavior owned by local application code includes:

- OAuth login flow orchestration
- session configuration
- CSRF validation
- Content Security Policy and URL sanitization
- trusted-origin enforcement
- rate limiting
- GitHub permission checks before write actions
- audit logging, metrics, and tracing

Security-sensitive behavior delegated to prebuilt or external systems includes:

- Redis for production session persistence
- GitHub for identity, OAuth token issuance, and repository authorization
- `oauth2-proxy`, Keycloak, and ingress policy when upstream workforce pre-auth is enabled
- Express session middleware for cookie and session mechanics
- `helmet` and `express-rate-limit` for parts of HTTP hardening
- ingress, VPN, DNS, and TLS termination layers for network exposure and transport protection

Those external systems expand the trust boundary. The app can be correct and still be unsafe if Redis, GitHub OAuth configuration, ingress policy, or secret delivery are weak.

## Strengths

- The app is per-user OAuth only, which is better for attribution and least privilege than a shared server token.
- Mutating routes are protected by authentication, origin checks, CSRF checks, rate limits, and GitHub-side authorization checks.
- Production session handling is aligned with a multi-user internal deployment model.
- Audit logs and traces make it easier to understand who did what and when.
- The app is a better fit for a VPN-only endpoint behind Istio than for public internet exposure.

## Limits

- Live validation of GitHub OAuth scopes and merge/close behavior in a real target org is still incomplete.
- End-to-end observability verification with Alloy, Loki, Mimir, and Tempo is still an operational follow-up item.
- The app relies directly on GitHub's permission model; it does not implement a second internal authorization layer.
- This is still an internal tool with a relatively small custom codebase, not a fully hardened internet-facing platform.

## Deployment Assumptions

The security posture described here assumes:

- the app is behind HTTPS
- `TRUST_PROXY` matches the real ingress chain
- trusted pre-auth headers are stripped and rewritten by the ingress/auth proxy before requests reach the app
- production uses `SESSION_STORE=redis`
- secrets are injected securely and rotated outside the app
- access is restricted to trusted internal users, ideally via a VPN-only endpoint

If those assumptions are wrong, the effective security posture is weaker than described here.

## Security Reporting

There is no formal private disclosure workflow documented for this repo yet. For now, security issues should be reported through the team's normal internal channel rather than opened as a public issue.
