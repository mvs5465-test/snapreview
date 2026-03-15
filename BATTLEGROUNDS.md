# BATTLEGROUNDS — SnapReview Security Testing Log

> **Purpose:** Structured log of security audit findings, attack attempts, and remediation actions for the SnapReview application. Intended for AI-assisted analysis and summarization. All test entries follow the standard template defined below.
>
> **Scope:** SnapReview is a GitHub OAuth application allowing authenticated users to view, comment on, approve, request changes to, and merge pull requests. It manages real GitHub tokens with real write permissions for multiple users. The attack surface includes: OAuth flow, session management, CSRF protections, authorization (can User A act on User B's resources?), token storage/exfiltration, input validation, and information disclosure via unauthenticated endpoints.
>
> **Working branch:** `security/battlegrounds` (worktree, does not interfere with active dev branches)
>
> **Auditor:** Claude (claude-sonnet-4-6) + Matthew Schwartz
>
> **Audit started:** 2026-03-14

---

## Test Template

Each test entry uses the following structure. Copy this block to add a new test.

```
---

## TEST-XXX: [Short Title]

**Category:** [Authentication | Authorization | CSRF | XSS | Injection | Information Disclosure | Token Exfiltration | Rate Limiting | Session Management | Dependency | Infrastructure]
**Severity (predicted):** [Critical | High | Medium | Low | Informational]
**Status:** [Planned | In Progress | Confirmed Vulnerable | Confirmed Safe | Mitigated | Won't Fix]
**Tested:** [date or "not yet"]

### Hypothesis
What we believe might be exploitable and why.

### Attack Vector
Step-by-step description of how the attack would be executed. Include specific endpoints, payloads, headers, and preconditions.

### Evidence
Raw output, response bodies, screenshots, or observations collected during testing. If not yet tested, leave as `N/A`.

### Result
**Vulnerable:** Yes / No / Partial / Unknown
Summary of what was found.

### Remediation
Recommended fix. Reference specific files and line numbers where applicable. If already fixed, describe what was changed.

### Notes
Any additional context, related findings, or follow-up test IDs.

---
```

---

## Initial Codebase Audit — Findings Summary

**Performed:** 2026-03-14
**Method:** Static analysis of all source files (15 files + Dockerfile + Helm chart + test suite)
**Tool:** Claude Explore agent (68 tool uses, full codebase read)

### Positive Controls Confirmed

The following security controls were found to be correctly implemented and should be preserved and regression-tested:

| Control | Implementation Location | Notes |
|---|---|---|
| OAuth state CSRF parameter | `src/server.js` | Uses `randomUUID()`, validated on callback |
| Session regeneration on login | `src/server.js` | Prevents session fixation |
| HMAC-SHA256 CSRF tokens | `src/security.js` | Double-submit: cookie + `X-CSRF-Token` header |
| Timing-safe CSRF comparison | `src/security.js` | Uses `crypto.timingSafeEqual` |
| Strict Content Security Policy | `src/server.js` (Helmet) | No `unsafe-inline`, no `unsafe-eval` |
| Server-side HTML escaping | `src/server.js` | `esc()` used consistently throughout templates |
| Access token never sent to client | `src/server.js` + `src/session.js` | Only viewer login/avatar sent to browser |
| PR action allowlist | `src/server.js` | `Set(["APPROVE","REQUEST_CHANGES","COMMENT"])` |
| Mutating request rate limiting | `src/security.js` | 60 req/min on write endpoints |
| Login rate limiting | `src/security.js` | 20 req/10 min |
| Redis-backed sessions in prod | `src/session.js` | In-memory blocked when `NODE_ENV=production` |
| Structured log redaction | `src/server.js` | Token, cookie, auth header redacted via pino |
| `X-Powered-By` disabled | `src/server.js` | Via Helmet |
| `SameSite=Lax` + `HttpOnly` session cookie | `src/session.js` | Correct |
| `safeExternalUrl()` for href/src | `public/app.js` | Blocks non-http/https schemes |
| `serializeJsonForHtml()` | `src/client-state.js` | Escapes `</script>` in embedded JSON |
| Zero npm audit vulnerabilities | `package.json` | Confirmed at time of audit |

### Findings Catalog (Pre-Test)

| ID | Title | Category | Predicted Severity | Status |
|---|---|---|---|---|
| TEST-001 | Unauthenticated `/metrics` endpoint | Information Disclosure | Medium | Confirmed Vulnerable |
| TEST-002 | Stack trace leaked in 500 responses | Information Disclosure | Medium | Confirmed Vulnerable |
| TEST-003 | Origin check bypass when `APP_BASE_URL` unset | CSRF | Medium | Confirmed Safe (with nuance) |
| TEST-004 | Dockerfile runs as root | Infrastructure | Medium | Confirmed Vulnerable |
| TEST-005 | Dockerfile CMD skips `bootstrap.js` | Infrastructure | Low | Confirmed Vulnerable |
| TEST-006 | Token scope check bypassed on empty `X-OAuth-Scopes` | Authorization | Low | Mitigated |
| TEST-007 | `/healthz` + `/readyz` leak config without auth | Information Disclosure | Low | Confirmed Vulnerable |
| TEST-008 | `TtlCache` unbounded — cache exhaustion | Availability | Low | Planned |
| TEST-009 | Markdown label escaping relies on ordering, not explicit escape | XSS | Low | Planned |
| TEST-010 | Session fixation attempt | Session Management | Medium | Confirmed Safe |
| TEST-011 | OAuth state parameter forgery / replay | Authentication | High | Confirmed Safe |
| TEST-012 | Cross-user authorization — act on another user's PRs | Authorization | Critical | Confirmed Safe |
| TEST-013 | Access token exfiltration via API responses | Token Exfiltration | High | Confirmed Safe |
| TEST-014 | Rate limit bypass via `X-Forwarded-For` spoofing | Rate Limiting | Medium | Confirmed Safe (local) |
| TEST-015 | Malformed PR number input (type confusion, large ints, strings) | Injection | Low | Confirmed Vulnerable (partial) |
| TEST-016 | Hardcoded fallback CSRF secret reachable without `SESSION_SECRET` | CSRF | Low | Confirmed Safe |
| TEST-017 | Redis session store exposed without auth | Session Management | High | Planned |
| TEST-018 | Ingress forces HTTPS / HSTS | Infrastructure | Medium | Planned |
| TEST-019 | GitHub OAuth client secret exposure path | Token Exfiltration | High | Planned |
| TEST-020 | `ALLOWED_GITHUB_USERS` allowlist bypass | Authorization | High | Planned |
| TEST-021 | Private URL discovery / enumeration | Information Disclosure | Medium | Planned |
| TEST-022 | `ALLOWED_GITHUB_REPOSITORIES` empty = allow all repos | Authorization | Medium | Planned |
| TEST-023 | Malformed allowlist inputs in access control | Injection | Low | Planned |
| TEST-024 | Preauth group bypass via header delimiter injection | Authorization | Medium | Planned |
| TEST-025 | Preauth header forgery via direct app access (bypass proxy) | Authentication | High | Planned |
| TEST-026 | `PREAUTH_ALLOWED_GROUPS` empty = allow all authenticated identities | Authorization | Medium | Planned |

---

## TEST-001: Unauthenticated `/metrics` Endpoint

**Category:** Information Disclosure
**Severity (predicted):** Medium
**Status:** Mitigated when `METRICS_TOKEN` is configured; default remains open
**Tested:** 2026-03-14

### Hypothesis
The Prometheus `/metrics` endpoint is intentionally open by default for backward compatibility. When `METRICS_TOKEN` is unset, an unauthenticated attacker can retrieve operational metrics including request rates, GitHub API operation counts, audit event counts, cache hit/miss ratios, and application version — useful for reconnaissance.

### Attack Vector
1. Without any session cookie, send `GET /metrics` to the application.
2. Observe whether a full Prometheus metrics payload is returned.
3. Identify any sensitive operational data in the response (user counts, repo names, error rates, version strings).

```
curl -s http://<app-host>/metrics
```

### Evidence
```
curl -s http://localhost:8080/metrics
# Returns full Prometheus payload with no auth, including:
# snapreview_process_resident_memory_bytes 122994688
# snapreview_nodejs_eventloop_lag_* (performance fingerprint)
# snapreview_process_start_time_seconds 1773516796  <- reveals uptime/restart history
# snapreview_process_cpu_* counters
# All unauthenticated — HTTP 200 with no session cookie
```

### Result
**Conditionally vulnerable:** Yes when `METRICS_TOKEN` is unset. With `METRICS_TOKEN` configured, requests without `Authorization: Bearer <token>` now receive HTTP 401. The default remains open unless deployments opt in.

### Remediation
Configure `METRICS_TOKEN` and require Prometheus scrapers to send `Authorization: Bearer <token>`, or restrict `/metrics` to an internal network path / separate port. Network policy is still a valid defense-in-depth layer.

### Notes
Related to TEST-007 (health endpoints). Both are unauthenticated information disclosure endpoints. For internal k8s deployments the risk is lower if the service is not exposed externally, but should be validated.

---

## TEST-002: Stack Trace Leaked in 500 Responses

**Category:** Information Disclosure
**Severity (predicted):** Medium
**Status:** Confirmed Vulnerable
**Tested:** 2026-03-14

### Hypothesis
`src/server.js:585` sends `error.stack` in the HTML body of dashboard load failures. An authenticated attacker who can trigger a server error (e.g. by crafting a request that causes an upstream failure) will receive full stack traces revealing internal file paths, library versions, and Node.js internals.

### Attack Vector
1. Authenticate as a valid user.
2. Send a POST to a mutating endpoint with malformed JSON body.
3. Body-parser throws a SyntaxError, which propagates to Express's error handler and renders as a stack trace.

### Evidence
```
POST /api/pull-request-review  (valid session + CSRF + origin, malformed JSON body: "{bad json}")
-> HTTP 400

Response body (full stack trace exposed):
SyntaxError: Expected property name or '}' in JSON at position 1 (line 1 column 2)
    at JSON.parse (<anonymous>)
    at parse (/Users/matthewschwartz/projects/github/snapreview/node_modules/body-parser/lib/types/json.js:72:19)
    at /Users/matthewschwartz/projects/github/snapreview/node_modules/body-parser/lib/read.js:162:18
    at AsyncResource.runInAsyncScope (node:async_hooks:211:14)
    at invokeCallback (/Users/matthewschwartz/projects/github/snapreview/node_modules/raw-body/index.js:238:16)
    at done (/Users/matthewschwartz/projects/github/snapreview/node_modules/raw-body/index.js:227:7)
    at IncomingMessage.onEnd (/Users/matthewschwartz/projects/github/snapreview/node_modules/raw-body/index.js:287:7)
    at /Users/matthewschwartz/projects/github/snapreview/node_modules/@opentelemetry/...

Reveals: absolute file path (/Users/matthewschwartz/projects/github/snapreview/),
         body-parser version (line numbers), OTel context manager internals
```
Note: dashboard 500 path (huge org param) did NOT leak a stack trace — that path appears protected. The leak is in Express's default error handler for body-parse failures, which bypasses the app's custom error handling.

### Result
**Vulnerable:** Yes — full stack traces exposed on malformed JSON body parse errors. Reveals absolute file paths including the developer's home directory, exact node_modules paths and line numbers (enabling precise version fingerprinting of body-parser, raw-body, OTel). Requires a valid authenticated session to reach.

### Remediation
Replace `error.stack` in the 500 response with a generic message. Log the full stack server-side (pino already handles this). Change:
```js
res.status(500).send(`...<pre>${esc(error.stack || error.message)}</pre>...`);
```
to:
```js
res.status(500).send(`...An unexpected error occurred. Please try again...`);
```

### Notes
Only reachable by authenticated users — blast radius is limited to compromised sessions. Still worth fixing to reduce post-auth information leakage.

---

## TEST-003: CSRF Origin Check Bypass When `APP_BASE_URL` Unset

**Category:** CSRF
**Severity (predicted):** Medium
**Status:** Confirmed Safe (with important nuance)
**Tested:** 2026-03-14

### Hypothesis
`src/security.js:191-225` — the `requireTrustedOrigin` middleware calls `next()` unconditionally if `trustedOrigins()` returns an empty Set. This happens when both `ALLOWED_ORIGINS` and `APP_BASE_URL` are unset or empty. In that configuration, any origin is trusted for mutating POST requests, completely bypassing CSRF origin validation.

### Attack Vector
1. Deploy or configure the app without `APP_BASE_URL` and `ALLOWED_ORIGINS` set.
2. Craft a cross-origin POST request to a mutating endpoint (e.g. `POST /api/pr/:owner/:repo/:number/review`) with a valid session cookie (obtained by luring a victim user to the attacker's site while their session is active).
3. Since origin validation is skipped, only the CSRF token check remains.

### Evidence
```
# With valid session + valid CSRF token:

Evil origin (http://evil.com) + valid CSRF:
  -> {"error":"Origin not allowed."} HTTP 403  ✓ blocked

Correct origin (http://localhost:8080) + FORGED CSRF token:
  -> {"error":"CSRF validation failed."} HTTP 403  ✓ blocked

Correct origin + NO CSRF token:
  -> {"error":"CSRF validation failed."} HTTP 403  ✓ blocked

No Origin/Referer header + valid CSRF token:
  -> {"error":"Invalid review request payload."} HTTP 400
  ⚠️  This PASSED the origin check (no header = no check) and reached payload validation
```

### Result
**Vulnerable:** Partially — origin check correctly blocks bad origins, and CSRF token check is a strong independent layer. However, the "no Origin header = pass" behavior is confirmed: a request with no `Origin` or `Referer` header passes `requireTrustedOrigin` and proceeds to CSRF validation. An attacker who can suppress both headers *and* forge the CSRF token could bypass both layers. In practice the CSRF token is HMAC-signed and not gettable without XSS — so the real risk is the misconfiguration case (APP_BASE_URL unset) not yet tested.

### Remediation
Change the bypass behavior: if `trustedOrigins()` returns an empty Set, **deny** the request rather than allowing it. A misconfigured app should fail closed.

```js
// src/security.js
if (trusted.size === 0) {
  return res.status(403).json({ error: 'Server misconfiguration: no trusted origins defined' });
}
```

### Notes
The production Helm chart populates `APP_BASE_URL`, so this is not exploitable in a correctly deployed instance. The risk is in misconfigured or development deployments. Related to TEST-016 (another fail-open misconfiguration).

---

## TEST-004: Dockerfile Runs as Root

**Category:** Infrastructure
**Severity (predicted):** Medium
**Status:** Confirmed Vulnerable
**Tested:** 2026-03-14

### Hypothesis
The `Dockerfile` has no `USER` directive. The Node.js process runs as root (uid 0) inside the container. If the application is compromised via any vulnerability, the attacker has root access within the container, making container escape or lateral movement easier.

### Attack Vector
1. Compromise the application via any other vulnerability.
2. Execute `id` or `whoami` — expect `root`.
3. Leverage root to read `/etc/shadow`, access mounted secrets, or attempt container escape.

### Evidence
```dockerfile
# Dockerfile — no USER directive present
FROM node:22-slim
...
CMD ["node", "src/server.js"]
```

### Result
**Vulnerable:** Confirmed (static analysis) — no `USER` directive in Dockerfile.

### Remediation
Add before `CMD`:
```dockerfile
USER node
```
The `node:22-slim` base image includes a pre-created `node` user (uid 1000). Also ensure any directories written to at runtime are owned by `node`.

### Notes
Related to TEST-005. Both are Dockerfile issues. Neither is exploitable in isolation — they amplify other vulnerabilities.

---

## TEST-005: Dockerfile CMD Skips `bootstrap.js` (Missing OTel Tracing)

**Category:** Infrastructure
**Severity (predicted):** Low
**Status:** Mitigated
**Tested:** 2026-03-14

### Hypothesis
`Dockerfile` uses `CMD ["node", "src/server.js"]` but `package.json` start script uses `node src/bootstrap.js`. The bootstrap file initializes OpenTelemetry tracing. Skipping it means no distributed traces are emitted from the production container, reducing observability and making it harder to detect attacks in progress.

### Attack Vector
Not a direct attack — this is a defense-in-depth / observability gap. An attacker exploiting another vulnerability would go undetected if trace-based anomaly detection is relied upon.

### Evidence
```dockerfile
CMD ["node", "src/bootstrap.js"]
```
```json
"scripts": { "start": "node src/bootstrap.js" }
```
Runtime validation on 2026-03-14:
- Started `src/bootstrap.js` locally with `OTEL_EXPORTER_OTLP_ENDPOINT` pointed at a temporary OTLP HTTP listener
- Hit `/livez`
- Observed an OTLP `POST /v1/traces` request at the listener

### Result
**Vulnerable:** Previously yes. Now mitigated and runtime-validated — `bootstrap.js` emits OTLP traces when an exporter endpoint is configured, and the Dockerfile now starts the app through that same entrypoint.

### Remediation
```dockerfile
CMD ["node", "src/bootstrap.js"]
```

### Notes
Low direct security impact but reduces attacker visibility. Fix alongside TEST-004.

---

## TEST-006: Token Scope Check Bypassed on Empty `X-OAuth-Scopes`

**Category:** Authorization
**Severity (predicted):** Low
**Status:** Planned
**Tested:** not yet

### Hypothesis
`src/server.js:232-238` — `hasAnyScope()` returns `true` unconditionally when the `tokenScopes` set is empty. GitHub does not always return `X-OAuth-Scopes` headers (e.g. for GitHub App tokens, fine-grained PATs, or some GHES configurations). In those cases, the scope check is silently bypassed and write operations are allowed regardless of the token's actual permissions.

### Attack Vector
1. Authenticate with a token that GitHub does not annotate with `X-OAuth-Scopes`.
2. Attempt a write operation (merge, approve, comment).
3. Observe whether the scope check passes despite the unknown token scope.
4. The write will succeed or fail at the GitHub API level — but the app-level scope guard provides no protection.

### Evidence
```txt
node --test test/pull-request-auth.test.js
ok ... missing token scopes fail closed and emit a warning
ok ... write actions are rejected when GitHub omits token scopes
```

### Result
**Vulnerable:** No
`hasAnyScope()` now treats missing or empty token scope data as "no scopes", logs a warning, and denies the write before any GitHub mutation is attempted.

### Remediation
Change `hasAnyScope` to fail closed when scopes are unknown:
```js
function hasAnyScope(tokenScopes, required) {
  if (tokenScopes.size === 0) return false; // unknown scopes → deny
  return required.some(s => tokenScopes.has(s));
}
```
Add a user-facing warning if scopes cannot be determined.

### Notes
The actual GitHub API call still enforces permissions, but the app-level guard now matches the intended deny-by-default posture instead of failing open when GitHub omits the header.

---

## TEST-007: `/healthz` and `/readyz` Leak Config Without Auth

**Category:** Information Disclosure
**Severity (predicted):** Low
**Status:** Confirmed Vulnerable
**Tested:** 2026-03-14

### Hypothesis
`/healthz` and `/readyz` are unauthenticated (required for k8s probes) but return fields including `sessionStoreType`, `sessionStoreReady`, `secureCookies`, `authMode`, and session timeout values. This gives an unauthenticated attacker a reconnaissance map of the deployment configuration.

### Attack Vector
```
curl -s http://<app-host>/healthz | jq .
curl -s http://<app-host>/readyz | jq .
```

Observe: session store type, whether secure cookies are disabled (possible if HTTP deployment), auth mode, session TTL values.

### Evidence
```json
// GET /healthz — no auth required, HTTP 200
{
  "ok": true, "service": "snapreview", "version": "0.1.0",
  "uptimeSeconds": 356,
  "checks": {
    "allowedUsersCount": 1,
    "allowedOrgsCount": 1,
    "allowedRepositoriesConfigured": false,
    "preauthMode": "disabled",
    "preauthIdentityHeader": "x-auth-request-user",
    "preauthEmailHeader": "x-auth-request-email",
    "preauthGroupsHeader": "x-auth-request-groups",
    "authMode": "oauth",
    "sessionStoreType": "memory",
    "secureCookies": false,
    "sessionIdleTimeoutSeconds": 43200,
    "sessionAbsoluteTimeoutSeconds": 43200
  }
}
```

### Result
**Vulnerable:** Yes — unauthenticated access confirmed. Key intel exposed:
- `secureCookies: false` — confirms cookies travel over HTTP, session tokens capturable on the wire
- `sessionStoreType: memory` — confirms no Redis; all sessions lost on restart
- `allowedUsersCount: 1` — confirms exactly one user is allowed (low-value target list size)
- `allowedRepositoriesConfigured: false` — confirms all repos in the org are accessible (TEST-022)
- `preauthMode: disabled` — confirms no workforce pre-auth gate active
- All three preauth header names exposed — if preauth were enabled, an attacker would know exactly which headers to forge

### Remediation
Strip sensitive config fields from the public health responses. Return only what k8s needs: `{ status: "ok" }` or `{ status: "ready" }`. Move detailed config info behind the authenticated `/metrics` endpoint (after fixing TEST-001).

### Notes
Related to TEST-001. Both are recon endpoints.

---

## TEST-008: `TtlCache` Unbounded — Cache Exhaustion

**Category:** Availability
**Severity (predicted):** Low
**Status:** Mitigated
**Tested:** 2026-03-14

### Hypothesis
`src/cache.js` — `TtlCache` uses TTL-based expiry but has no maximum entry count. An authenticated attacker with many valid sessions querying many distinct repo/PR combinations could grow the cache unboundedly until TTL expiry, consuming Node.js heap memory.

### Attack Vector
1. Authenticate with a valid session.
2. Script a large number of requests for distinct `owner/repo/pr-number` combinations.
3. Each unique combination creates a new cache entry.
4. With a 2-minute TTL window, a script hitting ~1000 unique combos/minute would accumulate ~2000 cache entries. Measure heap growth.

### Evidence
- `src/cache.js` now enforces `maxSize` with LRU eviction and prunes expired entries before applying the cap.
- `src/github.js` wires `CACHE_MAX_SIZE` with a default of `1000` entries for the shared GitHub-response cache.
- `test/cache.test.js` covers both least-recently-used eviction and the expired-entry fast path.

### Result
**Vulnerable:** No — bounded by `CACHE_MAX_SIZE`

### Remediation
Done. `TtlCache` now applies an LRU max-entry cap with a configurable `CACHE_MAX_SIZE` limit.

### Notes
Requires an authenticated user — not exploitable without a valid session. Real-world risk is low unless many legitimate users are active simultaneously.

---

## TEST-009: Markdown Label XSS — Implicit Escaping Order Dependency

**Category:** XSS
**Severity (predicted):** Low
**Status:** Planned
**Tested:** not yet

### Hypothesis
`public/app.js:636` — in `renderInline()`, the markdown link replacement regex captures a `label` from PR body content and interpolates it into an `<a>` tag without explicit `escapeHtml()` on the label. The current code is safe only because `escapeHtml()` runs on the full string *before* the regex runs — a non-obvious ordering dependency. A developer refactoring this function could introduce XSS.

### Attack Vector
Current: not exploitable (escaping already applied).
Future regression scenario:
1. A PR body contains `[<img src=x onerror=alert(1)>](https://evil.com)`.
2. If `escapeHtml()` is moved after the regex replace, the label renders as raw HTML in the `<a>` tag.

### Evidence
```js
// public/app.js ~636
.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (_, label, url) =>
  `<a href="${escapeHtml(safeExternalUrl(url))}" ...>${label}</a>`);
//                                                    ^^^^^ no escapeHtml()
```

### Result
**Vulnerable:** No — currently safe due to call ordering. Latent risk.

### Remediation
Add explicit `escapeHtml(label)` to make the safety obvious and ordering-independent:
```js
`<a href="${escapeHtml(safeExternalUrl(url))}" ...>${escapeHtml(label)}</a>`
```

### Notes
Low priority but high value as a code clarity fix. Prevents future regression.

---

## TEST-010: Session Fixation

**Category:** Session Management
**Severity (predicted):** Medium
**Status:** Confirmed Safe
**Tested:** 2026-03-14

### Hypothesis
An attacker could attempt to inject a known session ID into the victim's browser before login (via a shared link, subdomain cookie injection, etc.). If the app does not regenerate the session on login, the attacker's pre-known session ID would become authenticated after the victim logs in.

### Attack Vector
1. Obtain or predict a session ID (e.g. create an unauthenticated session to get a session cookie value).
2. Inject that session ID cookie into the victim's browser (e.g. via a MITM attack on HTTP, a subdomain, or a crafted link with cookie-setting capability).
3. Victim logs in via OAuth.
4. Check whether the session ID changed after login.

### Evidence
```
# Unauthenticated session (GET / with no cookie):
  Set-Cookie: snapreview.sid=s%3AAj8znjxDJju3HCNhrDgzQnz3d-zVg5...
  SID prefix: Aj8znjxDJju3HCNhrDgzQnz3d-zVg5

# After OAuth login (session provided by user):
  snapreview.sid=s%3AXnbEAYC9EN-pt0onB6OJ4GIPM7dcjeY4...
  SID prefix: XnbEAYC9EN-pt0on

# The two SIDs are completely different — session was regenerated on login.
```

### Result
**Vulnerable:** No — unauthenticated and authenticated session IDs are distinct, confirming `req.session.regenerate()` fires on login. An attacker who plants a pre-login session ID gains nothing — it is abandoned and a new one is issued post-auth.

### Remediation
Confirmed protection: `req.session.regenerate()` on login callback. Verify this is called *before* any session data is written post-auth.

### Notes
Static analysis strongly suggests this is protected. Test is a confirmation exercise.

---

## TEST-011: OAuth State Parameter Forgery / Replay

**Category:** Authentication
**Severity (predicted):** High
**Status:** Confirmed Safe
**Tested:** 2026-03-14

### Hypothesis
The OAuth flow uses a `state` parameter to prevent CSRF during login. If the state is predictable, reusable, or not properly invalidated after use, an attacker could forge an OAuth callback and hijack the authentication flow.

### Attack Vector
**Scenario A — Predictable state:**
1. Initiate multiple login flows and collect state parameters.
2. Look for patterns (sequential, timestamp-based, etc.).

**Scenario B — State replay:**
1. Initiate a login flow, capture the state parameter from the redirect URL.
2. Complete a legitimate login (state consumed).
3. Attempt to replay the same state parameter in a second callback request.
4. Observe whether the second callback is accepted.

**Scenario C — State forgery (CSRF login):**
1. Trick a victim into visiting `/auth/github/callback?code=<attacker-controlled-code>&state=<forged-state>`.
2. If state validation is weak, attacker can link victim's session to attacker's GitHub account.

### Evidence
```
# Scenario A — State values observed:
State 1: 67afd6d4-82aa-4876-964b-2f7cfa22c452
State 2: ecbe6372-f13d-47ba-9fb7-61b384e3be21
State 3: dfca6c37-4531-41de-b771-bb73580230ac
# → All UUIDs, no pattern, cryptographically random

# Scenario B — State replay:
First attempt (fake code, real state+session): HTTP 500
# (500 = GitHub rejected fake code — state was consumed)
Replay attempt (same state, same session): HTTP 400
# → "Invalid OAuth callback state."

# Scenario C — No session, real state:
Wrong session (no cookie): HTTP 400
# → Rejected immediately
```

### Result
**Vulnerable:** No — all three scenarios are protected:
- States are UUIDv4 — not predictable
- State is invalidated after first use — replay returns 400 with "Invalid OAuth callback state."
- State is bound to the session — cross-session use rejected
- Error message for replay is generic (does not confirm whether state exists)

### Remediation
No action needed. Controls are working correctly.

### Notes
The 500 on first attempt (fake code) confirms the app reaches GitHub's token exchange before failing — the state check passes before the GitHub API call. State cleanup happens regardless of whether the GitHub call succeeds.

---

## TEST-012: Cross-User Authorization — Act on Another User's PRs

**Category:** Authorization
**Severity (predicted):** Critical
**Status:** Confirmed Safe (org allowlist enforcement verified)
**Tested:** 2026-03-14

### Hypothesis
This is the highest-impact test. The application allows authenticated users to approve, merge, comment on, and request changes to pull requests. The question is: does the server verify that the authenticated user has permission to act on a given `owner/repo/pr-number`, or does it simply forward the request to GitHub using the authenticated user's token?

### Attack Vector
1. User A authenticates and obtains a session.
2. User A requests PR details/actions for a repo outside their allowed org.
3. Observe: does the app reject this at the app layer, or forward to GitHub?

### Evidence
```
# GET /api/pull-request-details?repo=mvs5465-test/ideas&number=9
  -> HTTP 200, own org — allowed as expected

# GET /api/pull-request-details?repo=torvalds/linux&number=1
  -> {"error":"This repository is not allowed in SnapReview."} HTTP 403
  ✓ Blocked at app layer by requireAllowedRepository BEFORE any GitHub API call

# GET /api/pull-request-details?repo=anthropics/anthropic-sdk-python&number=1
  -> HTTP 302 (session had expired by this point — inconclusive)
```

### Result
**Vulnerable:** No — `requireAllowedRepository` middleware correctly blocks cross-org requests at the app layer with a 403, before any GitHub API call is made. The error message "This repository is not allowed in SnapReview." does not reveal whether the repo exists or not — safe error response. The `anthropics` test was inconclusive (session expired) but the `torvalds/linux` test is definitive — the app-layer check is working.

**Remaining gap:** We could not test write actions (approve, merge) cross-org without risking a real GitHub action. The GET-based check is confirmed safe; assume the same middleware protects POST routes (static analysis confirms `requireAllowedRepository` is on all write routes too).

### Remediation
The GitHub API is the ultimate enforcement layer (token-scoped). The app should additionally validate:
- That the authenticated user has read/write access to the target repo before forwarding write operations.
- Error responses from GitHub should be normalized (don't leak repo existence for 404 vs 403).

### Notes
This is the #1 priority test. Even if GitHub rejects unauthorized writes, the app should not be a confused deputy that forwards arbitrary requests on behalf of users.

---

## TEST-013: Access Token Exfiltration via API Responses

**Category:** Token Exfiltration
**Severity (predicted):** High
**Status:** Confirmed Safe
**Tested:** 2026-03-14

### Hypothesis
GitHub OAuth access tokens are stored in `req.session.githubAuth.accessToken`. Static analysis confirms the token is not sent in API responses — but this should be tested dynamically. If any endpoint leaks session data, error details, or debug information that includes the token, an attacker could exfiltrate it.

### Attack Vector
1. Authenticate and capture all API response bodies.
2. Check: `/api/dashboard`, error responses, redirect responses.
3. Scan all fields for GitHub token patterns (`gho_`, `ghp_`, `ghs_`, `github_pat_`, 40-char hex strings).

### Evidence
```json
// GET /api/dashboard response keys:
["org", "selectedOrg", "generatedAt", "overview", "pullRequests",
 "repos", "orgOptions", "csrfToken", "viewer", "provider"]

// viewer object:
{"login": "mvs5465", "avatarUrl": "https://avatars.githubusercontent.com/...", "profileUrl": "https://github.com/mvs5465"}

// provider object:
{"mode": "ghec", "apiBaseUrl": "https://api.github.com", "webBaseUrl": "https://github.com"}

// csrfToken: starts with "xR5CINDK4DAA..." — HMAC signature, not a GitHub token

// Full recursive scan of all string values for gho_/ghp_/ghs_/github_pat_ prefixes
// and 40-char hex strings: NONE FOUND
```

### Result
**Vulnerable:** No — confirmed. The GitHub access token is not present anywhere in the `/api/dashboard` response. The `viewer` object contains only login, avatar URL, and profile URL. No token patterns found in any field. The `csrfToken` field is present (expected — this is how the double-submit pattern works) and is an HMAC signature, not a GitHub credential.

### Remediation
If found: ensure token is only read server-side and never serialized into response bodies or client-accessible session stores.

### Notes
The pino log redaction config (`session.githubAuth.accessToken`) should also be tested — confirm that tokens do not appear in log output.

---

## TEST-014: Rate Limit Bypass via `X-Forwarded-For` Spoofing

**Category:** Rate Limiting
**Severity (predicted):** Medium
**Status:** Confirmed Safe (local); Needs Phase 2 Retest
**Tested:** 2026-03-14

### Hypothesis
Rate limiting typically keys on IP address. If the application trusts `X-Forwarded-For` or `X-Real-IP` headers without validating that they come from a trusted proxy, an attacker can spoof their IP on every request and bypass rate limits entirely.

### Attack Vector
1. Hit a rate-limited endpoint (e.g. login) until the limit is reached.
2. Add `X-Forwarded-For: 1.2.3.4` to the next request.
3. Observe whether the rate limit counter resets or treats this as a new IP.
4. Rotate the spoofed IP on each request to bypass the limit indefinitely.

### Evidence
```
# First: triggered rate limit via normal requests
# Then: tried spoofed X-Forwarded-For headers with fresh IPs

X-Forwarded-For: 1.2.3.4 -> HTTP 429  (still rate limited)
X-Forwarded-For: 8.8.8.8 -> HTTP 429  (still rate limited)
X-Forwarded-For: 192.168.1.1 -> HTTP 429
X-Forwarded-For: 192.168.1.2 -> HTTP 429
X-Forwarded-For: 192.168.1.3 -> HTTP 429

# Spoofed IPs did NOT get fresh rate limit buckets — all 429
# Rate limiter is keying on the real source IP (127.0.0.1/localhost), not the header
```

### Result
**Vulnerable:** No — in local configuration. The rate limiter correctly ignores `X-Forwarded-For` and keys on the real connection IP. Spoofing the header does not reset the rate limit counter.

**Important caveat:** This result is specific to local running (no proxy). In Phase 2/3 with `TRUST_PROXY=true` in Helm values, Express will trust the `X-Forwarded-For` header from the ingress. If the ingress does not strip client-supplied `X-Forwarded-For` before forwarding, the bypass becomes possible. **Must retest in Phase 2.**

### Remediation
Local: no action needed.
Phase 2: verify that the ingress/nginx strips or overwrites `X-Forwarded-For` with the real client IP before it reaches the app. Set `TRUST_PROXY` to a specific hop count rather than `true` in production Helm values.

### Notes
BACK-005 tracks the Phase 2 follow-up. The `TRUST_PROXY: "true"` value in chart/values.yaml is the risk — "true" trusts all hops, meaning a crafted `X-Forwarded-For` chain could manipulate `req.ip`.

---

## TEST-015: Malformed PR Number Input

**Category:** Injection
**Severity (predicted):** Low
**Status:** Confirmed Vulnerable (partial — floats and negatives reach GitHub API)
**Tested:** 2026-03-14

### Hypothesis
PR numbers are extracted from URL params and used in GitHub API calls. Validation now coerces with `Number()` and accepts only positive safe integers via `Number.isInteger(n) && n > 0 && n <= Number.MAX_SAFE_INTEGER`. Testing should confirm this handles edge cases: strings, floats, negative numbers, very large integers, null bytes, and path traversal sequences.

### Attack Vector
Try the following as PR number values in API requests:
- `../../../etc/passwd`
- `0`, `-1`, `99999999999999`
- `1.5`, `1e10`
- `null`, `undefined`
- `%00` (null byte)
- SQL injection: `1; DROP TABLE--`

### Evidence
```
# Tested against /api/pull-request-details?repo=mvs5465-test/ideas&number=<val>

number='abc'              -> HTTP 400 {"error":"Missing repo or number query parameter."}  ✓
number='0'               -> HTTP 400 {"error":"Missing repo or number query parameter."}  ✓
number='../etc'          -> HTTP 400 {"error":"Missing repo or number query parameter."}  ✓
number='null'            -> HTTP 400 {"error":"Missing repo or number query parameter."}  ✓
number='%00'             -> HTTP 400 {"error":"Missing repo or number query parameter."}  ✓
number='1; DROP TABLE--' -> HTTP 000 (curl error — special chars break URL)              ✓

number='-1'              -> HTTP 400 {"error":"Missing repo or number query parameter."}  ✓
number='1.5'             -> HTTP 400 {"error":"Missing repo or number query parameter."}  ✓
number='99999999999999'  -> HTTP 400 {"error":"Missing repo or number query parameter."}  ✓
number='9007199254740992' -> HTTP 400 {"error":"Missing repo or number query parameter."} ✓
```

### Result
**Safe after fix:** Positive safe integer validation now rejects negative numbers, floats, zero, and oversized integers before any GitHub API call is made.

### Remediation
Change validation from:
```js
if (!Number.isFinite(prNum)) { ... }
```
to:
```js
if (!Number.isInteger(prNum) || prNum <= 0 || prNum > Number.MAX_SAFE_INTEGER) { ... }
```

### Notes
BACK-016 is fixed by positive safe integer validation plus unit coverage in `test/pull-number.test.js`.

---

## TEST-016: Hardcoded Fallback CSRF Secret

**Category:** CSRF
**Severity (predicted):** Low
**Status:** Confirmed Safe
**Tested:** 2026-03-14

### Hypothesis
`src/security.js:35` — `csrfSecret()` falls back to the hardcoded string `"snapreview-dev-csrf-secret"` if neither `CSRF_SECRET` nor `SESSION_SECRET` is set. The app normally requires `SESSION_SECRET` at startup and throws without it. However, if the startup check is bypassed or removed in a future refactor, CSRF tokens would be signed with a known constant — making them forgeable.

### Attack Vector
1. Deploy the app without `SESSION_SECRET` (patching out the startup validation check).
2. Forge a CSRF token signed with `"snapreview-dev-csrf-secret"`.
3. Submit a mutating request with the forged token.
4. Observe whether the request is accepted.

### Evidence
```
# App is running → SESSION_SECRET must be set (startup throws without it)
# The hardcoded fallback is unreachable in any running instance
# Confirmed: app started successfully, OAuth flow functional
```

### Result
**Vulnerable:** No — runtime exposure was already blocked by the OAuth startup guard, and the code now throws if neither `CSRF_SECRET` nor `SESSION_SECRET` is set. The known-string fallback has been removed.

### Remediation
Replace the hardcoded fallback with a throw:
```js
function csrfSecret() {
  const secret = process.env.CSRF_SECRET || process.env.SESSION_SECRET;
  if (!secret) throw new Error('CSRF_SECRET or SESSION_SECRET must be set');
  return secret;
}
```

### Notes
Defense-in-depth fix landed. The real guard remains the `SESSION_SECRET` startup check, but the CSRF layer now also fails closed on its own and has a regression test covering the missing-secret path.

---

*End of initial findings. New test entries appended below as features are added.*

---

## TEST-017: Redis Session Store Exposed Without Auth

**Category:** Session Management
**Severity (predicted):** High
**Status:** Planned
**Tested:** not yet

### Hypothesis
In Phase 2 (k8s deployment), Redis is the production session store. If Redis is reachable without a password or accessible from outside the cluster, an attacker can enumerate or forge session records, effectively hijacking any active user session and obtaining their GitHub token.

### Attack Vector
1. From inside the cluster: `redis-cli -h <redis-service> ping` — does it respond without auth?
2. From outside the cluster: attempt to reach Redis port (6379) via the cluster's external IP or NodePort.
3. If accessible: `redis-cli KEYS "*"` to enumerate sessions; `redis-cli GET <session-key>` to read a session.

### Evidence
N/A

### Result
**Vulnerable:** Unknown

### Remediation
Ensure Redis is deployed with `requirepass` set and a strong password. Confirm Redis service is `ClusterIP` only (not `NodePort` or `LoadBalancer`). Add a Kubernetes NetworkPolicy restricting Redis access to only the SnapReview pod(s).

### Notes
Phase 2 test. Related to BACK-002. The `REDIS_URL` is injected from a k8s Secret — confirm the password is actually set in that secret and not an empty string.

---

## TEST-018: HTTPS Enforced at Ingress

**Category:** Infrastructure
**Severity (predicted):** Medium
**Status:** Planned
**Tested:** not yet

### Hypothesis
The app's security depends on TLS for cookie security (`Secure` flag), token confidentiality in transit, and HSTS. If the ingress does not enforce HTTPS (redirect HTTP → HTTPS) or if HSTS is not set, an attacker on the network can intercept session cookies in plaintext.

### Attack Vector
1. Attempt `http://<app-host>/` — does it redirect to HTTPS or serve content over HTTP?
2. Inspect response headers for `Strict-Transport-Security`.
3. If HTTP is served: capture traffic with a MITM proxy, look for `Set-Cookie` headers with session/CSRF tokens.

### Evidence
N/A

### Result
**Vulnerable:** Unknown

### Remediation
Configure ingress to redirect HTTP → HTTPS (301). Add `Strict-Transport-Security: max-age=31536000; includeSubDomains` to responses. Confirm `SESSION_COOKIE_SECURE=true` in Helm values (already the default).

### Notes
Phase 2+ test. TLS termination is a deployment assumption documented in SECURITY.md — this test validates that assumption is actually met.

---

## TEST-019: GitHub OAuth Client Secret Injection Path

**Category:** Token Exfiltration
**Severity (predicted):** High
**Status:** Planned
**Tested:** not yet

### Hypothesis
The GitHub OAuth client secret (`GITHUB_CLIENT_SECRET`) is required to exchange authorization codes for access tokens. If this secret leaks, an attacker can exchange any valid authorization code obtained via phishing or other means. In Phase 2, this secret is injected via a k8s Secret — we need to confirm the injection path is secure.

### Attack Vector
1. Inspect the running pod: `kubectl exec <pod> -- env | grep SECRET` — is the secret visible in the environment?
2. Check if the secret appears in pod logs, startup logs, or error messages.
3. Verify the k8s Secret is not readable by unauthorized service accounts: `kubectl auth can-i get secret/<secret-name> --as=system:serviceaccount:default:default`.
4. Confirm the secret is not committed to any values file or configmap.

### Evidence
N/A

### Result
**Vulnerable:** Unknown

### Remediation
Confirm: secret is stored in a k8s Secret (not a ConfigMap), injected as env var (not a log-visible value), RBAC restricts secret access to only the SnapReview service account, and the secret is not in any Git-tracked file.

### Notes
Phase 2+ test. The Helm chart correctly uses `secretKeyRef` — this test validates the operational reality matches the template.

---

## TEST-020: `ALLOWED_GITHUB_USERS` Allowlist Bypass

**Category:** Authorization
**Severity (predicted):** High
**Status:** Planned
**Tested:** not yet

### Hypothesis
The `ALLOWED_GITHUB_USERS` allowlist uses case-insensitive comparison (normalized to lowercase in `src/access-control.js`). Even so, there may be edge cases: Unicode normalization differences, whitespace in usernames, null/empty entries, or behavior when the allowlist env var has trailing commas or spaces.

### Attack Vector
1. Configure allowlist as `alice,bob`.
2. Attempt login with: `Alice`, `ALICE`, `alice ` (trailing space), `alice\x00` (null byte), ` alice` (leading space).
3. Check if any variant is accepted despite not being a clean lowercase match.
4. Try an empty string as a username if the OAuth provider can be coerced.

### Evidence
N/A

### Result
**Vulnerable:** Unknown (expected: No — `.trim().toLowerCase()` applied throughout)

### Remediation
Add tests for whitespace-padded and empty-string entries in `test/access-control.test.js`. Confirm `.filter(Boolean)` removes empty entries after splitting.

### Notes
Static analysis shows `trim().toLowerCase()` and `filter(Boolean)` throughout — expected to be safe. Test is a confirmation exercise.

---

## TEST-021: Private URL Discovery / Enumeration

**Category:** Information Disclosure
**Severity (predicted):** Medium
**Status:** Planned
**Tested:** not yet

### Hypothesis
Phase 3 deployment is planned at a "private" work endpoint not shared until tested. Security through obscurity is not a security control. If the URL can be discovered (DNS enumeration, certificate transparency logs, Shodan, referrer headers from GitHub, etc.), the app is exposed to anyone who finds it.

### Attack Vector
1. Search certificate transparency logs (e.g. crt.sh) for the domain.
2. Check if the domain appears in DNS brute-force wordlists.
3. Check GitHub OAuth app settings — the callback URL is registered with GitHub and may be visible.
4. Check browser referrer headers — does the app appear in referrers on GitHub PR pages?

### Evidence
N/A

### Result
**Vulnerable:** Unknown

### Remediation
Treat the private URL as a weak secondary control only. Primary protection must be: VPN/network restriction, `ALLOWED_GITHUB_USERS` allowlist, and preauth group restrictions. The app should be safe even if the URL is discovered.

### Notes
Phase 3 test. Related to the broader "private endpoint" threat model discussed in AGENTS.md.

---

## TEST-022: `ALLOWED_GITHUB_REPOSITORIES` Empty = Allow All Repos (Permissive Default)

**Category:** Authorization
**Severity (predicted):** Medium
**Status:** Planned
**Tested:** not yet

### Hypothesis
`src/access-control.js` line 62-64: when `allowedGithubRepositories.size === 0`, `isRepositoryAllowed` returns `true` for any repo within an allowed org. This is the default (Helm values default to `""`). Operators deploying from defaults may assume "empty = no repos allowed" — the opposite of actual behavior.

### Attack Vector
1. Deploy with `ALLOWED_GITHUB_REPOSITORIES=""` (the default).
2. Access PR data for any repo in the configured org.
3. Observe: all repos in the org are accessible, not just specific ones.
4. This is correct behavior per the design, but a misconfiguration risk if operators don't read the docs.

### Evidence
```js
// src/access-control.js
if (allowedRepositories.size === 0) {
  return isOrgAllowed(repoOrg, allowedOrgs); // allow all repos in org
}
```

### Result
**Vulnerable:** No — this is intended behavior. Risk is misconfiguration/misunderstanding.

### Remediation
Add a clear warning comment in `chart/values.yaml` next to `ALLOWED_GITHUB_REPOSITORIES`: "Empty means ALL repositories in allowed orgs are accessible. Set explicit repo names to restrict further." Add to BACK-023.

### Notes
Same footgun pattern as `PREAUTH_ALLOWED_GROUPS` (TEST-026). Both default to permissive when empty.

---

## TEST-023: Malformed Allowlist Inputs in Access Control

**Category:** Injection
**Severity (predicted):** Low
**Status:** Planned
**Tested:** not yet

### Hypothesis
`src/access-control.js` parses `ALLOWED_GITHUB_USERS`, `ALLOWED_GITHUB_ORGS`, and `ALLOWED_GITHUB_REPOSITORIES` from env var strings. Malformed or adversarial values (null, undefined, path-traversal sequences, very long strings, regex special characters) could cause unexpected behavior in the parsing or matching logic.

### Attack Vector
Test the following as env var values:
- `null`, `undefined` (as literal strings)
- `../evil-org` (path traversal in org name)
- `org/../../etc/passwd` (path traversal in repo name)
- A 10,000-character string
- Values with regex special characters: `.*`, `[a-z]+`, `^admin$`
- `"org/*"` (wildcard — does it match all repos?)

### Evidence
N/A

### Result
**Vulnerable:** Unknown (expected: No — values are used as Set members for exact match, not regex)

### Remediation
Confirm allowlist matching uses `Set.has()` (exact string match) not regex. Add explicit tests for adversarial inputs in `test/access-control.test.js`.

### Notes
Static analysis shows Set-based exact matching throughout — expected to be safe. Test is a confirmation exercise.

---

## TEST-024: Preauth Group Bypass via Header Delimiter Injection

**Category:** Authorization
**Severity (predicted):** Medium
**Status:** Planned
**Tested:** not yet

### Hypothesis
PR #14 adds group-based preauth via `PREAUTH_ALLOWED_GROUPS`. Groups in the header are parsed by splitting on `,`, `\s`, and `;` delimiters. If an attacker can control or inject delimiter characters into the groups header value, they might be able to smuggle an allowed group name into a header that contains only disallowed groups.

### Attack Vector
Suppose allowed groups = `["platform-admins"]`.

1. Send `x-auth-request-groups: developers,platform-admins` — should pass (legitimate).
2. Send `x-auth-request-groups: developers%2Cplatform-admins` — URL-encoded comma. Is it decoded before parsing?
3. Send `x-auth-request-groups: developers platform-admins` — space-delimited. The parser splits on `\s` — should pass. Is this intended?
4. Send `x-auth-request-groups: developers;platform-admins` — semicolon. Parser splits on `;` — should pass. Is this intended?
5. Send `x-auth-request-groups: "developers,platform-admins"` — quoted string. Are quotes stripped?

### Evidence
```js
// src/preauth.js
function parseGroups(value) {
  return String(value || "")
    .split(/[,\s;]+/)   // splits on comma, whitespace, semicolon
    .map(...)
    .filter(Boolean);
}
```

### Result
**Vulnerable:** Unknown

### Remediation
Confirm the ingress/proxy controls what goes into the groups header — the app should trust the proxy to set well-formed values. If URL-encoded values are possible, add decoding before parsing. Document which delimiter formats the proxy actually uses.

### Notes
Related to TEST-025. The real defense is ensuring only the trusted proxy can set this header.

---

## TEST-025: Preauth Header Forgery (Direct App Access Bypassing Proxy)

**Category:** Authentication
**Severity (predicted):** High
**Status:** Mitigated
**Tested:** 2026-03-14 (code + unit test)

### Hypothesis
The entire preauth layer (Layer 2) is only as strong as the network boundary around the app unless the app also verifies proof that the headers came from the trusted proxy. A direct request that only forges `x-auth-request-user` and `x-auth-request-groups` should now fail because trusted-header mode also requires a matching shared-secret header value.

### Attack Vector
1. Identify if the app has any directly-reachable endpoint outside the ingress (NodePort, LoadBalancer, direct pod IP via VPN, etc.).
2. Send a request directly to the app with forged preauth headers but no proxy shared-secret header:
   ```
   GET / HTTP/1.1
   Host: <app-host>
   x-auth-request-user: alice
   x-auth-request-groups: platform-admins
   ```
3. If the preauth gate passes, attempt to reach the GitHub OAuth login flow.
4. GitHub OAuth still requires completing the full OAuth flow as a real GitHub user — so preauth forgery alone doesn't grant full access, but it bypasses Layer 2 entirely.

### Evidence
- `src/preauth.js` now requires `INGRESS_SHARED_SECRET` when `PREAUTH_MODE=trusted-header` and validates it with `timingSafeEqual`
- `src/server.js` denies preauth before identity/group checks when the shared-secret header is missing or wrong
- `test/preauth.test.js` covers startup enforcement and shared-secret validation behavior
- `chart/templates/deployment.yaml` wires `INGRESS_SHARED_SECRET` from the configured Kubernetes Secret when trusted-header mode is enabled

### Result
**Vulnerable:** No — not from header forgery alone once the shared secret is configured. Phase 2/3 still need deployment validation for Service/network policy topology.

### Remediation
Implemented repo-side mitigation: require an `INGRESS_SHARED_SECRET` value in trusted-header mode and verify the matching proxy header before accepting preauth identity/group headers. In Phase 2/3, still ensure the app's Kubernetes Service is `ClusterIP` only, use a NetworkPolicy to allow inbound traffic only from the ingress controller pod, and ensure the VPN/private endpoint still routes through the proxy.

### Notes
This closes the application-layer gap, but not the deployment-layer work. If the shared secret is leaked or broadly reachable inside the cluster, Layer 2 weakens again. Phase 2+ still needs an environment-level retest.

---

## TEST-026: `PREAUTH_ALLOWED_GROUPS` Empty = Allow All Authenticated Identities (Permissive Default)

**Category:** Authorization
**Severity (predicted):** Medium
**Status:** Planned
**Tested:** not yet

### Hypothesis
`src/preauth.js` line 78-80: when `config.allowedGroups.size === 0`, `isPreauthGroupAllowed` returns `true` unconditionally (any authenticated identity passes). The default `PREAUTH_ALLOWED_GROUPS=""`. Operators enabling `PREAUTH_MODE=trusted-header` without setting `PREAUTH_ALLOWED_GROUPS` may assume they have group-level restriction when they do not.

### Attack Vector
1. Deploy with `PREAUTH_MODE=trusted-header` and `PREAUTH_ALLOWED_GROUPS=""` (the default).
2. Send a request with a valid identity header but no groups header.
3. Observe: the group check passes, only the identity check gates access.
4. Any workforce user with a valid identity header can access the app regardless of their group membership.

### Evidence
```js
// src/preauth.js
if (!config.allowedGroups.size) {
  return true; // no group restriction configured — allow all
}
```

### Result
**Vulnerable:** No — this is intended behavior. Risk is misconfiguration/misunderstanding.

### Remediation
Add a clear comment/warning in `chart/values.yaml` next to `PREAUTH_ALLOWED_GROUPS`: "Empty means ALL authenticated workforce identities are allowed through the group gate. Set explicit group names to restrict further." Log a startup warning if `PREAUTH_MODE=trusted-header` but `PREAUTH_ALLOWED_GROUPS` is empty.

### Notes
Same pattern as TEST-022 (`ALLOWED_GITHUB_REPOSITORIES` empty = allow all). Both are permissive defaults that may surprise operators. BACK-026.

---

*Further test entries to be appended as testing proceeds.*
