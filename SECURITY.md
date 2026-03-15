# Security

> **Note for AI agents:** This file has three sections. Keep them in sync as the app evolves:
> - **Security Summary** — what the app is and why security matters. Update when the app's purpose or deployment context changes significantly.
> - **Security Model** — the layered defense architecture. Update when a layer is added, removed, or its known gaps change. When new features are added (new auth layers, new config options, new middleware), update the relevant layer and add any new gaps discovered.
> - **Security Backlog** — the prioritized list of known security action items. This is the authoritative TODO list for security work. Add items here when new issues are found (in testing or code review), update status when work is done, and remove items when they are fully resolved and verified.

---

## Table of Contents

- [Security Summary](#security-summary)
- [Security Model](#security-model)
  - [Layer 1 — Network & Infrastructure](#layer-1--network--infrastructure)
  - [Layer 2 — Pre-Authentication (Workforce Gate)](#layer-2--pre-authentication-workforce-gate)
  - [Layer 3 — Authentication](#layer-3--authentication)
  - [Layer 4 — Session Management](#layer-4--session-management)
  - [Layer 5 — Authorization & Access Control](#layer-5--authorization--access-control)
  - [Layer 6 — CSRF & Request Integrity](#layer-6--csrf--request-integrity)
  - [Layer 7 — Output Encoding & XSS Prevention](#layer-7--output-encoding--xss-prevention)
  - [Layer 8 — Input Validation](#layer-8--input-validation)
  - [Layer 9 — Rate Limiting](#layer-9--rate-limiting)
  - [Layer 10 — Secrets & Credential Management](#layer-10--secrets--credential-management)
  - [Layer 11 — Observability & Auditability](#layer-11--observability--auditability)
- [Security Backlog](#security-backlog)

---

## Security Summary

SnapReview is a GitHub OAuth application that lets authenticated users manage pull requests — viewing, commenting, approving, requesting changes, and merging. It holds real GitHub OAuth tokens on behalf of multiple users and uses those tokens to perform real write operations on real repositories.

**Why this app is high value to an attacker:**
- A compromised session gives an attacker a live GitHub token scoped to a real user's account
- That token can merge code, approve reviews, and comment on PRs in any repo the victim has write access to
- The app may serve multiple users simultaneously, so one server-side vulnerability could expose all of their tokens
- Write actions (merge, approve) are irreversible or hard to undo

**Critical security path:**
The single most important chain to protect is: `browser session cookie → server session → GitHub access token → GitHub write API`. Every security layer in this app exists to protect some part of that chain. If an attacker can steal a session cookie, forge a session, bypass CSRF, or exfiltrate a token from the server, they own that user's GitHub access.

**Deployment context:**
The app is designed for internal use behind a VPN or private network endpoint, not public internet exposure. It is not a multi-tenant SaaS product. Its security posture is calibrated for a small number of trusted users, not arbitrary public traffic. In Phase 3 deployment it will sit behind an oauth2-proxy/Keycloak workforce auth layer before GitHub OAuth begins.

---

## Security Model

The app defends in layers. Each layer is described below with its purpose, how it contributes, and known gaps.

---

### Layer 1 — Network & Infrastructure

**Purpose:** Restrict who can reach the app at all. The strongest defense is not letting attackers send requests in the first place.

**Controls:**
- Intended deployment behind VPN or private endpoint (Phase 3)
- Kubernetes ingress controls external exposure (Phase 2+)
- TLS termination at ingress layer — cookies and tokens never travel in plaintext over the network
- `TRUST_PROXY` config aligns Express's view of client IPs with the actual ingress chain
- No pod `securityContext` yet — container runs as root (see Backlog: BACK-007)

**Known gaps:**
- Phase 1 (local Node.js) has no network-layer protection — anyone on the local network can reach it
- TLS enforcement at ingress is a deployment assumption, not enforced by app code
- `/metrics`, `/healthz`, `/readyz`, `/livez` are unauthenticated — reachable by anyone who can reach the server (see Backlog: BACK-001, BACK-004)
- No pod `securityContext` (`runAsNonRoot`, `readOnlyRootFilesystem`, capability drops) in Helm chart (see BACK-021)
- "Private URL" is not a security control — see TEST-021

---

### Layer 2 — Pre-Authentication (Workforce Gate)

**Purpose:** Optional upstream identity gate that requires proof of workforce identity (via oauth2-proxy, Keycloak, Istio, etc.) *before* GitHub OAuth begins. Adds a second independent identity check in front of the entire app.

**Controls:**
- `PREAUTH_MODE=trusted-header` enables enforcement of a trusted upstream identity header (default: `x-auth-request-user`)
- `INGRESS_SHARED_SECRET` is required in trusted-header mode and must match the upstream proxy secret header (default header: `x-ingress-shared-secret`)
- All normal app routes return 401 without the required header when enabled
- `PREAUTH_ALLOWED_GROUPS` optionally adds a group-level check — the upstream groups header must contain at least one allowed group; empty = allow all authenticated identities
- Groups parsed from header support comma, space, and semicolon delimiters — case-insensitive
- Bypass paths (`/metrics`, `/livez`, `/readyz`, `/healthz`) always skip preauth — required for k8s probes
- Invalid `PREAUTH_MODE` values throw at startup — no silent misconfiguration
- Missing `INGRESS_SHARED_SECRET` in trusted-header mode throws at startup — no silent proxy-trust downgrade
- Preauth identity (principal, email, groups) is attached to `req.preauth` for downstream audit logging
- Session is destroyed on preauth denial (no lingering unauthenticated sessions)
- Preauth mode, header names, and group config counts are exposed in `/readyz` for ops visibility
- Group denial is audit-logged with `reason: "preauth_group_not_allowed"`
- Proxy-secret denial is audit-logged with `reason: "invalid_preauth_proxy_secret"`

**Known gaps:**
- Direct reachability is still a deployment concern even with the shared secret: keep the Service `ClusterIP` only, keep the secret in a Kubernetes Secret, and add a NetworkPolicy so only the ingress controller can reach the pod (see TEST-025, BACK-022)
- `PREAUTH_ALLOWED_GROUPS=""` (default) silently means "allow all authenticated identities" — operators may assume empty = deny all, same footgun as `ALLOWED_GITHUB_REPOSITORIES` (see TEST-026, BACK-026)
- `hasPreauthIdentity` passes if *either* principal *or* email header is present — a request with only an email and no principal passes
- All preauth header names (`preauthIdentityHeader`, `preauthEmailHeader`, `preauthGroupsHeader`) are exposed unauthenticated in `/readyz` — tells an attacker exactly which headers to forge if they can bypass the proxy (see TEST-007, BACK-004)
- When `PREAUTH_MODE=disabled` (default), this entire layer is inactive — GitHub OAuth is the first gate

---

### Layer 3 — Authentication

**Purpose:** Ensure only real, identified GitHub users can access the app.

**Controls:**
- GitHub OAuth 2.0 — identity is delegated to GitHub, the app never handles passwords
- OAuth `state` parameter (random UUID) prevents CSRF during the login flow
- Session is regenerated after successful login — prevents session fixation
- `ALLOWED_GITHUB_USERS` allowlist — even valid GitHub users are rejected if not explicitly permitted
- Allowlist is deny-by-default when empty
- Existing sessions are re-checked against the allowlist on every authenticated request — revocation takes effect at next request
- OAuth is mandatory — app throws at startup without `CLIENT_ID`, `CLIENT_SECRET`, `SESSION_SECRET`, `APP_BASE_URL`

**Known gaps:**
- OAuth state replay not yet tested — state should be invalidated after first use (see TEST-011)
- `ALLOWED_GITHUB_USERS` allowlist bypass not yet tested — edge cases in username matching (see TEST-020)
- No MFA enforcement — app relies on whatever MFA GitHub has configured for the user

---

### Layer 4 — Session Management

**Purpose:** Bind authenticated identity to a browser securely, and limit the blast radius if a session is stolen.

**Controls:**
- `express-session` with server-side session storage (Redis in production, memory in dev)
- Session cookie is `HttpOnly` (not accessible to JS), `SameSite=Lax`, `Secure` in production
- Session cookie contains only a session ID — the actual session payload (including GitHub token) lives server-side
- Idle timeout (default 4h) + absolute TTL (default 12h) limit how long a stolen cookie remains useful
- `saveUninitialized: false` — no session created for unauthenticated requests
- `rolling: true` — idle timeout renews on activity
- Session regenerated after successful OAuth login — prevents session fixation

**Local vs. production session behavior (security-relevant differences):**

| Property | Local (no Redis) | Production-like local (Redis) | Production (k8s) |
|---|---|---|---|
| Store | In-memory | Redis (`SESSION_STORE=redis`) | Redis (required) |
| Sessions survive restart | No — all sessions wiped | Yes | Yes |
| Multi-instance sharing | No | Yes | Yes |
| `NODE_ENV=production` required | No | No | Yes (blocks in-memory) |
| `SESSION_COOKIE_SECURE` | Off by default | Off by default | On (TLS assumed) |
| Preauth testing | Optional — set `PREAUTH_MODE=trusted-header` and pass headers manually | Optional | Enforced if configured |

Security implications of the local/prod gap:
- In local mode, session tokens do not persist across restarts — session fixation and token theft tests must be run within a single session
- `SESSION_COOKIE_SECURE=false` locally means cookies are sent over HTTP — test environment does not reflect production cookie behavior; this must be accounted for when running Phase 1 tests
- In-memory store is single-process only — cannot test multi-replica session sharing or Redis-specific attack paths (TEST-017) locally without running Redis
- Production-like local setup (`SESSION_STORE=redis`, `REDIS_URL=redis://127.0.0.1:6379`) is the recommended baseline for security testing to match real session behavior: `docker run --name snapreview-redis -p 6379:6379 redis:7`

**Known gaps:**
- Session fixation protection present (`regenerate()`) but not yet dynamically confirmed (see TEST-010)
- Local dev with in-memory store is not suitable if dev machine is shared — all active sessions are accessible to anyone with process access
- Redis auth and network exposure not yet validated for Phase 2 deployment (see BACK-002, TEST-017)
- `SESSION_COOKIE_SECURE` defaults to off locally — Phase 1 security tests are not fully representative of production cookie security posture

---

### Layer 5 — Authorization & Access Control

**Purpose:** Ensure authenticated users can only access what they're permitted to, at the org, repo, and action level.

**Controls:**
- GitHub token is per-user and scoped to that user's GitHub permissions — the app cannot do anything the user's token doesn't allow
- GitHub API enforces repository-level permissions on every write operation
- `ALLOWED_GITHUB_ORGS` restricts which orgs are in scope (defaults to `GITHUB_ORG`)
- `ALLOWED_GITHUB_REPOSITORIES` optionally narrows to specific `org/repo` pairs
- `requireAllowedRepository` middleware enforces org/repo allowlist on every write endpoint and PR detail endpoint — denials are audit-logged
- `filterDashboardData` scrubs API responses server-side to only include allowed orgs/repos
- All case-insensitive comparison throughout access-control module — prevents `Alice` vs `alice` bypass
- PR state validated before write actions (open/merged check)
- Viewer write permissions checked via GitHub API before merge/close
- Review action validated against allowlist: `Set(["APPROVE", "REQUEST_CHANGES", "COMMENT"])`

**Known gaps:**
- `ALLOWED_GITHUB_REPOSITORIES=""` (the default) silently means "allow all repos in allowed orgs" — operators may assume empty = none allowed (see TEST-022, BACK-023)
- No app-level pre-check that a user has access to a target repo before forwarding write requests to GitHub — GitHub is the sole authorization enforcement layer (see TEST-012, BACK-000)
- No internal second authorization layer — the app fully delegates to GitHub's permission model
- `commitId` and `path` fields in inline comment endpoint have no local format validation (GitHub validates server-side, but defense-in-depth would add local checks)

---

### Layer 6 — CSRF & Request Integrity

**Purpose:** Ensure that mutating requests come from the legitimate app frontend, not from a forged cross-origin request.

**Controls:**
- HMAC-SHA256 signed CSRF tokens with timing-safe comparison (`crypto.timingSafeEqual`)
- Double-submit pattern: CSRF cookie + `X-CSRF-Token` header both validated on every mutating route
- `requireTrustedOrigin` middleware checks `Origin`/`Referer` against a configured allowlist on all mutating routes
- `SameSite=Lax` on session cookie provides baseline CSRF protection at the browser level
- All write endpoints use full middleware stack: `requireAuth` → `writeRateLimiter` → `requireTrustedOrigin` → `requireCsrf`

**Known gaps:**
- Origin check fails **open** (allows all origins) if both `APP_BASE_URL` and `ALLOWED_ORIGINS` are unset — misconfiguration silently disables this layer (see TEST-003, BACK-003)
- If both `Origin` and `Referer` headers are absent, `requireTrustedOrigin` passes through — CSRF token check is the remaining defense in that case
- CSRF secret falls back to a hardcoded known value if `SESSION_SECRET` is unset — startup check normally prevents this but the fallback should be made impossible (see TEST-016, BACK-007... err BACK-013)

---

### Layer 7 — Output Encoding & XSS Prevention

**Purpose:** Ensure user-controlled content from GitHub (PR bodies, comments, titles) cannot execute as code in the browser.

**Controls:**
- All server-side HTML rendering uses `esc()` consistently
- Strict CSP: `script-src 'self'`, no `unsafe-inline`, no `unsafe-eval`, `frame-ancestors 'none'`, `object-src 'none'`
- `safeExternalUrl()` validates all link/image URLs to `http:`/`https:` only
- `serializeJsonForHtml()` escapes `</script>` in embedded JSON data blocks
- Client-side `escapeHtml()` used before all `innerHTML` assignments

**Known gaps:**
- Markdown link label escaping relies on non-obvious call ordering rather than explicit `escapeHtml(label)` — latent regression risk (see TEST-009, BACK-014)
- `tone`/`kind` values interpolated into CSS class strings without escaping — safe now (values are local constants) but fragile if server-supplied data ever populates these fields

---

### Layer 8 — Input Validation

**Purpose:** Reject malformed or malicious inputs before they reach business logic or external APIs.

**Controls:**
- PR numbers coerced to `Number()` and validated as positive safe integers
- Review action validated against allowlist Set
- Review side validated against `Set(["LEFT", "RIGHT"])`
- Request body size limited to 256kb (configurable via `REQUEST_BODY_LIMIT`)
- `PREAUTH_MODE` validated against known values at startup — throws on unrecognized values
- All allowlist comparisons are case-normalized (lowercase) to prevent case-variation bypass

**Known gaps:**
- No format validation on `commitId` or `path` in inline comment endpoint — relies on GitHub API rejection
- No malformed-input tests for allowlist entries (null, undefined, path-traversal sequences like `../org`)
- Dynamic testing of edge cases not yet performed

---

### Layer 9 — Rate Limiting

**Purpose:** Slow down brute force, enumeration, and abuse.

**Controls:**
- Login endpoints: 20 requests per 10 minutes (configurable via `LOGIN_RATE_LIMIT_MAX`)
- Write endpoints: 60 requests per minute (configurable via `WRITE_RATE_LIMIT_MAX`)

**Known gaps:**
- `TRUST_PROXY: "true"` in Helm values trusts all proxy hops — a more precise hop count would prevent `X-Forwarded-For` spoofing from bypassing rate limits (see TEST-014, BACK-005)
- No rate limiting on read endpoints — cache exhaustion possible with many distinct repo/PR requests (see TEST-008)

---

### Layer 10 — Secrets & Credential Management

**Purpose:** Ensure secrets (GitHub OAuth credentials, session secret, tokens) are never exposed or leaked.

**Controls:**
- Access tokens redacted from structured logs via pino `redact` config
- `req.headers.cookie`, `req.headers.authorization`, `body.client_secret`, `session.githubAuth.accessToken` all redacted
- Token not sent to client JS — only viewer login/avatar sent to browser
- In Kubernetes, secrets injected via Secret-backed env vars (ESO-managed)
- `X-Powered-By` header disabled

**Known gaps:**
- Secret injection path not yet validated for Phase 2 deployment (see TEST-019, BACK-012)
- Stack traces exposed in 500 error responses to authenticated users — reveals internal file paths and library versions (see TEST-002, BACK-009)
- Redis URL (including password) visible in process environment — standard practice but worth noting

---

### Layer 11 — Observability & Auditability

**Purpose:** Detect attacks in progress and reconstruct what happened after the fact.

**Controls:**
- Structured JSON logs via pino (Loki-compatible)
- Audit events logged for: OAuth start/success/failure, logout, review submission, inline comments, merges, closes, access denied (including `requireAllowedRepository` denials and preauth denials)
- Prometheus metrics on `/metrics`
- OpenTelemetry traces exported over OTLP
- Preauth identity attached to `req.preauth` for downstream correlation

**Known gaps:**
- Dockerfile `CMD` skips `bootstrap.js` — OTel tracing not initialized in production container (see TEST-005, BACK-010)
- No alerting defined on audit events — logs exist but no detection layer on top of them
- `/metrics` is unauthenticated unless `METRICS_TOKEN` is configured — monitoring data stays readable without auth in default deployments (see TEST-001, BACK-001)

---

## Security Backlog

Prioritized list of known security action items. Add new items when issues are found. Update status when work starts or completes. Reference BATTLEGROUNDS.md test IDs where applicable.

**Status values:** `todo` | `in progress` | `done` | `won't fix`

---

### Critical

| ID | Item | Status | Ref |
|---|---|---|---|
| BACK-000 | Dynamically test cross-user authorization (can User A act on User B's PRs?) | `done` ✓ confirmed safe — org allowlist enforced at app layer | TEST-012 |

---

### High

| ID | Item | Status | Ref |
|---|---|---|---|
| BACK-001 | Add auth or network policy to `/metrics` endpoint | `done` optional `METRICS_TOKEN` auth shipped; deployments must set it or isolate `/metrics` | TEST-001 |
| BACK-002 | Validate Redis is auth-protected and not reachable outside cluster in Phase 2 | `todo` | TEST-017 |
| BACK-003 | Fix origin check to fail closed when `APP_BASE_URL` + `ALLOWED_ORIGINS` both unset | `todo` | TEST-003 |
| BACK-022 | Validate preauth header cannot be forged when app is directly reachable (bypass proxy) | `todo` (app-side shared-secret check landed; Phase 2/3 deployment validation still required) | TEST-025 |
| BACK-023 | Document or warn that empty `ALLOWED_GITHUB_REPOSITORIES` permits all repos in allowed orgs | `todo` | TEST-022 |
| BACK-026 | Document or warn that empty `PREAUTH_ALLOWED_GROUPS` permits all authenticated preauth identities | `todo` | TEST-026 |

---

### Medium

| ID | Item | Status | Ref |
|---|---|---|---|
| BACK-004 | Strip sensitive config fields (preauth header names, session config) from `/healthz` and `/readyz` | `todo` ⚠️ confirmed exploitable | TEST-007 |
| BACK-005 | Validate rate limiter trust proxy config — confirm IP spoofing via `X-Forwarded-For` is not possible in Phase 2 | `todo` (safe locally, retest Phase 2) | TEST-014 |
| BACK-006 | Fix `hasAnyScope` to fail closed when `X-OAuth-Scopes` header is absent | `complete` | TEST-006 |
| BACK-007 | Add `USER node` to Dockerfile | `todo` | TEST-004 |
| BACK-008 | Fix Dockerfile `CMD` to use `bootstrap.js` | `todo` | TEST-005 |
| BACK-009 | Replace `error.stack` in 500 responses with a generic message | `todo` ⚠️ confirmed exploitable — stack traces exposed on malformed JSON body | TEST-002 |
| BACK-010 | Confirm OTel tracing initializes correctly after fixing Dockerfile CMD | `todo` | TEST-005 |
| BACK-011 | Confirm HTTPS enforced at ingress in Phase 2 deployment | `todo` | TEST-018 |
| BACK-012 | Validate GitHub OAuth client secret injection path in Phase 2 | `todo` | TEST-019 |
| BACK-021 | Add pod `securityContext` to Helm chart (`runAsNonRoot`, `readOnlyRootFilesystem`, drop capabilities) | `todo` | TEST-004 |

---

### Low

| ID | Item | Status | Ref |
|---|---|---|---|
| BACK-013 | Fix CSRF secret fallback to throw instead of using hardcoded string | `todo` (fallback confirmed unreachable at runtime) | TEST-016 |
| BACK-014 | Add explicit `escapeHtml(label)` to markdown `renderInline` link labels | `todo` | TEST-009 |
| BACK-015 | Add max-size eviction to `TtlCache` | `done` | TEST-008 |
| BACK-016 | Add explicit positive-integer check to PR number validation | `todo` ⚠️ confirmed — negatives/floats/large ints reach GitHub API | TEST-015 |
| BACK-017 | Consider switching base image to distroless Node for reduced attack surface | `todo` | — |
| BACK-018 | Test `ALLOWED_GITHUB_USERS` allowlist for bypass edge cases | `todo` | TEST-020 |
| BACK-019 | Confirm OAuth state parameter is invalidated after first use (no replay) | `done` ✓ confirmed safe | TEST-011 |
| BACK-020 | Define alerting on audit log events (failed logins, unexpected write actions) | `todo` | — |
| BACK-024 | Add format validation for `commitId` and `path` in inline comment endpoint | `todo` | — |
| BACK-025 | Add tests for malformed allowlist inputs (null, path-traversal sequences) in access-control | `todo` | TEST-023 |
