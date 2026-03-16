import "./env.js";
import express from "express";
import { randomUUID } from "node:crypto";
import { context, SpanStatusCode, trace } from "@opentelemetry/api";
import { appVersion, serviceName } from "./app-meta.js";
import {
  closePullRequest,
  getAuthenticatedViewer,
  getAccessibleOrgs,
  getDashboardData,
  getGithubProviderConfig,
  getPullRequestActivity,
  getPullRequestMetadataBatch,
  getPullRequestDetails,
  getPullRequestFiles,
  getPullRequestSummary,
  getPullRequestWriteContext,
  mergePullRequest,
  normalizeReviewDraftComments,
  updatePullRequestBranch,
  submitInlinePullRequestComment,
  submitPullRequestReview
} from "./github.js";
import {
  filterAllowedOrgs,
  filterDashboardData,
  hasConfiguredAllowedUsers,
  isRepositoryAllowed,
  isViewerAllowed,
  parseAllowedGithubOrgs,
  parseAllowedGithubRepositories,
  parseAllowedGithubUsers
} from "./access-control.js";
import { buildAuthorizationDiagnostics } from "./authz-diagnostics.js";
import { auditLog, logger, requestLogger } from "./logger.js";
import { applyClientSessionState } from "./client-state.js";
import { isMetricsRequestAuthorized } from "./metrics-auth.js";
import { metricsContentType, metricsMiddleware, recordClientPerformanceMilestone, renderMetrics } from "./metrics.js";
import {
  getPreauthConfig,
  hasPreauthIdentity,
  hasTrustedProxyProof,
  isPreauthBypassPath,
  isPreauthGroupAllowed,
  readPreauthIdentity
} from "./preauth.js";
import { mutationAuthorizationError } from "./pull-request-auth.js";
import { coercePullNumber, isValidPullNumber } from "./pull-number.js";
import { buildLoginUrl, resolveReturnToFromRequest, sanitizeReturnToPath } from "./return-to.js";
import { attachCsrfToken, helmetMiddleware, loginRateLimiter, requireCsrf, requireTrustedOrigin, telemetryRateLimiter, writeRateLimiter } from "./security.js";
import { configureSession, regenerateSession, saveSession } from "./session.js";
import { testMode } from "./test-mode.js";

const app = express();
const port = Number(process.env.PORT || 8080);
const serverTracer = trace.getTracer("snapreview-server");
const org = process.env.GITHUB_ORG;
const allowedGithubUsers = parseAllowedGithubUsers();
const configuredOrgs = (process.env.GITHUB_ORGS || org)
  .split(",")
  .map((value) => value.trim())
  .filter(Boolean);
const allowedGithubOrgs = parseAllowedGithubOrgs(process.env.ALLOWED_GITHUB_ORGS, configuredOrgs);
const allowedGithubRepositories = parseAllowedGithubRepositories();
const preauth = getPreauthConfig();

if (!org) {
  throw new Error("Missing GITHUB_ORG environment variable.");
}

app.disable("x-powered-by");
app.use(requestLogger);
app.use(metricsMiddleware);
app.use(helmetMiddleware);
app.use(express.json({
  limit: process.env.REQUEST_BODY_LIMIT || "256kb"
}));
const provider = getGithubProviderConfig();
const authEnv = {
  clientId: process.env.GITHUB_CLIENT_ID,
  clientSecret: process.env.GITHUB_CLIENT_SECRET,
  sessionSecret: process.env.SESSION_SECRET,
  appBaseUrl: process.env.APP_BASE_URL,
  scopes: process.env.GITHUB_OAUTH_SCOPES || "repo read:org"
};

const authEnabled = Boolean(
  authEnv.clientId &&
  authEnv.clientSecret &&
  authEnv.sessionSecret &&
  authEnv.appBaseUrl
);

if (!authEnabled) {
  throw new Error("OAuth is required. Set GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET, SESSION_SECRET, and APP_BASE_URL.");
}

if (!allowedGithubRepositories.size) {
  logger.warn({
    allowedGithubOrgsCount: allowedGithubOrgs.size
  }, "ALLOWED_GITHUB_REPOSITORIES is empty; all repositories in allowed orgs are permitted");
}

if (preauth.isTrustedHeaderMode && !preauth.allowedGroups.size) {
  logger.warn("PREAUTH_ALLOWED_GROUPS is empty in trusted-header mode; all authenticated workforce identities are permitted");
}

const sessionState = await configureSession(app, { authEnabled, authEnv });
app.use(requirePreauth);
app.use(express.static("public"));

async function withServerSpan(name, attributes, fn) {
  const span = serverTracer.startSpan(name, { attributes });

  try {
    const result = await context.with(trace.setSpan(context.active(), span), () => fn(span));
    span.setStatus({ code: SpanStatusCode.OK });
    return result;
  } catch (error) {
    span.recordException(error);
    span.setStatus({
      code: SpanStatusCode.ERROR,
      message: error.message
    });
    throw error;
  } finally {
    span.end();
  }
}

function esc(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function safeExternalUrl(value, fallback = "#") {
  if (!value) {
    return fallback;
  }

  try {
    const parsed = new URL(String(value));
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
  } catch {
    return fallback;
  }

  return fallback;
}

function renderGenericErrorPage(message = "An unexpected error occurred. Please try again.") {
  return `<!DOCTYPE html><html><body><p>${esc(message)}</p></body></html>`;
}

function formatRelativeDays(days) {
  if (days === 0) return "today";
  if (days === 1) return "1 day ago";
  return `${days} days ago`;
}

function formatLastActivity(isoString, days) {
  const formattedDate = new Date(isoString).toLocaleDateString();
  return `${formatRelativeDays(days)} · ${formattedDate}`;
}

function badgeClass(status) {
  switch (status) {
    case "approved":
    case "passing":
      return "badge passing";
    case "changes requested":
    case "failing":
      return "badge failing";
    case "needs review":
    case "draft":
    case "pending":
      return "badge pending";
    case "missing":
      return "badge missing";
    case "none":
    case "archived":
      return "badge muted";
    default:
      return "badge neutral";
  }
}

function humanizeStatus(status) {
  return status
    .split(" ")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function serializeJsonForHtml(value) {
  return JSON.stringify(value).replaceAll("</script>", "<\\/script>");
}

function lightningLogo() {
  return `<span class="brand-logo" aria-hidden="true">
    <svg viewBox="0 0 24 24" focusable="false">
      <path d="M13.5 1.5 5.75 13h5.2L9.8 22.5l8.45-12h-5.1L13.5 1.5Z"></path>
    </svg>
  </span>`;
}

function brandMark(label = "SnapReview") {
  return `<span class="brand-mark-text">${esc(label)}</span>${lightningLogo()}`;
}

function initialsAvatar(label) {
  const initials = String(label || "?")
    .trim()
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("") || "?";

  return `<span class="user-avatar user-avatar-fallback" aria-hidden="true">${esc(initials)}</span>`;
}

function oauthAuthorizeUrl() {
  if (!provider.webBaseUrl) {
    throw new Error("Missing provider web base URL for OAuth.");
  }

  return `${provider.webBaseUrl.replace(/\/$/, "")}/login/oauth/authorize`;
}

function oauthAccessTokenUrl() {
  if (!provider.webBaseUrl) {
    throw new Error("Missing provider web base URL for OAuth.");
  }

  return `${provider.webBaseUrl.replace(/\/$/, "")}/login/oauth/access_token`;
}

function callbackUrl() {
  return `${authEnv.appBaseUrl.replace(/\/$/, "")}/auth/callback`;
}

function getAccessToken(req) {
  if (req.session?.githubAuth?.testMode) {
    return req.session.githubAuth.accessToken || null;
  }
  return req.session?.githubAuth?.accessToken || null;
}

function isTestViewerSession(req) {
  return Boolean(req.session?.githubAuth?.testMode);
}

async function establishTestSession(req) {
  const accessToken = testMode.isLive
    ? testMode.githubToken
    : "fixture-token";

  if (!accessToken) {
    throw new Error("SNAPREVIEW_TEST_GITHUB_TOKEN is required for live test mode.");
  }

  await regenerateSession(req);
  req.session.githubAuth = {
    accessToken,
    viewer: testMode.viewer,
    testMode: true
  };
  req.session.returnTo = "/";
  await saveSession(req);
}

function requireWritableSession(req, res) {
  if (!testMode.enabled || !testMode.blockWrites) {
    return true;
  }

  res.status(403).json({
    error: "Write actions are disabled in local test mode."
  });
  return false;
}

function basicHealth() {
  return {
    ok: true,
    service: serviceName,
    version: appVersion,
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString()
  };
}

function hasServerGithubAccess() {
  return Boolean(authEnabled);
}

function readinessHealth() {
  return {
    ok: Boolean(org && hasServerGithubAccess() && sessionState.isReady() && hasConfiguredAllowedUsers(allowedGithubUsers)),
    service: serviceName,
    version: appVersion,
    checks: {
      githubOrgConfigured: Boolean(org),
      githubAccessConfigured: hasServerGithubAccess(),
      allowedUsersConfigured: hasConfiguredAllowedUsers(allowedGithubUsers),
      allowedUsersCount: allowedGithubUsers.size,
      allowedOrgsCount: allowedGithubOrgs.size,
      allowedRepositoriesConfigured: allowedGithubRepositories.size > 0,
      allowedRepositoriesCount: allowedGithubRepositories.size,
      preauthMode: preauth.mode,
      preauthIdentityHeader: preauth.identityHeader,
      preauthEmailHeader: preauth.emailHeader,
      preauthGroupsHeader: preauth.groupsHeader,
      preauthAllowedGroupsConfigured: preauth.allowedGroups.size > 0,
      preauthAllowedGroupsCount: preauth.allowedGroups.size,
      authMode: sessionState.authMode,
      sessionStoreType: sessionState.storeType,
      sessionStoreReady: sessionState.isReady(),
      secureCookies: sessionState.secureCookies,
      sessionIdleTimeoutSeconds: sessionState.idleTimeoutSeconds,
      sessionAbsoluteTimeoutSeconds: sessionState.ttlSeconds
    },
    timestamp: new Date().toISOString()
  };
}

function auditAuthorizationFailure(req, event, details, context) {
  auditLog(req, event, {
    ...details,
    authorizationContext: buildAuthorizationDiagnostics(context)
  }, "failure");
}

function denyAccess(req, res, { apiMessage = "Access denied.", pageMessage = "Access denied." } = {}) {
  if (req.session) {
    req.session.destroy(() => {
      if (req.path.startsWith("/api/")) {
        res.status(403).json({ error: apiMessage });
        return;
      }

      res.status(403).send(pageMessage);
    });
    return;
  }

  if (req.path.startsWith("/api/")) {
    res.status(403).json({ error: apiMessage });
    return;
  }

  res.status(403).send(pageMessage);
}

function denyPreauth(req, res) {
  const respond = () => {
    if (req.path.startsWith("/api/")) {
      res.status(401).json({ error: "Upstream pre-authentication is required." });
      return;
    }

    res.status(401).send("Upstream pre-authentication is required.");
  };

  if (req.session) {
    req.session.destroy(() => respond());
    return;
  }

  respond();
}

function filterAvailableOrgsToAllowed(availableOrgs) {
  return filterAllowedOrgs(availableOrgs, allowedGithubOrgs);
}

function requirePreauth(req, res, next) {
  if (!preauth.enabled || isPreauthBypassPath(req.path)) {
    next();
    return;
  }

  if (!hasTrustedProxyProof(req.headers, preauth)) {
    auditLog(req, "access_denied", {
      reason: "invalid_preauth_proxy_secret",
      preauthMode: preauth.mode
    }, "failure");
    denyPreauth(req, res);
    return;
  }

  if (!hasPreauthIdentity(req.headers, preauth)) {
    auditLog(req, "access_denied", {
      reason: "missing_preauth_identity",
      preauthMode: preauth.mode
    }, "failure");
    denyPreauth(req, res);
    return;
  }

  if (!isPreauthGroupAllowed(req.headers, preauth)) {
    auditLog(req, "access_denied", {
      reason: "preauth_group_not_allowed",
      preauthMode: preauth.mode
    }, "failure");
    denyPreauth(req, res);
    return;
  }

  req.preauth = readPreauthIdentity(req.headers, preauth);
  next();
}

const CLIENT_PERFORMANCE_MILESTONES = new Set([
  "dom_interactive",
  "dom_content_loaded",
  "window_load",
  "queue_ready",
  "queue_render_duration",
  "first_workspace_shell",
  "first_pull_request_details_request_started",
  "first_pull_request_details_fetch",
  "first_pull_request_details_loaded",
  "first_workspace_render_start",
  "first_workspace_render_duration",
  "first_workspace_painted",
  "first_workspace_ready"
]);

const CLIENT_PERFORMANCE_METADATA_KEYS = new Set([
  "fileCount",
  "conversationCount",
  "patchLineCount"
]);

function requireAllowedRepository(req, res, repoFullName) {
  if (isRepositoryAllowed(repoFullName, allowedGithubOrgs, allowedGithubRepositories)) {
    return true;
  }

  auditLog(req, "access_denied", {
    viewer: req.session?.githubAuth?.viewer?.login || null,
    repoFullName,
    reason: "repository_not_allowlisted"
  }, "failure");
  denyAccess(req, res, {
    apiMessage: "This repository is not allowed in SnapReview.",
    pageMessage: "This repository is not allowed in SnapReview."
  });
  return false;
}

function requireAuth(req, res, next) {
  if (req.session?.githubAuth?.accessToken) {
    if (!isTestViewerSession(req) && !isViewerAllowed(req.session.githubAuth?.viewer?.login, allowedGithubUsers)) {
      auditLog(req, "access_denied", {
        viewer: req.session.githubAuth?.viewer?.login || null,
        reason: "viewer_not_allowlisted"
      }, "failure");
      denyAccess(req, res, {
        apiMessage: "Your GitHub account is not allowed to use SnapReview.",
        pageMessage: "Your GitHub account is not allowed to use SnapReview."
      });
      return;
    }

    next();
    return;
  }

  const returnTo = resolveReturnToFromRequest(req, { appBaseUrl: authEnv.appBaseUrl });
  req.session.returnTo = returnTo;

  if (req.path.startsWith("/api/")) {
    res.status(401).json({
      error: "Authentication required.",
      loginUrl: buildLoginUrl(returnTo)
    });
    return;
  }

  res.redirect(buildLoginUrl(returnTo));
}

function renderLoginPage() {
  return `<!DOCTYPE html>
  <html lang="en" data-theme="corporate">
    <head>
      <meta charset="UTF-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      <title>SnapReview Login</title>
      <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
      <script src="/theme.js"></script>
      <link rel="stylesheet" href="/styles.css" />
    </head>
    <body>
      <main class="page-shell auth-page-shell">
        <div class="global-actions auth-top-actions">
          <button class="theme-toggle theme-toggle-icon" type="button" data-theme-toggle aria-label="Switch to dark mode" title="Switch to dark mode">
            <span class="theme-toggle-glyph" data-theme-toggle-icon aria-hidden="true">☾</span>
          </button>
        </div>
        <section class="auth-hero-shell">
          <div class="auth-hero-copy">
            <p class="eyebrow">Authentication Required</p>
            <h1 class="hero-brand">${lightningLogo()}<span>Sign in to SnapReview</span></h1>
            <p class="auth-hero-lead">Move through pull requests in a focused review flow with queue context, inline discussion, and merge actions that stay close to the diff.</p>
            <div class="auth-pill-row">
              <span class="auth-pill">Queue-first review</span>
              <span class="auth-pill">Inline feedback</span>
              <span class="auth-pill">Merge with context</span>
            </div>
            <div class="auth-feature-grid">
              <article class="auth-feature-card">
                <h2>Scan fast</h2>
                <p class="subtle">Start from the queue, pick the next PR, and keep momentum without bouncing between tabs.</p>
              </article>
              <article class="auth-feature-card">
                <h2>Review in flow</h2>
                <p class="subtle">Files, activity, comments, and review state all stay in one focused workspace.</p>
              </article>
              <article class="auth-feature-card">
                <h2>Act safely</h2>
                <p class="subtle">Branch updates, merge modes, and close actions honor live GitHub permissions and repo settings.</p>
              </article>
            </div>
          </div>
          <section class="table-card auth-card auth-card-primary">
            <div class="section-header auth-card-header">
              <div>
                <p class="eyebrow auth-card-eyebrow">Access</p>
                <h2>Continue with GitHub</h2>
                <p class="subtle">${esc(provider.webBaseUrl || provider.apiBaseUrl)}</p>
              </div>
              ${preauth.enabled ? '<span class="auth-state-badge">Pre-auth active</span>' : '<span class="auth-state-badge auth-state-badge-neutral">Direct OAuth</span>'}
            </div>
            <div class="auth-card-body">
              <a class="toolbar-chip auth-button" href="/auth/login">Sign in with ${esc(provider.mode.toUpperCase())}</a>
              <div class="auth-support-copy">
                <p class="subtle">Use your ${esc(provider.mode.toUpperCase())} account to view and act on pull requests.</p>
                ${preauth.enabled ? `<p class="subtle">Upstream workforce authentication is active before GitHub sign-in.</p>` : `<p class="subtle">You will be returned to your review queue after authentication.</p>`}
              </div>
            </div>
          </section>
        </section>
      </main>
    </body>
  </html>`;
}

function octicon(symbol) {
  const icons = {
    comment: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.75 2A1.75 1.75 0 0 0 0 3.75v6.5C0 11.216.784 12 1.75 12H4.5v3.25a.75.75 0 0 0 1.238.57L9.8 12h4.45A1.75 1.75 0 0 0 16 10.25v-6.5A1.75 1.75 0 0 0 14.25 2H1.75Z"></path></svg>`,
    clock: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM3 8a5 5 0 1 1 5 5 5 5 0 0 1-5-5Zm5.75-2.5a.75.75 0 0 0-1.5 0v2.69l-1.72 1.72a.75.75 0 1 0 1.06 1.06l1.94-1.94a.75.75 0 0 0 .22-.53V5.5Z"></path></svg>`,
    open: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13Zm0 1.5a5 5 0 1 1 0 10A5 5 0 0 1 8 3Z"></path><path d="M8 4.75a.75.75 0 0 1 .75.75v2.75h2.75a.75.75 0 0 1 0 1.5H8a.75.75 0 0 1-.75-.75V5.5A.75.75 0 0 1 8 4.75Z"></path></svg>`,
    approved: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13.78 4.22a.75.75 0 0 1 0 1.06l-6.25 6.25a.75.75 0 0 1-1.06 0L2.22 7.28a.75.75 0 1 1 1.06-1.06L7 9.94l5.72-5.72a.75.75 0 0 1 1.06 0Z"></path></svg>`,
    changes: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.72 3.72a.75.75 0 0 1 1.06 0L8 6.94l3.22-3.22a.75.75 0 1 1 1.06 1.06L9.06 8l3.22 3.22a.75.75 0 1 1-1.06 1.06L8 9.06l-3.22 3.22a.75.75 0 1 1-1.06-1.06L6.94 8 3.72 4.78a.75.75 0 0 1 0-1.06Z"></path></svg>`,
    draft: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 1.75A1.75 1.75 0 0 1 4.25 0h7.5A1.75 1.75 0 0 1 13.5 1.75v12.5A1.75 1.75 0 0 1 11.75 16h-7.5A1.75 1.75 0 0 1 2.5 14.25V1.75Zm1.75-.25a.25.25 0 0 0-.25.25v12.5c0 .138.112.25.25.25h7.5a.25.25 0 0 0 .25-.25V1.75a.25.25 0 0 0-.25-.25h-7.5Z"></path><path d="M5.75 4.75a.75.75 0 0 1 .75-.75h3a.75.75 0 0 1 0 1.5h-3a.75.75 0 0 1-.75-.75Zm0 3.5A.75.75 0 0 1 6.5 7.5h3a.75.75 0 0 1 0 1.5h-3a.75.75 0 0 1-.75-.75Zm.75 2.75a.75.75 0 0 0 0 1.5h1.5a.75.75 0 0 0 0-1.5H6.5Z"></path></svg>`,
    attention: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8.75 3.5a.75.75 0 0 0-1.5 0v4.75a.75.75 0 0 0 1.5 0V3.5Z"></path><path d="M8 10.75a1.125 1.125 0 1 0 0 2.25 1.125 1.125 0 0 0 0-2.25Z"></path></svg>`,
    review: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.75 2A1.75 1.75 0 0 0 0 3.75v6.5C0 11.216.784 12 1.75 12H4.5v3.25a.75.75 0 0 0 1.238.57L9.8 12h4.45A1.75 1.75 0 0 0 16 10.25v-6.5A1.75 1.75 0 0 0 14.25 2H1.75Zm0 1.5h12.5a.25.25 0 0 1 .25.25v6.5a.25.25 0 0 1-.25.25H9.5a.75.75 0 0 0-.52.21L6 13.44V11.25a.75.75 0 0 0-.75-.75h-3.5a.25.25 0 0 1-.25-.25v-6.5a.25.25 0 0 1 .25-.25Z"></path></svg>`,
    checks: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 0a5.5 5.5 0 0 0-5.236 7.178c.11.354.034.74-.166 1.05L1.13 10.64a1.75 1.75 0 0 0 1.48 2.69h1.741a.75.75 0 0 1 .62.328l1.246 1.869A1.75 1.75 0 0 0 9.136 15h1.364A5.5 5.5 0 0 0 8 0Zm3.28 6.28-3.25 3.25a.75.75 0 0 1-1.06 0L5.22 7.78a.75.75 0 0 1 1.06-1.06L7.5 7.94l2.72-2.72a.75.75 0 0 1 1.06 1.06Z"></path></svg>`,
    dot: `<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="4.5"></circle></svg>`
  };
  return `<span class="octicon" aria-hidden="true">${icons[symbol] || ""}</span>`;
}

function badgeIcon(status) {
  switch (status) {
    case "approved":
    case "passing":
      return octicon("approved");
    case "changes requested":
    case "failing":
      return octicon("changes");
    case "needs review":
      return octicon("attention");
    case "pending":
    case "missing":
      return octicon("dot");
    case "draft":
      return octicon("draft");
    default:
      return octicon("open");
  }
}

function filterOptionMarkup({ name, value, checked = true, label, icon, tone = "neutral", type = "checkbox" }) {
  return `<label class="filter-option">
    <input class="filter-option-input" type="${esc(type)}" name="${esc(name)}" value="${esc(value)}"${checked ? " checked" : ""} />
    <span class="filter-option-control" aria-hidden="true"></span>
    <span class="filter-option-label tone-${esc(tone)}">${octicon(icon)}<span>${esc(label)}</span></span>
  </label>`;
}

function shell({ title, content, data }) {
  return `<!DOCTYPE html>
  <html lang="en" data-theme="corporate">
    <head>
      <meta charset="UTF-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      <title>${esc(title)}</title>
      <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
      <script src="/theme.js"></script>
      <link rel="stylesheet" href="/styles.css" />
    </head>
    <body data-page="pull-requests">
      <header class="global-header">
        <div class="global-header-inner">
          <div class="brand-group">
            <a class="brand-mark" href="/">${brandMark()}</a>
          </div>
          <div class="header-refresh">
            <div class="header-refresh-shell">
              <button class="theme-toggle header-refresh-toggle" type="button" data-refresh-menu-toggle aria-expanded="false" aria-haspopup="dialog" aria-controls="refresh-settings-menu">
                <span class="header-refresh-gear" aria-hidden="true">⚙</span>
                <span>Refresh settings</span>
                <span class="header-refresh-chevron" aria-hidden="true">▾</span>
              </button>
              <div class="header-refresh-menu" id="refresh-settings-menu" data-refresh-menu role="dialog" aria-modal="false" aria-labelledby="refresh-settings-menu-title" aria-describedby="refresh-settings-menu-subtitle" tabindex="-1" hidden>
                <div class="header-refresh-menu-copy">
                  <p class="header-refresh-menu-title" id="refresh-settings-menu-title">Refresh settings</p>
                  <p class="header-refresh-menu-subtitle" id="refresh-settings-menu-subtitle">Tune queue updates without leaving the page.</p>
                </div>
                <button class="header-refresh-action" type="button" data-refresh-now>
                  <span aria-hidden="true">↻</span>
                  <span>Refresh now</span>
                </button>
                <label class="header-refresh-control">
                  <span class="header-refresh-label-row">
                    <span class="header-refresh-label">Auto refresh</span>
                    <span class="header-refresh-state is-off" data-auto-refresh-state>Off</span>
                  </span>
                  <select class="header-refresh-select" data-refresh-select>
                    <option value="off">Off</option>
                    <option value="60">Every 1 min</option>
                    <option value="300">Every 5 min</option>
                    <option value="600">Every 10 min</option>
                  </select>
                </label>
                <label class="header-refresh-checkbox">
                  <input type="checkbox" data-include-advanced-metadata />
                  <span class="header-refresh-checkbox-copy">
                    <span class="header-refresh-checkbox-label">Include advanced metadata</span>
                    <span class="header-refresh-checkbox-note">Load review and check state during refresh.</span>
                  </span>
                </label>
              </div>
            </div>
            <div class="header-context">
              <span class="header-meta" data-last-refreshed></span>
              <span class="header-refresh-status is-success" data-refresh-status>
                <span class="header-refresh-dot" aria-hidden="true"></span>
                <span data-refresh-status-text>Updated just now</span>
              </span>
            </div>
          </div>
          <div class="global-actions">
            <button class="theme-toggle theme-toggle-icon" type="button" data-theme-toggle aria-label="Switch to dark mode" title="Switch to dark mode">
              <span class="theme-toggle-glyph" data-theme-toggle-icon aria-hidden="true">☾</span>
            </button>
            ${data.viewer ? `<a class="user-pill user-link user-link-profile" href="${esc(safeExternalUrl(data.viewer.profileUrl))}" target="_blank" rel="noreferrer">${initialsAvatar(data.viewer.login)}<span>${esc(data.viewer.login)}</span></a>` : ""}
            ${authEnabled ? '<a class="user-pill user-link" href="/logout">Log out</a>' : ""}
          </div>
        </div>
      </header>
      <main class="page-shell">
        ${content}
      </main>
      <script type="application/json" id="initial-dashboard-data">${serializeJsonForHtml(data)}</script>
      <script src="/app.js"></script>
    </body>
  </html>`;
}

function renderPullRequests(data) {
  const orgOptions = data.orgOptions.map((orgName) => `
    <label class="filter-option">
      <input type="checkbox" name="filter-org" value="${esc(orgName)}" checked />
      <span>${esc(orgName)}</span>
    </label>
  `).join("");

  return shell({
    title: "Pull Requests",
    data,
    content: `<section class="full-width-section">
      <section class="queue-strip table-card" data-queue-strip>
        <div class="queue-strip-header">
          <div class="queue-strip-header-actions">
            <button class="queue-summary-bar" type="button" data-queue-toggle aria-expanded="true">
              <span class="queue-summary-label" data-queue-mode-label>Expanded</span>
              <span class="queue-summary-chevron" data-queue-chevron aria-hidden="true">▾</span>
            </button>
            <div class="filter-menu-shell">
              <button class="toolbar-chip filter-menu-toggle" type="button" data-filter-menu-toggle aria-expanded="false" aria-haspopup="dialog" aria-controls="filter-menu-panel">
                Filters
              </button>
              <div class="filter-menu" id="filter-menu-panel" data-filter-menu role="dialog" aria-modal="false" aria-labelledby="filter-menu-title" tabindex="-1" hidden>
                <section class="filter-section">
                  <h3 id="filter-menu-title">Organization</h3>
                  <div class="filter-options" data-filter-org-options>
                    ${orgOptions}
                  </div>
                </section>
                <section class="filter-section filter-section-advanced">
                  <h3>Advanced</h3>
                  <p class="filter-helper-text" data-advanced-filter-helper>Advanced metadata loads automatically in the background.</p>
                </section>
                <section class="filter-section">
                  <h3>Review</h3>
                  <div class="filter-options">
                    ${filterOptionMarkup({ name: "filter-review", value: "approved", checked: false, label: "Approved", icon: "approved", tone: "passing" })}
                    ${filterOptionMarkup({ name: "filter-review", value: "needs review", checked: true, label: "Needs review", icon: "attention", tone: "warning" })}
                    ${filterOptionMarkup({ name: "filter-review", value: "changes requested", checked: false, label: "Changes requested", icon: "changes", tone: "failing" })}
                    ${filterOptionMarkup({ name: "filter-review", value: "draft", checked: false, label: "Draft", icon: "draft", tone: "muted" })}
                  </div>
                </section>
                <section class="filter-section">
                  <h3>Checks</h3>
                  <div class="filter-options">
                    ${filterOptionMarkup({ name: "filter-checks", value: "passing", label: "Passing", icon: "approved", tone: "passing" })}
                    ${filterOptionMarkup({ name: "filter-checks", value: "pending", label: "Pending", icon: "dot", tone: "warning" })}
                    ${filterOptionMarkup({ name: "filter-checks", value: "failing", label: "Failing", icon: "changes", tone: "failing" })}
                    ${filterOptionMarkup({ name: "filter-checks", value: "missing", label: "Missing", icon: "dot", tone: "warning" })}
                  </div>
                </section>
                <section class="filter-section">
                  <h3>Assignment</h3>
                  <div class="filter-options">
                    ${filterOptionMarkup({ name: "filter-assignment", value: "assigned-to-me", checked: true, label: "Assigned to me", icon: "review", tone: "neutral" })}
                  </div>
                </section>
                <section class="filter-section filter-section-sort">
                  <h3>Sort</h3>
                  <div class="filter-options">
                    ${filterOptionMarkup({ name: "filter-sort", value: "last-activity", checked: true, label: "Last activity", icon: "clock", tone: "neutral", type: "radio" })}
                    ${filterOptionMarkup({ name: "filter-sort", value: "newest", checked: false, label: "Newest", icon: "open", tone: "neutral", type: "radio" })}
                    ${filterOptionMarkup({ name: "filter-sort", value: "repo", checked: false, label: "Repository", icon: "code", tone: "neutral", type: "radio" })}
                  </div>
                </section>
              </div>
            </div>
          </div>
        </div>
        <div class="queue-strip-controls" data-queue-controls>
          <div class="toolbar">
            <div class="toolbar-primary">
              <div class="queue-search-group">
                <div class="queue-search-row">
                  <input class="toolbar-input toolbar-search-inline" type="search" placeholder="Search by title, description, repo, author, or branch" data-filter-search />
                </div>
                <div class="results-meta queue-results-meta" data-results-meta>${data.pullRequests.length} pull requests found</div>
              </div>
            </div>
            <div class="toolbar-actions"></div>
          </div>
        </div>
        <div class="queue-strip-body" data-queue-body>
          <div class="pr-queue" data-pr-list></div>
          <div class="queue-strip-footer" data-queue-footer></div>
        </div>
      </section>
      <section class="review-layout">
        <section class="workspace-panel table-card" data-workspace></section>
      </section>
    </section>`
  });
}
function combineDashboards(dashboards, selectedOrg) {
  const repos = dashboards.flatMap((dashboard) => dashboard.repos);
  const pullRequests = dashboards.flatMap((dashboard) => dashboard.pullRequests);

  return {
    org: selectedOrg === "all" ? "All orgs" : selectedOrg,
    selectedOrg,
    generatedAt: new Date().toISOString(),
    overview: {
      repoCount: repos.length,
      activeRepoCount: repos.filter((repo) => !repo.archived).length,
      openPrCount: pullRequests.length,
      stalePrCount: pullRequests.filter((pr) => pr.idleDays >= 3).length,
      failingRepoCount: repos.filter((repo) => repo.defaultBranchStatus === "failing").length,
      inactiveRepoCount: repos.filter((repo) => repo.daysSincePush >= 14).length,
      healthyRepoCount: repos.filter((repo) => repo.defaultBranchStatus === "passing").length,
      recentActivityCount: repos.filter((repo) => repo.daysSincePush <= 7).length
    },
    pullRequests: pullRequests.sort((left, right) => new Date(right.updatedAt) - new Date(left.updatedAt)),
    repos
  };
}

async function loadData(req, res) {
  try {
    return await withServerSpan("snapreview.load_data", {
      "snapreview.include_advanced_metadata": true,
      "snapreview.viewer": req.session?.githubAuth?.viewer?.login || "anonymous"
    }, async () => {
      const accessToken = getAccessToken(req);
      if (!accessToken) {
        throw new Error("No GitHub access token available.");
      }

      const availableOrgs = filterAvailableOrgsToAllowed(
        await getAccessibleOrgs(accessToken, configuredOrgs)
      );
      const requestedOrg = String(req.query.org || "all");
      const selectedOrg = requestedOrg === "all"
        ? "all"
        : availableOrgs.includes(requestedOrg)
          ? requestedOrg
          : (configuredOrgs[0] || availableOrgs[0] || "all");

      const orgsToLoad = selectedOrg === "all"
        ? availableOrgs
        : [selectedOrg];

      const includeAdvancedMetadata = true;
      const dashboards = await Promise.all(
        orgsToLoad.map((orgName) => getDashboardData(orgName, accessToken, { includeAdvancedMetadata }))
      );
      const data = combineDashboards(dashboards, selectedOrg);
      return applyClientSessionState(filterDashboardData({
        ...data,
        orgOptions: availableOrgs
      }, allowedGithubOrgs, allowedGithubRepositories), req);
    });
  } catch (error) {
    req.log.error({ err: error }, "failed to load dashboard data");
    res.status(500).send(renderGenericErrorPage());
    return null;
  }
}

app.get("/login", attachCsrfToken, (req, res) => {
  const requestedReturnTo = sanitizeReturnToPath(req.query.returnTo, { appBaseUrl: authEnv.appBaseUrl });
  if (requestedReturnTo) {
    req.session.returnTo = requestedReturnTo;
  }

  if (req.session?.githubAuth?.accessToken) {
    res.redirect(req.session.returnTo || "/");
    return;
  }

  res.send(renderLoginPage());
});

app.get("/test/login", async (req, res) => {
  if (!testMode.enabled) {
    res.status(404).send("Not found.");
    return;
  }

  try {
    await establishTestSession(req);
    res.redirect("/");
  } catch (error) {
    req.log.error({ err: error }, "test login failed");
    res.status(500).send(renderGenericErrorPage("Test login failed."));
  }
});

app.get("/auth/login", loginRateLimiter, (req, res) => {
  const state = randomUUID();
  req.session.oauthState = state;

  const params = new URLSearchParams({
    client_id: authEnv.clientId,
    redirect_uri: callbackUrl(),
    scope: authEnv.scopes,
    state
  });

  auditLog(req, "oauth_login_start", {
    provider: provider.mode
  });
  res.redirect(`${oauthAuthorizeUrl()}?${params.toString()}`);
});

app.get("/auth/callback", loginRateLimiter, async (req, res) => {
  const code = req.query.code;
  const state = req.query.state;
  if (!code || !state || state !== req.session?.oauthState) {
    auditLog(req, "oauth_callback", {
      provider: provider.mode
    }, "failure");
    res.status(400).send("Invalid OAuth callback state.");
    return;
  }

  delete req.session.oauthState;

  try {
    await withServerSpan("snapreview.oauth_callback", {
      "snapreview.provider_mode": provider.mode
    }, async (span) => {
      const tokenResponse = await fetch(oauthAccessTokenUrl(), {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/x-www-form-urlencoded"
        },
        body: new URLSearchParams({
          client_id: authEnv.clientId,
          client_secret: authEnv.clientSecret,
          code: String(code),
          redirect_uri: callbackUrl()
        })
      });

      const tokenJson = await tokenResponse.json();
      if (!tokenResponse.ok || !tokenJson.access_token) {
        throw new Error(tokenJson.error_description || tokenJson.error || "OAuth token exchange failed.");
      }

      const viewer = await getAuthenticatedViewer(tokenJson.access_token);
      span.setAttribute("snapreview.viewer", viewer.login);
      if (!isViewerAllowed(viewer.login, allowedGithubUsers)) {
        auditLog(req, "oauth_login_denied", {
          provider: provider.mode,
          viewer: viewer.login,
          reason: "viewer_not_allowlisted"
        }, "failure");
        res.status(403).send("Your GitHub account is not allowed to use SnapReview.");
        return;
      }
      const returnTo = sanitizeReturnToPath(req.session.returnTo, { appBaseUrl: authEnv.appBaseUrl }) || "/";
      await regenerateSession(req);
      req.session.githubAuth = {
        accessToken: tokenJson.access_token,
        viewer
      };
      req.session.returnTo = returnTo;
      await saveSession(req);

      auditLog(req, "oauth_login_success", {
        provider: provider.mode,
        viewer: viewer.login
      });

      res.redirect(returnTo);
    });
  } catch (error) {
    req.log.error({ err: error }, "oauth callback failed");
    auditLog(req, "oauth_login_failure", {
      provider: provider.mode,
      error: error.message
    }, "failure");
    res.status(500).send(`OAuth callback failed: ${esc(error.message)}`);
  }
});

app.get("/logout", (req, res) => {
  if (!authEnabled || !req.session) {
    res.redirect("/");
    return;
  }

  auditLog(req, "logout", {
    viewer: req.session.githubAuth?.viewer?.login || null
  });
  req.session.destroy(() => {
    res.redirect("/login");
  });
});

app.get("/", requireAuth, attachCsrfToken, async (req, res) => {
  const data = await loadData(req, res);
  if (data) {
    res.send(renderPullRequests(data));
  }
});

app.get("/repositories", (req, res) => res.redirect("/"));
app.get("/misc", (req, res) => res.redirect("/"));

app.get("/api/dashboard", requireAuth, attachCsrfToken, async (req, res) => {
  try {
    const accessToken = getAccessToken(req);
    const availableOrgs = filterAvailableOrgsToAllowed(
      await getAccessibleOrgs(accessToken, configuredOrgs)
    );
    const requestedOrg = String(req.query.org || "all");
    const selectedOrg = requestedOrg === "all"
      ? "all"
      : availableOrgs.includes(requestedOrg)
        ? requestedOrg
        : (configuredOrgs[0] || availableOrgs[0] || "all");
    const orgsToLoad = selectedOrg === "all" ? availableOrgs : [selectedOrg];
    const includeAdvancedMetadata = true;
    const dashboards = await Promise.all(
      orgsToLoad.map((orgName) => getDashboardData(orgName, accessToken, { includeAdvancedMetadata }))
    );
    const data = combineDashboards(dashboards, selectedOrg);
    res.json({
      ...applyClientSessionState(filterDashboardData({
        ...data,
        orgOptions: availableOrgs
      }, allowedGithubOrgs, allowedGithubRepositories), req),
      provider
    });
  } catch (error) {
    req.log.error({ err: error }, "dashboard api failed");
    res.status(500).json({ error: error.message });
  }
});

app.get("/api/pull-request-details", requireAuth, async (req, res) => {
  const repoFullName = req.query.repo;
  const pullNumber = coercePullNumber(req.query.number);
  const fresh = req.query.fresh === "1";

  if (!repoFullName || !pullNumber) {
    res.status(400).json({ error: "Missing repo or number query parameter." });
    return;
  }

  if (!requireAllowedRepository(req, res, String(repoFullName))) {
    return;
  }

  try {
    const accessToken = getAccessToken(req);
    const data = await getPullRequestDetails(org, repoFullName, pullNumber, accessToken, { fresh });
    res.json(data);
  } catch (error) {
    req.log.error({ err: error, repoFullName, pullNumber }, "pull request details failed");
    res.status(500).json({ error: error.message });
  }
});

app.get("/api/pull-request-summary", requireAuth, async (req, res) => {
  const repoFullName = req.query.repo;
  const pullNumber = coercePullNumber(req.query.number);
  const fresh = req.query.fresh === "1";

  if (!repoFullName || !pullNumber) {
    res.status(400).json({ error: "Missing repo or number query parameter." });
    return;
  }

  if (!requireAllowedRepository(req, res, String(repoFullName))) {
    return;
  }

  try {
    const accessToken = getAccessToken(req);
    const data = await getPullRequestSummary(org, repoFullName, pullNumber, accessToken, { fresh });
    res.json(data);
  } catch (error) {
    req.log.error({ err: error, repoFullName, pullNumber }, "pull request summary failed");
    res.status(500).json({ error: error.message });
  }
});

app.get("/api/pull-request-files", requireAuth, async (req, res) => {
  const repoFullName = req.query.repo;
  const pullNumber = coercePullNumber(req.query.number);
  const fresh = req.query.fresh === "1";

  if (!repoFullName || !pullNumber) {
    res.status(400).json({ error: "Missing repo or number query parameter." });
    return;
  }

  if (!requireAllowedRepository(req, res, String(repoFullName))) {
    return;
  }

  try {
    const accessToken = getAccessToken(req);
    const data = await getPullRequestFiles(org, repoFullName, pullNumber, accessToken, { fresh });
    res.json(data);
  } catch (error) {
    req.log.error({ err: error, repoFullName, pullNumber }, "pull request files failed");
    res.status(500).json({ error: error.message });
  }
});

app.get("/api/pull-request-activity", requireAuth, async (req, res) => {
  const repoFullName = req.query.repo;
  const pullNumber = coercePullNumber(req.query.number);
  const fresh = req.query.fresh === "1";

  if (!repoFullName || !pullNumber) {
    res.status(400).json({ error: "Missing repo or number query parameter." });
    return;
  }

  if (!requireAllowedRepository(req, res, String(repoFullName))) {
    return;
  }

  try {
    const accessToken = getAccessToken(req);
    const data = await getPullRequestActivity(org, repoFullName, pullNumber, accessToken, { fresh });
    res.json(data);
  } catch (error) {
    req.log.error({ err: error, repoFullName, pullNumber }, "pull request activity failed");
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/client-performance", requireAuth, telemetryRateLimiter, requireTrustedOrigin, requireCsrf, (req, res) => {
  const milestone = String(req.body?.milestone || "").trim();
  const loadId = String(req.body?.loadId || "").trim();
  const durationMs = Number(req.body?.durationMs);
  const rawMetadata = req.body?.metadata && typeof req.body.metadata === "object" && !Array.isArray(req.body.metadata)
    ? req.body.metadata
    : {};

  if (!CLIENT_PERFORMANCE_MILESTONES.has(milestone)) {
    res.status(400).json({ error: "Invalid client performance milestone." });
    return;
  }

  if (!/^[a-zA-Z0-9_-]{8,80}$/.test(loadId)) {
    res.status(400).json({ error: "Invalid client performance load id." });
    return;
  }

  if (!Number.isFinite(durationMs) || durationMs < 0 || durationMs > 10 * 60 * 1000) {
    res.status(400).json({ error: "Invalid client performance duration." });
    return;
  }

  const metadata = {};
  for (const [key, value] of Object.entries(rawMetadata)) {
    if (!CLIENT_PERFORMANCE_METADATA_KEYS.has(key)) {
      res.status(400).json({ error: "Invalid client performance metadata key." });
      return;
    }
    const numericValue = Number(value);
    if (!Number.isFinite(numericValue) || numericValue < 0 || numericValue > 1_000_000) {
      res.status(400).json({ error: "Invalid client performance metadata value." });
      return;
    }
    metadata[key] = Math.round(numericValue);
  }

  const roundedDurationMs = Math.round(durationMs);
  recordClientPerformanceMilestone(milestone, roundedDurationMs / 1000);
  req.log.info({
    clientPerformance: true,
    loadId,
    milestone,
    durationMs: roundedDurationMs,
    metadata,
    viewer: req.session?.githubAuth?.viewer?.login || null
  }, "client performance milestone");

  res.status(204).end();
});

app.post("/api/pull-request-metadata", requireAuth, writeRateLimiter, requireTrustedOrigin, requireCsrf, async (req, res) => {
  if (!requireWritableSession(req, res)) {
    return;
  }
  try {
    const accessToken = getAccessToken(req);
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    if (items.some((item) => !isRepositoryAllowed(item?.repoFullName, allowedGithubOrgs, allowedGithubRepositories))) {
      auditLog(req, "access_denied", {
        viewer: req.session?.githubAuth?.viewer?.login || null,
        reason: "repository_not_allowlisted"
      }, "failure");
      res.status(403).json({ error: "One or more repositories are not allowed in SnapReview." });
      return;
    }
    const metadata = await getPullRequestMetadataBatch(items, accessToken);
    res.json({ items: metadata });
  } catch (error) {
    req.log.error({ err: error }, "pull request metadata failed");
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/pull-request-review", requireAuth, writeRateLimiter, requireTrustedOrigin, requireCsrf, async (req, res) => {
  if (!requireWritableSession(req, res)) {
    return;
  }
  const { repo, number, action, body, comments } = req.body || {};
  const pullNumber = coercePullNumber(number);
  const allowedActions = new Set(["APPROVE", "REQUEST_CHANGES", "COMMENT"]);
  const normalizedComments = normalizeReviewDraftComments(comments);

  if (!repo || !pullNumber || !allowedActions.has(action)) {
    res.status(400).json({ error: "Invalid review request payload." });
    return;
  }

  if ((action === "REQUEST_CHANGES" || action === "COMMENT") && !String(body || "").trim() && normalizedComments.length === 0) {
    res.status(400).json({ error: "A comment is required for this review action." });
    return;
  }

  if (!requireAllowedRepository(req, res, String(repo))) {
    return;
  }

  let reviewSubmitted = false;
  try {
    await withServerSpan("snapreview.pull_request_review", {
      "github.repo_full_name": String(repo),
      "github.pull_number": pullNumber,
      "github.review_action": action,
      "snapreview.viewer": req.session?.githubAuth?.viewer?.login || "anonymous"
    }, async () => {
      const accessToken = getAccessToken(req);
      const context = await getPullRequestWriteContext(String(repo), pullNumber, accessToken);
      const authorizationError = mutationAuthorizationError(context, "review");
      if (authorizationError) {
        auditAuthorizationFailure(req, "pull_request_review", {
          repo,
          pullNumber,
          action,
          error: authorizationError.message
        }, context);
        res.status(authorizationError.status).json({ error: authorizationError.message });
        return;
      }

      const result = await submitPullRequestReview(
        repo,
        pullNumber,
        action,
        String(body || "").trim(),
        accessToken,
        normalizedComments
      );

      reviewSubmitted = true;
      res.json({
        ok: true,
        review: result
      });
    });
  } catch (error) {
    const status = error.status === 401 || error.status === 403 ? error.status : 500;
    const message = error.status === 401
      ? "GitHub authentication failed for this review action."
      : error.status === 403
        ? "GitHub denied this review action."
        : error.message;
    req.log.error({ err: error, repo, pullNumber, action }, "pull request review failed");
    auditLog(req, "pull_request_review", {
      repo,
      pullNumber,
      action,
      error: message
    }, "failure");
    res.status(status).json({ error: message });
    return;
  }

  if (reviewSubmitted) {
    auditLog(req, "pull_request_review", {
      repo,
      pullNumber,
      action,
      inlineCommentCount: normalizedComments.length
    });
  }
});

app.post("/api/pull-request-inline-comment", requireAuth, writeRateLimiter, requireTrustedOrigin, requireCsrf, async (req, res) => {
  if (!requireWritableSession(req, res)) {
    return;
  }
  const { repo, number, body, commitId, path, position, line, side } = req.body || {};
  const pullNumber = coercePullNumber(number);
  const diffPosition = Number(position);
  const targetLine = Number(line);
  const normalizedBody = String(body || "").trim();
  const normalizedSide = String(side || "").toUpperCase();
  const allowedSides = new Set(["LEFT", "RIGHT"]);
  const hasPosition = Number.isFinite(diffPosition) && diffPosition > 0;

  if (
    !repo ||
    !pullNumber ||
    !normalizedBody ||
    !commitId ||
    !path ||
    (!hasPosition && (!isValidPullNumber(targetLine) || !allowedSides.has(normalizedSide)))
  ) {
    res.status(400).json({ error: "Invalid inline comment payload." });
    return;
  }

  if (!requireAllowedRepository(req, res, String(repo))) {
    return;
  }

  let inlineCommentSubmitted = false;
  try {
    await withServerSpan("snapreview.pull_request_inline_comment", {
      "github.repo_full_name": String(repo),
      "github.pull_number": pullNumber,
      "github.path": String(path),
      "snapreview.viewer": req.session?.githubAuth?.viewer?.login || "anonymous"
    }, async () => {
      const accessToken = getAccessToken(req);
      const context = await getPullRequestWriteContext(String(repo), pullNumber, accessToken);
      const authorizationError = mutationAuthorizationError(context, "inline-comment");
      if (authorizationError) {
        auditAuthorizationFailure(req, "pull_request_inline_comment", {
          repo,
          pullNumber,
          path,
          error: authorizationError.message
        }, context);
        res.status(authorizationError.status).json({ error: authorizationError.message });
        return;
      }

      const result = await submitInlinePullRequestComment(
        repo,
        pullNumber,
        {
          body: normalizedBody,
          commitId: String(commitId),
          path: String(path),
          position: hasPosition ? diffPosition : undefined,
          line: hasPosition ? undefined : targetLine,
          side: hasPosition ? undefined : normalizedSide
        },
        accessToken
      );

      inlineCommentSubmitted = true;
      res.json({
        ok: true,
        comment: result
      });
    });
  } catch (error) {
    const status = error.status === 401 || error.status === 403 ? error.status : 500;
    const message = error.status === 401
      ? "GitHub authentication failed for this inline comment."
      : error.status === 403
        ? "GitHub denied this inline comment."
        : error.message;
    req.log.error({ err: error, repo, pullNumber, path }, "inline pull request comment failed");
    auditLog(req, "pull_request_inline_comment", {
      repo,
      pullNumber,
      path,
      error: message
    }, "failure");
    res.status(status).json({ error: message });
    return;
  }

  if (inlineCommentSubmitted) {
    auditLog(req, "pull_request_inline_comment", {
      repo,
      pullNumber,
      path
    });
  }
});

app.post("/api/pull-request-merge", requireAuth, writeRateLimiter, requireTrustedOrigin, requireCsrf, async (req, res) => {
  if (!requireWritableSession(req, res)) {
    return;
  }
  const { repo, number, mergeMethod } = req.body || {};
  const pullNumber = coercePullNumber(number);

  if (!repo || !pullNumber) {
    res.status(400).json({ error: "Invalid merge request payload." });
    return;
  }

  if (!requireAllowedRepository(req, res, String(repo))) {
    return;
  }

  let mergeCompleted = false;
  try {
    await withServerSpan("snapreview.pull_request_merge", {
      "github.repo_full_name": String(repo),
      "github.pull_number": pullNumber,
      "snapreview.viewer": req.session?.githubAuth?.viewer?.login || "anonymous"
    }, async () => {
      const accessToken = getAccessToken(req);
      const context = await getPullRequestWriteContext(String(repo), pullNumber, accessToken);
      const authorizationError = mutationAuthorizationError(context, "merge");
      if (authorizationError) {
        auditAuthorizationFailure(req, "pull_request_merge", {
          repo,
          pullNumber,
          error: authorizationError.message
        }, context);
        res.status(authorizationError.status).json({ error: authorizationError.message });
        return;
      }

      const result = await mergePullRequest(String(repo), pullNumber, accessToken, mergeMethod);
      mergeCompleted = true;
      res.json(result);
    });
  } catch (error) {
    const status = error.status === 401 || error.status === 403 ? error.status : 500;
    const message = error.status === 401
      ? "GitHub authentication failed for this merge."
      : error.status === 403
        ? "GitHub denied this merge."
        : error.message;
    req.log.error({ err: error, repo, pullNumber }, "pull request merge failed");
    auditLog(req, "pull_request_merge", {
      repo,
      pullNumber,
      error: message
    }, "failure");
    res.status(status).json({ error: message });
    return;
  }

  if (mergeCompleted) {
    auditLog(req, "pull_request_merge", {
      repo,
      pullNumber
    });
  }
});

app.post("/api/pull-request-update-branch", requireAuth, writeRateLimiter, requireTrustedOrigin, requireCsrf, async (req, res) => {
  if (!requireWritableSession(req, res)) {
    return;
  }
  const { repo, number, expectedHeadSha } = req.body || {};
  const pullNumber = coercePullNumber(number);

  if (!repo || !pullNumber) {
    res.status(400).json({ error: "Invalid update branch request payload." });
    return;
  }

  if (!requireAllowedRepository(req, res, String(repo))) {
    return;
  }

  let updateCompleted = false;
  try {
    await withServerSpan("snapreview.pull_request_update_branch", {
      "github.repo_full_name": String(repo),
      "github.pull_number": pullNumber,
      "snapreview.viewer": req.session?.githubAuth?.viewer?.login || "anonymous"
    }, async () => {
      const accessToken = getAccessToken(req);
      const context = await getPullRequestWriteContext(String(repo), pullNumber, accessToken);
      const authorizationError = mutationAuthorizationError(context, "update");
      if (authorizationError) {
        auditAuthorizationFailure(req, "pull_request_update_branch", {
          repo,
          pullNumber,
          error: authorizationError.message
        }, context);
        res.status(authorizationError.status).json({ error: authorizationError.message });
        return;
      }

      const result = await updatePullRequestBranch(String(repo), pullNumber, accessToken, expectedHeadSha ? String(expectedHeadSha) : null);
      updateCompleted = true;
      res.json({
        ok: true,
        ...result
      });
    });
  } catch (error) {
    const status = error.status === 401 || error.status === 403 || error.status === 409 || error.status === 422 ? error.status : 500;
    const message = error.status === 401
      ? "GitHub authentication failed for this branch update."
      : error.status === 403
        ? "GitHub denied this branch update."
        : error.status === 422
          ? "GitHub could not update this branch in its current state."
          : error.message;
    req.log.error({ err: error, repo, pullNumber }, "pull request branch update failed");
    auditLog(req, "pull_request_update_branch", {
      repo,
      pullNumber,
      error: message
    }, "failure");
    res.status(status).json({ error: message });
    return;
  }

  if (updateCompleted) {
    auditLog(req, "pull_request_update_branch", {
      repo,
      pullNumber
    });
  }
});

app.post("/api/pull-request-close", requireAuth, writeRateLimiter, requireTrustedOrigin, requireCsrf, async (req, res) => {
  if (!requireWritableSession(req, res)) {
    return;
  }
  const { repo, number } = req.body || {};
  const pullNumber = coercePullNumber(number);

  if (!repo || !pullNumber) {
    res.status(400).json({ error: "Invalid close request payload." });
    return;
  }

  if (!requireAllowedRepository(req, res, String(repo))) {
    return;
  }

  let closeCompleted = false;
  try {
    await withServerSpan("snapreview.pull_request_close", {
      "github.repo_full_name": String(repo),
      "github.pull_number": pullNumber,
      "snapreview.viewer": req.session?.githubAuth?.viewer?.login || "anonymous"
    }, async () => {
      const accessToken = getAccessToken(req);
      const context = await getPullRequestWriteContext(String(repo), pullNumber, accessToken);
      const authorizationError = mutationAuthorizationError(context, "close");
      if (authorizationError) {
        auditAuthorizationFailure(req, "pull_request_close", {
          repo,
          pullNumber,
          error: authorizationError.message
        }, context);
        res.status(authorizationError.status).json({ error: authorizationError.message });
        return;
      }

      const result = await closePullRequest(String(repo), pullNumber, accessToken);
      closeCompleted = true;
      res.json(result);
    });
  } catch (error) {
    const status = error.status === 401 || error.status === 403 ? error.status : 500;
    const message = error.status === 401
      ? "GitHub authentication failed for this close action."
      : error.status === 403
        ? "GitHub denied this close action."
        : error.message;
    req.log.error({ err: error, repo, pullNumber }, "pull request close failed");
    auditLog(req, "pull_request_close", {
      repo,
      pullNumber,
      error: message
    }, "failure");
    res.status(status).json({ error: message });
    return;
  }

  if (closeCompleted) {
    auditLog(req, "pull_request_close", {
      repo,
      pullNumber
    });
  }
});

app.get("/metrics", async (req, res) => {
  if (!isMetricsRequestAuthorized(req.headers.authorization)) {
    return res.status(401).send("Unauthorized");
  }

  res.setHeader("Content-Type", metricsContentType());
  res.send(await renderMetrics());
});

app.get("/livez", (req, res) => {
  res.json(basicHealth());
});

app.get("/readyz", (req, res) => {
  const health = readinessHealth();
  res.status(health.ok ? 200 : 503).json(health);
});

app.get("/healthz", (req, res) => {
  const ready = readinessHealth();
  res.status(ready.ok ? 200 : 503).json({
    status: ready.ok ? "ok" : "error",
    version: appVersion
  });
});

app.use((error, req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  if (error?.type === "entity.parse.failed") {
    req.log?.warn({ err: error }, "request body parse failed");
    res.status(400).json({ error: "Bad request" });
    return;
  }

  req.log?.error({ err: error }, "unhandled request error");
  res.status(500).json({ error: "Internal server error" });
});

app.listen(port, () => {
  logger.info({
    port,
    service: serviceName,
    version: appVersion,
    authMode: sessionState.authMode,
    preauthMode: preauth.mode,
    preauthIdentityHeader: preauth.identityHeader,
    preauthGroupsHeader: preauth.groupsHeader,
    preauthAllowedGroupsCount: preauth.allowedGroups.size,
    sessionStoreType: sessionState.storeType,
    trustProxy: sessionState.trustProxy,
    secureCookies: sessionState.secureCookies,
    sessionIdleTimeoutSeconds: sessionState.idleTimeoutSeconds,
    sessionAbsoluteTimeoutSeconds: sessionState.ttlSeconds
  }, `snapreview listening on http://localhost:${port}`);
});
