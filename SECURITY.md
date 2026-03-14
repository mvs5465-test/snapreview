# Security

SnapReview is an internal GitHub pull request review workspace. The app is now OAuth-only: every user authenticates with their own GitHub account, and all GitHub reads and write actions run with that user session's access token.

## Security Suite

The current app includes:

- GitHub OAuth per user with server-side sessions.
- Secure-cookie and proxy-aware session handling.
- Redis-backed production session storage.
- Session regeneration on login.
- CSRF protection for mutating review actions.
- Trusted-origin checks for write requests.
- Rate limiting on login and write endpoints.
- `helmet` response hardening and request body limits.
- Server-side GitHub permission and token-scope checks before review, inline comment, merge, and close actions.
- Structured JSON logs, audit events, Prometheus metrics, health endpoints, and OpenTelemetry traces with trace/log correlation.

## What Data Is Stored

### Startup auth material

When the app starts, it is expected to load a small set of server-side authentication and session secrets into process environment variables. The important startup auth inputs are:

- `GITHUB_CLIENT_ID`: identifies the OAuth application to GitHub during login initiation
- `GITHUB_CLIENT_SECRET`: proves to GitHub that the server is the legitimate OAuth client during code exchange
- `SESSION_SECRET`: signs and protects the server-managed session cookie
- `APP_BASE_URL`: defines the OAuth callback URL origin and ties the login flow to the intended deployment address
- `REDIS_URL`: gives the app access to the external Redis instance used for production session storage

The app does not start with a long-lived server-wide GitHub API token anymore. Instead, it starts with the credentials needed to run the OAuth flow safely, and it acquires per-user GitHub access tokens only after an individual user completes login.

In local development, those values may come from files loaded by [src/env.js](/Users/matthewschwartz/projects/github/snapreview/src/env.js). In Kubernetes, they are expected to come from Secret-backed environment variables wired in [chart/templates/deployment.yaml](/Users/matthewschwartz/projects/github/snapreview/chart/templates/deployment.yaml). The important security point is not the loading mechanism itself, but that the app boots with OAuth client credentials and session protection secrets, not with a shared operational GitHub identity.

### Session data

User session state is managed by `express-session` in [src/session.js](/Users/matthewschwartz/projects/github/snapreview/src/session.js). Each authenticated session stores:

- `githubAuth.accessToken`: the user's GitHub OAuth access token
- `githubAuth.viewer`: a small viewer object returned from GitHub and used for UI identity
- `oauthState`: the temporary OAuth anti-forgery state during login
- `returnTo`: the path to redirect the user back to after login

Session cookies store only the session identifier, not the full session payload. The cookie is `HttpOnly`, `SameSite=Lax`, and uses the configured secure-cookie setting.

### CSRF state

CSRF protection uses a signed token cookie created by local code in [src/security.js](/Users/matthewschwartz/projects/github/snapreview/src/security.js). The token is separate from the session payload and is validated against the header sent by the frontend before mutating requests are accepted.

### Cached GitHub data

The app keeps a short in-memory TTL cache for GitHub API responses in [src/cache.js](/Users/matthewschwartz/projects/github/snapreview/src/cache.js) and [src/github.js](/Users/matthewschwartz/projects/github/snapreview/src/github.js). This cache is process-local and non-durable. It reduces API churn but is not the source of truth for session state.

### Logs, metrics, and traces

Local code emits:

- structured logs and audit events from [src/logger.js](/Users/matthewschwartz/projects/github/snapreview/src/logger.js)
- Prometheus metrics from [src/metrics.js](/Users/matthewschwartz/projects/github/snapreview/src/metrics.js)
- OpenTelemetry traces from [src/tracing.js](/Users/matthewschwartz/projects/github/snapreview/src/tracing.js), [src/server.js](/Users/matthewschwartz/projects/github/snapreview/src/server.js), and [src/github.js](/Users/matthewschwartz/projects/github/snapreview/src/github.js)

Access tokens are redacted from logs, but logs and traces still carry operational metadata like request IDs, actor login, repo names, and PR numbers.

## How Sessions Are Isolated

Sessions are isolated by unique session IDs and server-side storage:

- each browser gets its own session cookie
- each session record is stored separately by `express-session`
- session IDs are regenerated after successful OAuth login to reduce fixation risk
- session records are not shared between users except through the backing store itself

In production, Redis is the intended session store. That means coworkers can use the app concurrently across one or more app instances without sharing memory or overwriting each other’s sessions.

## What Redis Does

Redis is an external prebuilt system, not code owned by this repo. SnapReview uses Redis for one main security-relevant job: durable shared session storage in production.

That matters because:

- the app does not need to keep authenticated session state only in one Node process
- multiple app replicas can see the same session store
- restarts do not immediately drop every active user session
- session isolation depends partly on Redis availability and security controls

This also means Redis becomes part of the trusted computing base for the deployment. If Redis is misconfigured or exposed, session confidentiality and integrity are at risk.

## Local Code vs Prebuilt Systems

Security-sensitive behavior owned by local application code includes:

- OAuth login flow orchestration
- session configuration
- CSRF validation
- trusted-origin enforcement
- rate limiting
- GitHub permission checks before write actions
- audit logging, metrics, and tracing

Security-sensitive behavior delegated to prebuilt or external systems includes:

- Redis for production session persistence
- GitHub for identity, OAuth token issuance, and repository authorization
- Express session middleware for cookie/session mechanics
- `helmet` and `express-rate-limit` for parts of HTTP hardening
- your ingress, VPN, DNS, and TLS termination layers for network exposure and transport protection

Those external systems amplify the security trust boundary. The app can be correct and still be unsafe if Redis, GitHub OAuth configuration, ingress policy, or secret delivery are weak.

## Current Strengths

- The app is per-user OAuth only, which preserves attribution and least privilege better than a shared server token.
- Mutating routes are protected by authentication, origin checks, CSRF checks, rate limits, and GitHub-side authorization checks.
- Production session handling is aligned with a multi-user internal deployment model.
- Audit logs and traces make it easier to understand who did what and when.
- The app is a better fit for a VPN-only endpoint behind Istio than for public internet exposure.

## Current Weaknesses

- Live validation of GitHub OAuth scopes and merge/close behavior in a real target org is still incomplete.
- End-to-end observability verification with Alloy, Loki, Mimir, and Tempo is still an operational follow-up item.
- The app still relies directly on GitHub’s permission model; it does not implement a second internal authorization layer.
- This is still an internal tool with a relatively small custom codebase, not a fully hardened internet-facing platform.

## Deployment Assumptions

The security posture described here assumes:

- the app is behind HTTPS
- `TRUST_PROXY` matches the real ingress chain
- production uses `SESSION_STORE=redis`
- secrets are injected securely and rotated outside the app
- access is restricted to trusted internal users, ideally via a VPN-only endpoint

If those assumptions are wrong, the actual security posture is weaker than this document describes.

## Security Reporting

There is no formal private disclosure workflow documented for this repo yet. For now, security issues should be reported through the team’s normal internal channel rather than opened as a public issue.
