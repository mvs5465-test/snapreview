# Security

> **Note for AI agents:** This file has three sections. Keep them in sync as the app evolves:
> - **Security Summary** — what the app is and why security matters. Update when the app's purpose or deployment context changes significantly.
> - **Security Model** — the layered defense architecture. Update when a layer is added, removed, or its known gaps change.
> - **Security Backlog** — the prioritized list of known security action items. This is the authoritative TODO list for security work. Add items here when new issues are found (in testing or code review), update status when work is done, and remove items when they are fully resolved and verified.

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
The app is designed for internal use behind a VPN or private network endpoint, not public internet exposure. It is not a multi-tenant SaaS product. Its security posture is calibrated for a small number of trusted users, not arbitrary public traffic.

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

**Known gaps:**
- Phase 1 (local Node.js) has no network-layer protection — anyone on the local network can reach it
- TLS enforcement at ingress is a deployment assumption, not enforced by app code
- `/metrics`, `/healthz`, `/readyz`, `/livez` are unauthenticated — reachable by anyone who can reach the server (see Backlog: BACK-001, BACK-004)
- "Private URL" is not a security control — see TEST-021

---

### Layer 2 — Authentication

**Purpose:** Ensure only real, identified GitHub users can access the app.

**Controls:**
- GitHub OAuth 2.0 — identity is delegated to GitHub, the app never handles passwords
- OAuth `state` parameter (random UUID) prevents CSRF during the login flow
- Session is regenerated after successful login — prevents session fixation
- `ALLOWED_GITHUB_USERS` allowlist — even valid GitHub users are rejected if not explicitly permitted
- Allowlist is deny-by-default when empty
- Existing sessions are re-checked against the allowlist on every request

**Known gaps:**
- OAuth state replay not yet tested — state should be invalidated after first use (see TEST-011)
- Allowlist bypass not yet tested — edge cases in username matching (see TEST-020)
- No MFA enforcement — app relies on whatever MFA GitHub has configured for the user

---

### Layer 3 — Session Management

**Purpose:** Bind authenticated identity to a browser securely, and limit the blast radius if a session is stolen.

**Controls:**
- `express-session` with server-side session storage (Redis in production, memory in dev)
- Session cookie is `HttpOnly` (not accessible to JS), `SameSite=Lax`, `Secure` in production
- Session cookie contains only a session ID — the actual session payload (including GitHub token) lives server-side
- Idle timeout + absolute TTL limit how long a stolen cookie remains useful
- `saveUninitialized: false` — no session created for unauthenticated requests
- `rolling: true` — idle timeout renews on activity

**Known gaps:**
- Session fixation protection present (`regenerate()`) but not yet dynamically confirmed (see TEST-010)
- In-memory session store used in dev — not suitable if dev machine is shared
- Redis auth and network exposure not yet validated for Phase 2 deployment (see BACK-002, TEST-017)

---

### Layer 4 — Authorization & Access Control

**Purpose:** Ensure authenticated users can only do what they're allowed to do.

**Controls:**
- GitHub token is per-user and scoped to that user's GitHub permissions — the app cannot do anything the user's token doesn't allow
- GitHub API enforces repository-level permissions on every write operation
- PR state validated before write actions (open/merged check)
- Viewer write permissions checked via GitHub API before merge/close
- Review action validated against allowlist: `Set(["APPROVE", "REQUEST_CHANGES", "COMMENT"])`

**Known gaps:**
- No app-level pre-check that a user has access to a target repo before forwarding write requests to GitHub — GitHub is the sole enforcement layer (see TEST-012, highest priority)
- Token scope check (`hasAnyScope`) silently bypasses when GitHub returns no `X-OAuth-Scopes` header — fail-open behavior (see TEST-006, BACK-006)
- No second internal authorization layer — the app fully delegates authorization to GitHub's permission model

---

### Layer 5 — CSRF & Request Integrity

**Purpose:** Ensure that mutating requests come from the legitimate app frontend, not from a forged cross-origin request.

**Controls:**
- HMAC-SHA256 signed CSRF tokens with timing-safe comparison
- Double-submit pattern: CSRF cookie + `X-CSRF-Token` header both validated on every mutating route
- `requireTrustedOrigin` middleware checks `Origin`/`Referer` against a configured allowlist
- `SameSite=Lax` on session cookie provides baseline CSRF protection at the browser level

**Known gaps:**
- Origin check fails **open** (allows all origins) if both `APP_BASE_URL` and `ALLOWED_ORIGINS` are unset — misconfiguration silently disables this layer (see TEST-003, BACK-003)
- CSRF secret falls back to a hardcoded known value if `SESSION_SECRET` is unset — startup check normally prevents this but it should be made impossible (see TEST-016, BACK-007)

---

### Layer 6 — Output Encoding & XSS Prevention

**Purpose:** Ensure user-controlled content from GitHub (PR bodies, comments, titles) cannot execute as code in the browser.

**Controls:**
- All server-side HTML rendering uses `esc()` consistently
- Strict CSP: `script-src 'self'`, no `unsafe-inline`, no `unsafe-eval`
- `safeExternalUrl()` validates all link/image URLs to `http:`/`https:` only
- `serializeJsonForHtml()` escapes `</script>` in embedded JSON data blocks
- Client-side `escapeHtml()` used before all `innerHTML` assignments

**Known gaps:**
- Markdown link label escaping relies on non-obvious call ordering rather than explicit `escapeHtml(label)` — latent regression risk (see TEST-009, BACK-008)
- `tone`/`kind` values interpolated into CSS class strings without escaping — safe now (values are local constants) but fragile if server-supplied data ever populates these fields

---

### Layer 7 — Input Validation

**Purpose:** Reject malformed or malicious inputs before they reach business logic or external APIs.

**Controls:**
- PR numbers coerced to `Number()` and validated with `Number.isFinite()`
- Review action validated against allowlist Set
- Review side validated against `Set(["LEFT", "RIGHT"])`
- Request body size limited to 256kb

**Known gaps:**
- No explicit positive-integer check on PR numbers — `Number.isFinite()` passes floats and very large numbers (see TEST-015)
- Dynamic testing of edge cases not yet performed

---

### Layer 8 — Rate Limiting

**Purpose:** Slow down brute force, enumeration, and abuse.

**Controls:**
- Login endpoints: 20 requests per 10 minutes
- Write endpoints: 60 requests per minute
- Configurable via env vars

**Known gaps:**
- Rate limiter IP keying may trust `X-Forwarded-For` without validating it came from a trusted proxy — allows IP spoofing to bypass limits (see TEST-014, BACK-005)
- No rate limiting on read endpoints — cache exhaustion possible (see TEST-008)

---

### Layer 9 — Secrets & Credential Management

**Purpose:** Ensure secrets (GitHub OAuth credentials, session secret, tokens) are never exposed or leaked.

**Controls:**
- Access tokens redacted from structured logs via pino `redact` config
- `req.headers.cookie`, `req.headers.authorization`, `body.client_secret`, `session.githubAuth.accessToken` all redacted
- Token not sent to client JS — only viewer login/avatar sent to browser
- In Kubernetes, secrets are injected via Secret-backed env vars (ESO-managed)
- `X-Powered-By` header disabled

**Known gaps:**
- Secret injection path not yet validated for Phase 2 deployment (see TEST-019)
- Stack traces exposed in 500 error responses to authenticated users — reveals internal file paths and library versions (see TEST-002, BACK-009)
- Redis URL (including password) visible in process environment — standard practice but worth noting

---

### Layer 10 — Observability & Auditability

**Purpose:** Detect attacks in progress and reconstruct what happened after the fact.

**Controls:**
- Structured JSON logs via pino (Loki-compatible)
- Audit events logged for: OAuth start/success/failure, logout, review submission, inline comments, merges, closes
- Prometheus metrics on `/metrics`
- OpenTelemetry traces exported over OTLP

**Known gaps:**
- Dockerfile `CMD` skips `bootstrap.js` — OTel tracing not initialized in production container (see TEST-005, BACK-010)
- No alerting defined on audit events — logs exist but no detection on top of them
- `/metrics` is unauthenticated — monitoring data readable without auth (see TEST-001, BACK-001)

---

## Security Backlog

Prioritized list of known security action items. Add new items here when issues are found. Update status when work starts or completes. Reference BATTLEGROUNDS.md test IDs where applicable.

**Status values:** `todo` | `in progress` | `done` | `won't fix`

---

### Critical

| ID | Item | Status | Ref |
|---|---|---|---|
| BACK-000 | Dynamically test cross-user authorization (can User A act on User B's PRs?) | `todo` | TEST-012 |

---

### High

| ID | Item | Status | Ref |
|---|---|---|---|
| BACK-001 | Add auth or network policy to `/metrics` endpoint | `todo` | TEST-001 |
| BACK-002 | Validate Redis is auth-protected and not reachable outside cluster in Phase 2 | `todo` | TEST-017 |
| BACK-003 | Fix origin check to fail closed when `APP_BASE_URL` + `ALLOWED_ORIGINS` both unset | `todo` | TEST-003 |

---

### Medium

| ID | Item | Status | Ref |
|---|---|---|---|
| BACK-004 | Strip sensitive config fields from `/healthz` and `/readyz` responses | `todo` | TEST-007 |
| BACK-005 | Validate rate limiter trust proxy config — confirm IP spoofing via `X-Forwarded-For` is not possible | `todo` | TEST-014 |
| BACK-006 | Fix `hasAnyScope` to fail closed when `X-OAuth-Scopes` header is absent | `todo` | TEST-006 |
| BACK-007 | Add `USER node` to Dockerfile | `todo` | TEST-004 |
| BACK-008 | Fix Dockerfile `CMD` to use `bootstrap.js` | `todo` | TEST-005 |
| BACK-009 | Replace `error.stack` in 500 responses with a generic message | `todo` | TEST-002 |
| BACK-010 | Confirm OTel tracing initializes correctly after fixing Dockerfile CMD | `todo` | TEST-005 |
| BACK-011 | Confirm HTTPS enforced at ingress in Phase 2 deployment | `todo` | TEST-018 |
| BACK-012 | Validate GitHub OAuth client secret injection path in Phase 2 | `todo` | TEST-019 |

---

### Low

| ID | Item | Status | Ref |
|---|---|---|---|
| BACK-013 | Fix CSRF secret fallback to throw instead of using hardcoded string | `todo` | TEST-016 |
| BACK-014 | Add explicit `escapeHtml(label)` to markdown `renderInline` link labels | `todo` | TEST-009 |
| BACK-015 | Add max-size eviction to `TtlCache` | `todo` | TEST-008 |
| BACK-016 | Add explicit positive-integer check to PR number validation | `todo` | TEST-015 |
| BACK-017 | Consider switching base image to distroless Node for reduced attack surface | `todo` | — |
| BACK-018 | Test `ALLOWED_GITHUB_USERS` allowlist for bypass edge cases | `todo` | TEST-020 |
| BACK-019 | Confirm OAuth state parameter is invalidated after first use (no replay) | `todo` | TEST-011 |
| BACK-020 | Define alerting on audit log events (failed logins, unexpected write actions) | `todo` | — |
