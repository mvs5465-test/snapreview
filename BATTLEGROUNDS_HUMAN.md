# SnapReview Security Testing — Plain English Summary

> **Note for AI agents:** Keep this file in sync with `BATTLEGROUNDS.md`. Whenever BATTLEGROUNDS.md is updated (new test added, status changed, evidence recorded, fix applied), update this file in the same commit. This file should summarize each test in 1-3 plain sentences — what was tested, what was found, what was done about it. No jargon, no code snippets. Focus on the current state, not the full history.

---

## Table of Contents

- [What This App Does](#what-this-app-does-and-why-security-matters)
- [Overall Status](#overall-status)
- [What We Already Checked](#what-we-already-checked-without-running-the-app)
- [The Issues We Found](#the-issues-we-found)
  - [Critical Priority](#critical-priority)
  - [High Priority](#high-priority)
  - [Medium Priority](#medium-priority)
  - [Low Priority](#low-priority)
- [Local vs. Production Security Differences](#local-vs-production-security-differences)
- [Deployment Phase Summary](#deployment-phase-summary)
- [What Needs to Be Fixed](#what-needs-to-be-fixed)

---

## What This App Does (and Why Security Matters)

SnapReview lets people log in with their GitHub account and manage pull requests — approving them, merging them, leaving comments, and requesting changes. Because it handles real GitHub accounts and can take real actions on real code, keeping it secure is critical. If someone broke in, they could potentially merge bad code, tamper with reviews, or steal GitHub tokens.

---

## Overall Status

**Testing phase:** Phase 1 — Local Node.js (complete)
**Tests completed:** 13 of 26
**Vulnerabilities confirmed:** 6 (TEST-001, TEST-002, TEST-007, TEST-015 partial, TEST-004*, TEST-005*)
**Confirmed Safe:** 7 (TEST-003 mostly, TEST-010, TEST-011, TEST-012, TEST-013, TEST-014 local, TEST-016)
**Phase 2/3 only:** 13 remaining
**Last updated:** 2026-03-14

*TEST-004 and TEST-005 confirmed via static analysis (Dockerfile), not runtime exploit

---

## What We Already Checked (Without Running the App)

We did a full read-through of all the source code including recent new features. The good news: the developer did a lot of things right. Here's what's working well:

- Logging in with GitHub is done securely — the OAuth flow is protected against common attacks
- Session cookies are set up correctly (HttpOnly, SameSite, secure in production)
- There's a working CSRF protection system that blocks cross-site request forgery
- The app never sends your GitHub token to the browser — it stays on the server
- Actions like approving or merging PRs are validated against an allowlist
- HTML output is properly escaped to prevent XSS attacks
- There's rate limiting on login and write actions
- No hardcoded passwords or secrets were found
- No known vulnerable npm packages
- A centralized access control module handles org/repo/user allowlists with deny-by-default
- An optional workforce pre-authentication layer (behind oauth2-proxy/Keycloak) can gate the app before GitHub login even begins
- Group-based restrictions on the preauth layer let you limit access to specific workforce groups

---

## The Issues We Found

Here's every issue we identified, in plain English.

---

### Critical Priority

**TEST-012 — Can User A take actions on User B's pull requests?** ✓ SAFE
Tested. Requesting PR details for `torvalds/linux` while logged in returned `{"error":"This repository is not allowed in SnapReview."} HTTP 403` — blocked at the app layer before any GitHub API call. Own-org repos work fine. The app correctly enforces its org allowlist on every request, not just at login.
*Status: Confirmed Safe — 2026-03-14*

---

### High Priority

**TEST-011 — OAuth login flow manipulation** ✓ SAFE
We tested this fully. Login states are random UUIDs with no pattern. After a state is used once (even if it fails), replaying it gets a 400 "Invalid OAuth callback state." Trying to use a state without the matching session also gets rejected immediately. All three attack scenarios blocked.
*Status: Confirmed Safe — 2026-03-14*

**TEST-013 — Could your GitHub token leak out of the app?** ✓ SAFE
Tested with a real authenticated session. We scanned every field in the `/api/dashboard` response for GitHub token patterns (`gho_`, `ghp_`, 40-char hex strings, etc.) — nothing found. The `viewer` field contains only your login, avatar URL, and profile URL. Your GitHub token stays on the server.
*Status: Confirmed Safe — 2026-03-14*

**TEST-017 — Is Redis (the session store) locked down?**
In the Kubernetes deployment, sessions are stored in Redis. If Redis is accessible without a password or from outside the cluster, an attacker could read or forge sessions. *(Phase 2 test)*
*Status: Not yet tested*

**TEST-019 — How does the GitHub OAuth secret get into the server?**
The app needs a GitHub OAuth client secret to work. We need to confirm it's stored securely, injected correctly, and doesn't appear in logs or environment dumps. *(Phase 2 test)*
*Status: Not yet tested*

**TEST-020 — Bypassing the allowed users list**
The app restricts who can log in to specific GitHub usernames. Can this be bypassed via capitalization tricks, whitespace, or other username variants? Static analysis suggests it's properly handled but we want to confirm.
*Status: Not yet tested*

**TEST-025 — Forging the pre-authentication headers to bypass the workforce gate**
The new pre-auth feature relies on headers set by a trusted proxy (like oauth2-proxy). If someone can send requests directly to the app without going through that proxy, they can forge those headers and bypass the workforce identity check entirely. Whether this is possible depends on how the network is set up. *(Phase 2+ test)*
*Status: Not yet tested*

---

### Medium Priority

**TEST-001 — Anyone can read the app's internal stats** ✗ VULNERABLE
Confirmed. A single unauthenticated request returns the full metrics page — process memory, CPU usage, restart times, event loop stats. An attacker can use this to profile the server. Fix: add authentication or restrict to internal network only.
*Status: Confirmed Vulnerable — 2026-03-14*

**TEST-002 — Error messages are too detailed** ✗ VULNERABLE
Confirmed. Sending a request with a malformed JSON body returns a full Node.js stack trace in the response — including your absolute home directory path (`/Users/matthewschwartz/projects/github/snapreview/`), exact node_modules paths, and line numbers that fingerprint the exact library versions in use. Only reachable with a valid logged-in session, but still leaks meaningful internals. Fix: replace with a generic "bad request" message.
*Status: Confirmed Vulnerable — 2026-03-14*

**TEST-003 — CSRF protection has an off switch** ✓ SAFE (mostly)
Tested. Evil origins get blocked with "Origin not allowed." Forged or missing CSRF tokens get "CSRF validation failed." Both layers work independently. One nuance: if neither `Origin` nor `Referer` header is present in a request, the origin check passes and only the CSRF token check applies — a request with no origin headers slipped through to payload validation. This is expected behavior but worth knowing. The CSRF token itself is strong (HMAC-signed) so this isn't exploitable without also stealing the token.
*Status: Confirmed Safe (with nuance) — 2026-03-14*

**TEST-007 — Health check pages reveal config details** ✗ VULNERABLE
Confirmed. The `/healthz` page returns a lot without any login: `secureCookies: false` (confirms HTTP-only, cookies sniffable on the wire), `sessionStoreType: memory` (confirms no Redis, sessions wipe on restart), `allowedUsersCount: 1` (tells an attacker there's exactly one target account), `allowedRepositoriesConfigured: false` (confirms all org repos are accessible — see TEST-022), and all three preauth header names. If preauth were ever enabled, an attacker already knows which headers to forge.
*Status: Confirmed Vulnerable — 2026-03-14*

**TEST-010 — Session fixation** ✓ SAFE
Confirmed. The unauthenticated session ID and your post-login session ID are completely different strings, proving the session is regenerated on login. An attacker who plants a session ID in your browser gains nothing — it gets thrown away when you log in.
*Status: Confirmed Safe — 2026-03-14*

**TEST-014 — Bypassing rate limits by faking your IP address** ✓ SAFE (locally)
Tested: after hitting the login rate limit, requests with spoofed `X-Forwarded-For` headers using fresh IPs still got rate limited. The rate limiter correctly keys on the real connection IP, not the spoofed header. However, this needs retesting in Phase 2 — with `TRUST_PROXY=true` in the Helm chart, the ingress could make the app trust those headers, opening up the bypass.
*Status: Confirmed Safe (local only) — 2026-03-14 — must retest Phase 2*

**TEST-018 — Is HTTPS enforced end-to-end?**
The app's security features only work properly over HTTPS. We need to confirm the Kubernetes ingress forces HTTPS and that there's no way to access the app over plain HTTP. *(Phase 2 test)*
*Status: Not yet tested*

**TEST-021 — Is the "private" work URL actually private?**
The Phase 3 deployment plans a URL that won't be shared until tested. "Secret URL" isn't real security — we need to check if it can be discovered via certificate transparency logs, DNS, or GitHub OAuth app settings. *(Phase 3 test)*
*Status: Not yet tested*

**TEST-022 — Empty repo allowlist accidentally allows everything**
If you deploy without specifying which repositories are allowed, the app allows access to *all* repositories in the configured org. This is the intended default behavior, but operators might assume "empty = nothing allowed" — the opposite. Not a bug, but a dangerous misconfiguration risk.
*Status: Confirmed behavior — documentation/warning needed*

**TEST-024 — Sneaking through the group check via header formatting**
The preauth group check parses groups from a header using commas, spaces, and semicolons as separators. In theory, unusual formatting or encoding in the header value could cause unexpected parsing. The real protection is ensuring only the trusted proxy can set this header.
*Status: Not yet tested*

**TEST-026 — Empty group allowlist accidentally allows all workforce users**
Same pattern as TEST-022: if you set `PREAUTH_MODE=trusted-header` but leave `PREAUTH_ALLOWED_GROUPS` empty, the group check passes for any authenticated workforce user. Operators who expect group-level restriction won't get it without explicitly setting this.
*Status: Confirmed behavior — documentation/warning needed*

---

### Low Priority

**TEST-004 — The app runs as root inside Docker**
The Docker container runs as the root user. Easy to fix with one line. Makes other vulnerabilities worse if exploited.
*Status: Confirmed issue (found in code), not yet exploited*

**TEST-005 — Docker is using the wrong startup command**
This was fixed by updating the Docker container to start through `src/bootstrap.js`, which is the same tracing-aware entrypoint used by the app’s normal start script. We also confirmed that `bootstrap.js` sends OTLP trace exports when an endpoint is configured.
*Status: Mitigated and runtime-validated — 2026-03-14*

**TEST-006 — Token permission checks can be silently skipped**
If GitHub doesn't return permission scope headers (which can happen with certain token types), the app's scope check passes automatically. GitHub's API still enforces permissions, but it's a false sense of security at the app layer.
*Status: Not yet tested*

**TEST-008 — Memory could fill up with enough requests**
The app caches data in memory with no size limit. A logged-in user hitting many different PRs could slowly fill server memory. Low risk in practice.
*Status: Not yet tested*

**TEST-009 — A future developer could accidentally introduce XSS**
The code that renders PR body text is safe right now, but only because of a non-obvious ordering. A future refactor could accidentally break it.
*Status: Not yet tested — currently safe*

**TEST-015 — What happens with weird pull request numbers?** ✗ PARTIAL VULNERABILITY
Most garbage input (letters, null, path traversal, zero) is correctly rejected with a 400. But negative numbers (`-1`), floats (`1.5`), and very large integers (`99999999999999`) all pass the app's validation and get sent to the GitHub API, which returns a 404 that comes back as a 500 error. No actual injection is possible since GitHub validates server-side, but it's unnecessary API traffic and a 500 that leaks GitHub's error URL. The fix is a two-line validation change.
*Status: Confirmed Vulnerable (partial) — 2026-03-14*

**TEST-016 — CSRF tokens fall back to a known default secret** ✓ SAFE
The app is running, which proves the required `SESSION_SECRET` is set, which means the hardcoded fallback is unreachable. No action needed at runtime. The code-level fix (make it throw instead of fall back) is still worth doing as future-proofing.
*Status: Confirmed Safe — 2026-03-14*

**TEST-023 — Malformed values in the access control allowlists**
What happens if someone puts path-traversal sequences, regex characters, or very long strings in the `ALLOWED_GITHUB_USERS` or related environment variables? Static analysis suggests it uses exact string matching (no regex), so it should be safe, but we want to confirm.
*Status: Not yet tested*

---

## Local vs. Production Security Differences

This matters for how we run tests. The app behaves differently depending on how it's started:

**Local (no Redis, default dev setup):**
- Sessions live only in memory and disappear on restart — any test that requires a persistent session must complete in one run
- Cookies are sent over plain HTTP (no HTTPS) — the `Secure` cookie flag is off, which is different from production
- You can't test Redis-specific attacks (TEST-017) without actually running Redis

**Production-like local (with Redis):**
- Run `docker run --name snapreview-redis -p 6379:6379 redis:7` and set `SESSION_STORE=redis REDIS_URL=redis://127.0.0.1:6379`
- Sessions survive restarts, behave like production
- Recommended baseline for security testing

**What this means for our tests:**
- Phase 1 tests that depend on cookie security (TEST-010, TEST-013) should be run with Redis for accurate results
- TEST-017 (Redis exposure) can only be tested with Redis running
- Preauth tests (TEST-024, TEST-025) should be run with `PREAUTH_MODE=trusted-header` enabled and headers passed manually — leave it disabled for normal dev

---

## Deployment Phase Summary

| Phase | When | Main Security Concerns |
|---|---|---|
| Phase 1 | Local Node.js | Logic bugs, auth flow, CSRF config, allowlist behavior |
| Phase 2 | Local Kubernetes | Redis security, HTTPS, Docker root, preauth header forgery, secret injection |
| Phase 3 | Private work endpoint | Real-world exposure, rate limits, VPN/network restriction, preauth proxy trust |

---

## What Needs to Be Fixed

For the full prioritized backlog of security action items, see the **Security Backlog** section in `SECURITY.md`. Items there are tracked with BACK-XXX IDs and linked back to the relevant tests here.

---

*This document is a plain-English mirror of `BATTLEGROUNDS.md`. When tests are run and findings are updated there, this file is updated in the same commit. The security action item backlog lives in `SECURITY.md` — update that file when items are added, started, or completed.*
