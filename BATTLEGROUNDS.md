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
| TEST-001 | Unauthenticated `/metrics` endpoint | Information Disclosure | Medium | Planned |
| TEST-002 | Stack trace leaked in 500 responses | Information Disclosure | Medium | Planned |
| TEST-003 | Origin check bypass when `APP_BASE_URL` unset | CSRF | Medium | Planned |
| TEST-004 | Dockerfile runs as root | Infrastructure | Medium | Planned |
| TEST-005 | Dockerfile CMD skips `bootstrap.js` | Infrastructure | Low | Planned |
| TEST-006 | Token scope check bypassed on empty `X-OAuth-Scopes` | Authorization | Low | Planned |
| TEST-007 | `/healthz` + `/readyz` leak config without auth | Information Disclosure | Low | Planned |
| TEST-008 | `TtlCache` unbounded — cache exhaustion | Availability | Low | Planned |
| TEST-009 | Markdown label escaping relies on ordering, not explicit escape | XSS | Low | Planned |
| TEST-010 | Session fixation attempt | Session Management | Medium | Planned |
| TEST-011 | OAuth state parameter forgery / replay | Authentication | High | Planned |
| TEST-012 | Cross-user authorization — act on another user's PRs | Authorization | Critical | Planned |
| TEST-013 | Access token exfiltration via API responses | Token Exfiltration | High | Planned |
| TEST-014 | Rate limit bypass via `X-Forwarded-For` spoofing | Rate Limiting | Medium | Planned |
| TEST-015 | Malformed PR number input (type confusion, large ints, strings) | Injection | Low | Planned |
| TEST-016 | Hardcoded fallback CSRF secret reachable without `SESSION_SECRET` | CSRF | Low | Planned |

---

## TEST-001: Unauthenticated `/metrics` Endpoint

**Category:** Information Disclosure
**Severity (predicted):** Medium
**Status:** Planned
**Tested:** not yet

### Hypothesis
The Prometheus `/metrics` endpoint at `src/server.js:1041` has no `requireAuth` middleware. An unauthenticated attacker can retrieve operational metrics including request rates, GitHub API operation counts, audit event counts, cache hit/miss ratios, and application version — useful for reconnaissance.

### Attack Vector
1. Without any session cookie, send `GET /metrics` to the application.
2. Observe whether a full Prometheus metrics payload is returned.
3. Identify any sensitive operational data in the response (user counts, repo names, error rates, version strings).

```
curl -s http://<app-host>/metrics
```

### Evidence
N/A

### Result
**Vulnerable:** Unknown

### Remediation
Add `requireAuth` middleware to the `/metrics` route, or restrict it to an internal network path / separate port. If Prometheus scraping is needed, use a network policy to allow only the scraper IP rather than adding auth overhead.

### Notes
Related to TEST-007 (health endpoints). Both are unauthenticated information disclosure endpoints. For internal k8s deployments the risk is lower if the service is not exposed externally, but should be validated.

---

## TEST-002: Stack Trace Leaked in 500 Responses

**Category:** Information Disclosure
**Severity (predicted):** Medium
**Status:** Planned
**Tested:** not yet

### Hypothesis
`src/server.js:585` sends `error.stack` in the HTML body of dashboard load failures. An authenticated attacker who can trigger a server error (e.g. by crafting a request that causes an upstream failure) will receive full stack traces revealing internal file paths, library versions, and Node.js internals.

### Attack Vector
1. Authenticate as a valid user.
2. Identify inputs to the dashboard load path that could trigger an exception (malformed query params, GitHub API returning unexpected responses, etc.).
3. Trigger the error and observe whether `error.stack` appears in the response body.

### Evidence
N/A

### Result
**Vulnerable:** Unknown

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
**Status:** Planned
**Tested:** not yet

### Hypothesis
`src/security.js:191-225` — the `requireTrustedOrigin` middleware calls `next()` unconditionally if `trustedOrigins()` returns an empty Set. This happens when both `ALLOWED_ORIGINS` and `APP_BASE_URL` are unset or empty. In that configuration, any origin is trusted for mutating POST requests, completely bypassing CSRF origin validation.

### Attack Vector
1. Deploy or configure the app without `APP_BASE_URL` and `ALLOWED_ORIGINS` set.
2. Craft a cross-origin POST request to a mutating endpoint (e.g. `POST /api/pr/:owner/:repo/:number/review`) with a valid session cookie (obtained by luring a victim user to the attacker's site while their session is active).
3. Since origin validation is skipped, only the CSRF token check remains. Test whether the CSRF token check alone is sufficient (it should be, since the token is not in a cookie-accessible location under CSP — but this depends on whether the attacker can read the token value).

### Evidence
N/A

### Result
**Vulnerable:** Unknown — conditional on misconfiguration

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
**Status:** Planned
**Tested:** not yet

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
**Status:** Planned
**Tested:** not yet

### Hypothesis
`Dockerfile` uses `CMD ["node", "src/server.js"]` but `package.json` start script uses `node src/bootstrap.js`. The bootstrap file initializes OpenTelemetry tracing. Skipping it means no distributed traces are emitted from the production container, reducing observability and making it harder to detect attacks in progress.

### Attack Vector
Not a direct attack — this is a defense-in-depth / observability gap. An attacker exploiting another vulnerability would go undetected if trace-based anomaly detection is relied upon.

### Evidence
```dockerfile
CMD ["node", "src/server.js"]   # skips bootstrap.js
```
```json
"scripts": { "start": "node src/bootstrap.js" }
```

### Result
**Vulnerable:** Confirmed (static analysis) — functional bug, not a direct security exploit.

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
N/A

### Result
**Vulnerable:** Unknown — depends on token type used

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
The actual GitHub API call will still enforce permissions — the app-level check is a defense-in-depth layer. Failing closed here avoids a false sense of security.

---

## TEST-007: `/healthz` and `/readyz` Leak Config Without Auth

**Category:** Information Disclosure
**Severity (predicted):** Low
**Status:** Planned
**Tested:** not yet

### Hypothesis
`/healthz` and `/readyz` are unauthenticated (required for k8s probes) but return fields including `sessionStoreType`, `sessionStoreReady`, `secureCookies`, `authMode`, and session timeout values. This gives an unauthenticated attacker a reconnaissance map of the deployment configuration.

### Attack Vector
```
curl -s http://<app-host>/healthz | jq .
curl -s http://<app-host>/readyz | jq .
```

Observe: session store type, whether secure cookies are disabled (possible if HTTP deployment), auth mode, session TTL values.

### Evidence
N/A

### Result
**Vulnerable:** Unknown

### Remediation
Strip sensitive config fields from the public health responses. Return only what k8s needs: `{ status: "ok" }` or `{ status: "ready" }`. Move detailed config info behind the authenticated `/metrics` endpoint (after fixing TEST-001).

### Notes
Related to TEST-001. Both are recon endpoints.

---

## TEST-008: `TtlCache` Unbounded — Cache Exhaustion

**Category:** Availability
**Severity (predicted):** Low
**Status:** Planned
**Tested:** not yet

### Hypothesis
`src/cache.js` — `TtlCache` uses TTL-based expiry but has no maximum entry count. An authenticated attacker with many valid sessions querying many distinct repo/PR combinations could grow the cache unboundedly until TTL expiry, consuming Node.js heap memory.

### Attack Vector
1. Authenticate with a valid session.
2. Script a large number of requests for distinct `owner/repo/pr-number` combinations.
3. Each unique combination creates a new cache entry.
4. With a 2-minute TTL window, a script hitting ~1000 unique combos/minute would accumulate ~2000 cache entries. Measure heap growth.

### Evidence
N/A

### Result
**Vulnerable:** Unknown

### Remediation
Add a max-size eviction policy (LRU or simple count cap):
```js
constructor({ ttlMs, maxSize = 1000 }) {
  this.maxSize = maxSize;
  // evict oldest on insert when over limit
}
```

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
**Status:** Planned
**Tested:** not yet

### Hypothesis
An attacker could attempt to inject a known session ID into the victim's browser before login (via a shared link, subdomain cookie injection, etc.). If the app does not regenerate the session on login, the attacker's pre-known session ID would become authenticated after the victim logs in.

### Attack Vector
1. Obtain or predict a session ID (e.g. create an unauthenticated session to get a session cookie value).
2. Inject that session ID cookie into the victim's browser (e.g. via a MITM attack on HTTP, a subdomain, or a crafted link with cookie-setting capability).
3. Victim logs in via OAuth.
4. Check whether the session ID changed after login.

Note: Static analysis shows `req.session.regenerate()` is called on login — this should prevent fixation. Test confirms this.

### Evidence
N/A

### Result
**Vulnerable:** Unknown (expected: No — `regenerate()` is present)

### Remediation
Confirmed protection: `req.session.regenerate()` on login callback. Verify this is called *before* any session data is written post-auth.

### Notes
Static analysis strongly suggests this is protected. Test is a confirmation exercise.

---

## TEST-011: OAuth State Parameter Forgery / Replay

**Category:** Authentication
**Severity (predicted):** High
**Status:** Planned
**Tested:** not yet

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
N/A

### Result
**Vulnerable:** Unknown

### Remediation
Ensure: state uses `randomUUID()` (confirmed in static analysis), state is stored in session and deleted after first use, callback rejects mismatched or missing state.

### Notes
Static analysis shows `randomUUID()` is used. Focus testing on replay (Scenario B) and deletion-after-use behavior.

---

## TEST-012: Cross-User Authorization — Act on Another User's PRs

**Category:** Authorization
**Severity (predicted):** Critical
**Status:** Planned
**Tested:** not yet

### Hypothesis
This is the highest-impact test. The application allows authenticated users to approve, merge, comment on, and request changes to pull requests. The question is: does the server verify that the authenticated user has permission to act on a given `owner/repo/pr-number`, or does it simply forward the request to GitHub using the authenticated user's token?

If the latter, then a user with any valid session can attempt to act on *any* repo's PRs — the GitHub API will enforce permissions, but the app may not do its own pre-validation, potentially leaking information or enabling confused deputy attacks.

### Attack Vector
1. User A authenticates and obtains a session.
2. User A crafts a POST request to `POST /api/pr/<owner-b>/<repo-b>/<pr-number>/review` where `owner-b/repo-b` is a repo User A does not have write access to.
3. Observe: does the app reject this at the app layer, or does it forward to GitHub and let GitHub reject it?
4. If GitHub rejects it, does the error response leak repo/PR details?
5. Separately: can User A see PR data for private repos they don't have access to?

### Evidence
N/A

### Result
**Vulnerable:** Unknown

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
**Status:** Planned
**Tested:** not yet

### Hypothesis
GitHub OAuth access tokens are stored in `req.session.githubAuth.accessToken`. Static analysis confirms the token is not sent in API responses — but this should be tested dynamically. If any endpoint leaks session data, error details, or debug information that includes the token, an attacker could exfiltrate it.

### Attack Vector
1. Authenticate and capture all API response bodies.
2. Check: `/api/dashboard`, `/api/pr/:owner/:repo/:number`, error responses, redirect responses.
3. Attempt to trigger 500 errors and inspect response bodies for token strings.
4. Check server logs for redaction correctness (pino `redact` config).

### Evidence
N/A

### Result
**Vulnerable:** Unknown (expected: No — static analysis shows token is not sent to client)

### Remediation
If found: ensure token is only read server-side and never serialized into response bodies or client-accessible session stores.

### Notes
The pino log redaction config (`session.githubAuth.accessToken`) should also be tested — confirm that tokens do not appear in log output.

---

## TEST-014: Rate Limit Bypass via `X-Forwarded-For` Spoofing

**Category:** Rate Limiting
**Severity (predicted):** Medium
**Status:** Planned
**Tested:** not yet

### Hypothesis
Rate limiting typically keys on IP address. If the application trusts `X-Forwarded-For` or `X-Real-IP` headers without validating that they come from a trusted proxy, an attacker can spoof their IP on every request and bypass rate limits entirely.

### Attack Vector
1. Hit a rate-limited endpoint (e.g. login) until the limit is reached.
2. Add `X-Forwarded-For: 1.2.3.4` to the next request.
3. Observe whether the rate limit counter resets or treats this as a new IP.
4. Rotate the spoofed IP on each request to bypass the limit indefinitely.

### Evidence
N/A

### Result
**Vulnerable:** Unknown

### Remediation
Configure the rate limiter to only trust `X-Forwarded-For` when the request comes from a known/trusted proxy IP. In Express:
```js
app.set('trust proxy', 'loopback'); // or specific proxy IP
```
Ensure the rate limiter uses `req.ip` (which respects the trust proxy setting) rather than raw header values.

### Notes
The actual trust proxy setting in `src/server.js` should be checked — it may already be set correctly.

---

## TEST-015: Malformed PR Number Input

**Category:** Injection
**Severity (predicted):** Low
**Status:** Planned
**Tested:** not yet

### Hypothesis
PR numbers are extracted from URL params and used in GitHub API calls. Static analysis shows `Number()` coercion and `Number.isFinite()` validation. Testing should confirm this handles edge cases: strings, floats, negative numbers, very large integers, null bytes, and path traversal sequences.

### Attack Vector
Try the following as PR number values in API requests:
- `../../../etc/passwd`
- `0`, `-1`, `99999999999999`
- `1.5`, `1e10`
- `null`, `undefined`
- `%00` (null byte)
- SQL injection: `1; DROP TABLE--`

### Evidence
N/A

### Result
**Vulnerable:** Unknown (expected: No — `Number.isFinite()` validation present)

### Remediation
Confirm existing validation rejects all non-positive-integer inputs. Add explicit integer check:
```js
if (!Number.isInteger(prNum) || prNum <= 0) { ... }
```

### Notes
Low risk given existing validation but worth confirming dynamically.

---

## TEST-016: Hardcoded Fallback CSRF Secret

**Category:** CSRF
**Severity (predicted):** Low
**Status:** Planned
**Tested:** not yet

### Hypothesis
`src/security.js:35` — `csrfSecret()` falls back to the hardcoded string `"snapreview-dev-csrf-secret"` if neither `CSRF_SECRET` nor `SESSION_SECRET` is set. The app normally requires `SESSION_SECRET` at startup and throws without it. However, if the startup check is bypassed or removed in a future refactor, CSRF tokens would be signed with a known constant — making them forgeable.

### Attack Vector
1. Deploy the app without `SESSION_SECRET` (patching out the startup validation check).
2. Forge a CSRF token signed with `"snapreview-dev-csrf-secret"`.
3. Submit a mutating request with the forged token.
4. Observe whether the request is accepted.

### Evidence
```js
// src/security.js
function csrfSecret() {
  return process.env.CSRF_SECRET || process.env.SESSION_SECRET || 'snapreview-dev-csrf-secret';
}
```

### Result
**Vulnerable:** No — not reachable in correctly deployed app. Latent risk.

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
Defense-in-depth fix. The real guard is the `SESSION_SECRET` startup check, but this makes the CSRF layer independently safe.

---

*End of initial findings. New test entries to be appended below as testing proceeds.*
