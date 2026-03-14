# SnapReview Security Testing — Plain English Summary

> **Note for AI agents:** Keep this file in sync with `BATTLEGROUNDS.md`. Whenever BATTLEGROUNDS.md is updated (new test added, status changed, evidence recorded, fix applied), update this file in the same commit. This file should summarize each test in 1-3 plain sentences — what was tested, what was found, what was done about it. No jargon, no code snippets. Focus on the current state, not the full history.

---

## What This App Does (and Why Security Matters)

SnapReview lets people log in with their GitHub account and manage pull requests — approving them, merging them, leaving comments, and requesting changes. Because it handles real GitHub accounts and can take real actions on real code, keeping it secure is critical. If someone broke in, they could potentially merge bad code, tamper with reviews, or steal GitHub tokens.

---

## Overall Status

**Testing phase:** Pre-testing (app still in active development)
**Tests completed:** 0 of 21
**Vulnerabilities confirmed:** 2 (static analysis, not yet exploited)
**Last updated:** 2026-03-14

---

## What We Already Checked (Without Running the App)

We did a full read-through of all the source code. The good news: the developer did a lot of things right. Here's what's working well:

- Logging in with GitHub is done securely — the OAuth flow is protected against common attacks
- Session cookies are set up correctly (HttpOnly, SameSite, secure in production)
- There's a working CSRF protection system that blocks cross-site request forgery
- The app never sends your GitHub token to the browser — it stays on the server
- Actions like approving or merging PRs are validated against an allowlist
- HTML output is properly escaped to prevent XSS attacks
- There's rate limiting on login and write actions
- No hardcoded passwords or secrets were found
- No known vulnerable npm packages

---

## The Issues We Found

Here's every issue we identified, in plain English, grouped by how serious it is.

---

### Medium Priority

**TEST-001 — Anyone can read the app's internal stats**
The `/metrics` page (used by monitoring tools) has no login required. Anyone who can reach the server can see things like how many GitHub operations are happening and what version the app is. Not catastrophic, but useful info for an attacker scoping things out.
*Status: Not yet tested*

**TEST-002 — Error messages are too detailed**
When something goes wrong loading the dashboard, the app shows the full technical error including file paths and library versions. Only logged-in users see this, but it's more info than they need and it could help an attacker understand the internals.
*Status: Not yet tested*

**TEST-003 — CSRF protection has an off switch**
If the server is misconfigured (missing a specific environment variable), the origin-checking part of CSRF protection silently turns off and allows requests from anywhere. The app normally requires this variable, so it's not exploitable in a correct setup — but a misconfigured deployment would be wide open.
*Status: Not yet tested*

**TEST-004 — The app runs as root inside Docker**
The Docker container runs the Node.js process as the root user. If an attacker ever got code execution inside the container through some other bug, they'd have root access and could do much more damage. Easy fix.
*Status: Confirmed issue (found in code), not yet exploited*

**TEST-010 — Session fixation**
Before you log in, could an attacker plant a known session ID in your browser so that after you log in, they know your session? The code looks like it handles this correctly (it regenerates the session on login), but we haven't confirmed it by actually trying.
*Status: Not yet tested*

**TEST-011 — OAuth login flow manipulation**
Could an attacker tamper with the GitHub login process to hijack your account or log you in as someone else? The code uses random unpredictable values for this and they appear to be used correctly, but we want to test it for real.
*Status: Not yet tested*

**TEST-014 — Bypassing rate limits by faking your IP address**
The app limits how many login attempts you can make. But if you can fake your IP address in a header, you might be able to reset that counter and keep trying indefinitely. Whether this works depends on how the server is configured.
*Status: Not yet tested*

---

### High Priority

**TEST-011 — OAuth flow forgery** *(also listed above — elevated to High)*
Beyond just replaying the login, an attacker might be able to forge the GitHub callback entirely. We need to test this properly.
*Status: Not yet tested*

**TEST-013 — Could your GitHub token leak out of the app?**
Your GitHub token is stored server-side and never sent to the browser — that's what the code says. We want to confirm this is true in practice by checking every API response and error message for any trace of the token.
*Status: Not yet tested*

**TEST-019 — How does the GitHub OAuth secret get into the server?**
The app needs a GitHub OAuth client secret to work. How that secret is stored and passed to the running app matters a lot — if it's in a config file, an environment variable that gets logged, or somewhere else insecure, it could be stolen.
*Status: Not yet tested*

**TEST-020 — Bypassing the allowed users list**
The app has a feature to restrict who can log in (only specific GitHub usernames). Can this be bypassed? For example, could someone log in with a username that looks similar to an allowed one, or exploit some edge case in how it's checked?
*Status: Not yet tested*

---

### Critical Priority

**TEST-012 — Can User A take actions on User B's pull requests?**
This is the biggest one. The app lets you approve and merge PRs. Can a logged-in user act on pull requests in repos they don't have access to? Even if GitHub would ultimately reject the action, the app should check first — and we need to confirm it does.
*Status: Not yet tested*

---

### Lower Priority

**TEST-005 — Docker is using the wrong startup command**
The Docker container starts the app in a way that skips the observability/tracing setup. This means there are no performance traces in production, making it harder to detect attacks or diagnose problems. Not a direct security hole but weakens your defenses.
*Status: Confirmed issue (found in code)*

**TEST-006 — Token permission checks can be silently skipped**
The app checks whether your GitHub token has the right permissions before allowing write actions. But if GitHub doesn't tell the app what permissions the token has (which can happen with certain token types), the check passes automatically. The GitHub API would still block unauthorized actions, but it's a false sense of security.
*Status: Not yet tested*

**TEST-007 — Health check pages reveal config details**
The `/healthz` and `/readyz` pages (used by Kubernetes to check if the app is running) are publicly accessible without login and show things like what session store is being used and whether secure cookies are enabled. Not dangerous on its own but useful for reconnaissance.
*Status: Not yet tested*

**TEST-008 — Memory could fill up with enough requests**
The app caches data in memory to speed things up, but the cache has no size limit. A logged-in user hitting many different pull requests could slowly fill up the server's memory. Low risk in practice but worth fixing.
*Status: Not yet tested*

**TEST-009 — A future developer could accidentally introduce XSS**
The code that renders PR body text is safe right now, but it's only safe because of a non-obvious ordering of operations. If someone reorganizes that code later without understanding why the order matters, they could accidentally introduce a cross-site scripting vulnerability.
*Status: Not yet tested — currently safe*

**TEST-015 — What happens with weird pull request numbers?**
The app validates PR numbers but we want to confirm it handles garbage input (negative numbers, strings, huge numbers, special characters) without crashing or doing something unexpected.
*Status: Not yet tested*

**TEST-016 — CSRF tokens fall back to a known default secret**
If the app is started without the required security secret configured, the CSRF token system falls back to a hardcoded default value that an attacker would know. Normally the app won't start without the secret, so this is unreachable in a correct setup — but it should be made impossible rather than just unlikely.
*Status: Not yet tested*

**TEST-017 — Is Redis (the session store) locked down?**
In the Kubernetes deployment, sessions are stored in Redis. If Redis is accessible without a password or from outside the cluster, an attacker could read or forge sessions. *(Phase 2 test)*
*Status: Not yet tested*

**TEST-018 — Is HTTPS enforced end-to-end?**
The app's security features (secure cookies, etc.) only work properly over HTTPS. We need to confirm the Kubernetes ingress forces HTTPS and that there's no way to access the app over plain HTTP. *(Phase 2 test)*
*Status: Not yet tested*

**TEST-021 — Is the "private" work URL actually private?**
The plan is to deploy at a URL that won't be shared until it's been tested. But "secret URL" isn't real security. We need to check: is it behind a VPN? Is it on a private network? What happens if someone guesses or discovers the URL? *(Phase 3 test)*
*Status: Not yet tested*

---

## Deployment Phase Summary

| Phase | When | Main Security Concerns |
|---|---|---|
| Phase 1 | Local Node.js | Logic bugs, auth flow, CSRF config |
| Phase 2 | Local Kubernetes | Infrastructure, Redis, HTTPS, Docker root |
| Phase 3 | Private work endpoint | Real-world exposure, rate limits, allowlist |

---

## What Needs to Be Fixed

For the full prioritized backlog of security action items, see the **Security Backlog** section in `SECURITY.md`. Items there are tracked with BACK-XXX IDs and linked back to the relevant tests here.

---

*This document is a plain-English mirror of `BATTLEGROUNDS.md`. When tests are run and findings are updated there, this file is updated in the same commit. The security action item backlog lives in `SECURITY.md` — update that file when items are added, started, or completed.*
