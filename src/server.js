import "./env.js";
import express from "express";
import session from "express-session";
import { randomUUID } from "node:crypto";
import {
  getAuthenticatedViewer,
  getAccessibleOrgs,
  getDashboardData,
  getGithubProviderConfig,
  getPullRequestDetails,
  submitInlinePullRequestComment,
  submitPullRequestReview
} from "./github.js";

const app = express();
const port = Number(process.env.PORT || 8080);
const org = process.env.GITHUB_ORG;
const configuredOrgs = (process.env.GITHUB_ORGS || org)
  .split(",")
  .map((value) => value.trim())
  .filter(Boolean);

if (!org) {
  throw new Error("Missing GITHUB_ORG environment variable.");
}

app.use(express.static("public"));
app.use(express.json());
const provider = getGithubProviderConfig();
const authEnv = {
  clientId: process.env.GITHUB_CLIENT_ID,
  clientSecret: process.env.GITHUB_CLIENT_SECRET,
  sessionSecret: process.env.SESSION_SECRET,
  appBaseUrl: process.env.APP_BASE_URL,
  scopes: process.env.GITHUB_OAUTH_SCOPES || "repo read:org"
};

const authConfigPresent = Object.values({
  clientId: authEnv.clientId,
  clientSecret: authEnv.clientSecret,
  sessionSecret: authEnv.sessionSecret,
  appBaseUrl: authEnv.appBaseUrl
}).some(Boolean);

const authEnabled = Boolean(
  authEnv.clientId &&
  authEnv.clientSecret &&
  authEnv.sessionSecret &&
  authEnv.appBaseUrl
);

if (authConfigPresent && !authEnabled) {
  throw new Error("Incomplete OAuth configuration. Set GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET, SESSION_SECRET, and APP_BASE_URL together.");
}

if (authEnabled) {
  app.use(session({
    name: "octo-pane.sid",
    secret: authEnv.sessionSecret,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure: false,
      maxAge: 7 * 24 * 60 * 60 * 1000
    }
  }));
}

function esc(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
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
  if (authEnabled) {
    return req.session?.githubAuth?.accessToken || null;
  }

  return process.env.GITHUB_TOKEN || null;
}

function requireAuth(req, res, next) {
  if (!authEnabled) {
    next();
    return;
  }

  if (req.session?.githubAuth?.accessToken) {
    next();
    return;
  }

  req.session.returnTo = req.originalUrl;
  res.redirect("/login");
}

function renderLoginPage() {
  return `<!DOCTYPE html>
  <html lang="en">
    <head>
      <meta charset="UTF-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      <title>Octo Pane Login</title>
      <link rel="stylesheet" href="/styles.css" />
    </head>
    <body>
      <main class="page-shell">
        <section class="hero">
          <div>
            <p class="eyebrow">Authentication Required</p>
            <h1>Sign in to Octo Pane</h1>
            <p class="subtle">Use your ${esc(provider.mode.toUpperCase())} account to view and act on pull requests.</p>
          </div>
        </section>
        <section class="table-card auth-card">
          <div class="section-header">
            <div>
              <h2>Continue with GitHub</h2>
              <p class="subtle">${esc(provider.webBaseUrl || provider.apiBaseUrl)}</p>
            </div>
          </div>
          <div class="auth-card-body">
            <a class="toolbar-chip auth-button" href="/auth/login">Sign in with ${esc(provider.mode.toUpperCase())}</a>
          </div>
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
    review: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.75 2A1.75 1.75 0 0 0 0 3.75v6.5C0 11.216.784 12 1.75 12H4.5v3.25a.75.75 0 0 0 1.238.57L9.8 12h4.45A1.75 1.75 0 0 0 16 10.25v-6.5A1.75 1.75 0 0 0 14.25 2H1.75Zm0 1.5h12.5a.25.25 0 0 1 .25.25v6.5a.25.25 0 0 1-.25.25H9.5a.75.75 0 0 0-.52.21L6 13.44V11.25a.75.75 0 0 0-.75-.75h-3.5a.25.25 0 0 1-.25-.25v-6.5a.25.25 0 0 1 .25-.25Z"></path></svg>`,
    checks: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 0a5.5 5.5 0 0 0-5.236 7.178c.11.354.034.74-.166 1.05L1.13 10.64a1.75 1.75 0 0 0 1.48 2.69h1.741a.75.75 0 0 1 .62.328l1.246 1.869A1.75 1.75 0 0 0 9.136 15h1.364A5.5 5.5 0 0 0 8 0Zm3.28 6.28-3.25 3.25a.75.75 0 0 1-1.06 0L5.22 7.78a.75.75 0 0 1 1.06-1.06L7.5 7.94l2.72-2.72a.75.75 0 0 1 1.06 1.06Z"></path></svg>`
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
    case "pending":
      return octicon("review");
    case "draft":
      return octicon("draft");
    default:
      return octicon("open");
  }
}

function shell({ title, content, data }) {
  return `<!DOCTYPE html>
  <html lang="en">
    <head>
      <meta charset="UTF-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      <title>${esc(title)}</title>
      <link rel="stylesheet" href="/styles.css" />
    </head>
    <body data-page="pull-requests">
      <header class="global-header">
        <div class="global-header-inner">
          <div class="brand-group">
            <a class="brand-mark" href="/">GitHub</a>
          </div>
          <div class="global-actions">
            <button class="theme-toggle" type="button" data-theme-toggle aria-label="Toggle color theme">
              <span class="theme-toggle-label">Dark mode</span>
            </button>
            ${data.viewer ? `<a class="user-pill user-link" href="${esc(data.viewer.profileUrl || "#")}" target="_blank" rel="noreferrer">${esc(data.viewer.login)}</a>` : ""}
            ${authEnabled ? '<a class="user-pill user-link" href="/logout">Log out</a>' : ""}
          </div>
        </div>
      </header>
      <main class="page-shell">
        <section class="hero">
          <div>
            <h1>${esc(title)}</h1>
            <p class="subtle">Last refreshed: ${new Date(data.generatedAt).toLocaleString()}</p>
          </div>
        </section>
        ${content}
      </main>
      <script type="application/json" id="initial-dashboard-data">${serializeJsonForHtml(data)}</script>
      <script src="/app.js"></script>
      <script>
        (() => {
          const storageKey = "octo-pane-theme";
          const button = document.querySelector("[data-theme-toggle]");
          const label = button?.querySelector(".theme-toggle-label");
          const root = document.documentElement;
          const prefersDark = window.matchMedia("(prefers-color-scheme: dark)");

          function applyTheme(theme) {
            root.dataset.theme = theme;
            if (label) {
              label.textContent = theme === "dark" ? "Light mode" : "Dark mode";
            }
          }

          const savedTheme = localStorage.getItem(storageKey);
          applyTheme(savedTheme || (prefersDark.matches ? "dark" : "light"));

          button?.addEventListener("click", () => {
            const nextTheme = root.dataset.theme === "dark" ? "light" : "dark";
            localStorage.setItem(storageKey, nextTheme);
            applyTheme(nextTheme);
          });

          prefersDark.addEventListener("change", (event) => {
            if (!localStorage.getItem(storageKey)) {
              applyTheme(event.matches ? "dark" : "light");
            }
          });
        })();
      </script>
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

  const prCards = data.pullRequests
    .map((pr) => `<article class="pr-card" data-pr-card data-repo-full-name="${esc(pr.repoFullName)}" data-pr-number="${pr.number}">
      <div class="pr-card-top">
        <div class="pr-badges">
          <span class="badge open">${octicon("open")}Open</span>
          <span class="${badgeClass(pr.reviewState)}">${badgeIcon(pr.reviewState)}${esc(humanizeStatus(pr.reviewState))}</span>
          <span class="${badgeClass(pr.checksState)}">${badgeIcon(pr.checksState)}${esc(humanizeStatus(pr.checksState))}</span>
        </div>
        <span class="pr-number">#${pr.number}</span>
      </div>
      <div class="pr-card-body">
        <div class="pr-main">
          <h2><a href="${pr.url}" target="_blank" rel="noreferrer">${esc(pr.title)}</a></h2>
          <div class="pr-meta-row">
            <img class="avatar" src="${esc(pr.authorAvatarUrl)}" alt="" />
            <p><strong>${esc(pr.author)}</strong> wants to merge <strong>${esc(pr.headBranch)}</strong> into <strong>${esc(pr.baseBranch)}</strong></p>
          </div>
        </div>
        <div class="pr-meta-pills">
          <span>${octicon("comment")} ${pr.commentCount} comments</span>
          <span>${octicon("checks")} ${esc(humanizeStatus(pr.checksState))}</span>
          <span>${octicon("clock")} ${formatLastActivity(pr.updatedAt, pr.idleDays)}</span>
          <button class="details-toggle" type="button" data-details-toggle aria-expanded="false">Show details</button>
        </div>
      </div>
      <section class="pr-details" data-details hidden></section>
    </article>`)
    .join("");

  return shell({
    title: "Pull Requests",
    data,
    content: `<section class="full-width-section">
      <div class="toolbar">
        <div class="toolbar-primary">
          <label class="toolbar-field toolbar-search">
            <span class="field-label">Search</span>
            <input class="toolbar-input" type="search" placeholder="Search by title, description, repo, author, or branch" data-filter-search />
          </label>
        </div>
        <div class="toolbar-actions">
          <div class="filter-menu-shell">
            <button class="toolbar-chip filter-menu-toggle" type="button" data-filter-menu-toggle aria-expanded="false" aria-haspopup="true">
              Filters
            </button>
            <div class="filter-menu" data-filter-menu hidden>
              <section class="filter-section">
                <h3>Organization</h3>
                <div class="filter-options" data-filter-org-options>
                  ${orgOptions}
                </div>
              </section>
              <section class="filter-section">
                <h3>Review</h3>
                <div class="filter-options">
                  <label class="filter-option"><input type="checkbox" name="filter-review" value="approved" checked /><span>Approved</span></label>
                  <label class="filter-option"><input type="checkbox" name="filter-review" value="needs review" checked /><span>Needs review</span></label>
                  <label class="filter-option"><input type="checkbox" name="filter-review" value="changes requested" checked /><span>Changes requested</span></label>
                  <label class="filter-option"><input type="checkbox" name="filter-review" value="draft" checked /><span>Draft</span></label>
                </div>
              </section>
              <section class="filter-section">
                <h3>Checks</h3>
                <div class="filter-options">
                  <label class="filter-option"><input type="checkbox" name="filter-checks" value="passing" checked /><span>Passing</span></label>
                  <label class="filter-option"><input type="checkbox" name="filter-checks" value="pending" checked /><span>Pending</span></label>
                  <label class="filter-option"><input type="checkbox" name="filter-checks" value="failing" checked /><span>Failing</span></label>
                  <label class="filter-option"><input type="checkbox" name="filter-checks" value="missing" checked /><span>Missing</span></label>
                </div>
              </section>
              <section class="filter-section">
                <h3>Sort</h3>
                <div class="filter-options">
                  <label class="filter-option"><input type="radio" name="filter-sort" value="last-activity" checked /><span>Last activity</span></label>
                  <label class="filter-option"><input type="radio" name="filter-sort" value="newest" /><span>Newest</span></label>
                  <label class="filter-option"><input type="radio" name="filter-sort" value="repo" /><span>Repository</span></label>
                </div>
              </section>
            </div>
          </div>
          <label class="refresh-control">
            <span class="refresh-label">Auto refresh</span>
            <select class="toolbar-chip toolbar-select" data-refresh-select>
              <option value="off">Off</option>
              <option value="30">30 sec</option>
              <option value="60">60 sec</option>
              <option value="120">120 sec</option>
            </select>
          </label>
        </div>
      </div>
      <div class="results-meta" data-results-meta>${data.pullRequests.length} pull requests</div>
      <div class="pr-card-list" data-pr-list>${prCards}</div>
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
    const accessToken = getAccessToken(req);
    if (!accessToken) {
      throw new Error("No GitHub access token available.");
    }

    const availableOrgs = await getAccessibleOrgs(accessToken, configuredOrgs);
    const requestedOrg = String(req.query.org || "all");
    const selectedOrg = requestedOrg === "all"
      ? "all"
      : availableOrgs.includes(requestedOrg)
        ? requestedOrg
        : (configuredOrgs[0] || availableOrgs[0] || "all");

    const orgsToLoad = selectedOrg === "all"
      ? availableOrgs
      : [selectedOrg];

    const dashboards = await Promise.all(orgsToLoad.map((orgName) => getDashboardData(orgName, accessToken)));
    const data = combineDashboards(dashboards, selectedOrg);
    data.orgOptions = availableOrgs;
    if (authEnabled && req.session?.githubAuth?.viewer) {
      data.viewer = req.session.githubAuth.viewer;
    }
    return data;
  } catch (error) {
    res.status(500).send(`<!DOCTYPE html><html><body><pre>${esc(error.stack || error.message)}</pre></body></html>`);
    return null;
  }
}

app.get("/login", (req, res) => {
  if (!authEnabled) {
    res.redirect("/");
    return;
  }

  if (req.session?.githubAuth?.accessToken) {
    res.redirect("/");
    return;
  }

  res.send(renderLoginPage());
});

app.get("/auth/login", (req, res) => {
  if (!authEnabled) {
    res.redirect("/");
    return;
  }

  const state = randomUUID();
  req.session.oauthState = state;

  const params = new URLSearchParams({
    client_id: authEnv.clientId,
    redirect_uri: callbackUrl(),
    scope: authEnv.scopes,
    state
  });

  res.redirect(`${oauthAuthorizeUrl()}?${params.toString()}`);
});

app.get("/auth/callback", async (req, res) => {
  if (!authEnabled) {
    res.redirect("/");
    return;
  }

  const code = req.query.code;
  const state = req.query.state;
  if (!code || !state || state !== req.session?.oauthState) {
    res.status(400).send("Invalid OAuth callback state.");
    return;
  }

  delete req.session.oauthState;

  try {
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
    req.session.githubAuth = {
      accessToken: tokenJson.access_token,
      viewer
    };

    const returnTo = req.session.returnTo || "/";
    delete req.session.returnTo;
    res.redirect(returnTo);
  } catch (error) {
    res.status(500).send(`OAuth callback failed: ${esc(error.message)}`);
  }
});

app.get("/logout", (req, res) => {
  if (!authEnabled || !req.session) {
    res.redirect("/");
    return;
  }

  req.session.destroy(() => {
    res.redirect("/login");
  });
});

app.get("/", requireAuth, async (req, res) => {
  const data = await loadData(req, res);
  if (data) {
    res.send(renderPullRequests(data));
  }
});

app.get("/repositories", (req, res) => res.redirect("/"));
app.get("/misc", (req, res) => res.redirect("/"));

app.get("/api/dashboard", requireAuth, async (req, res) => {
  try {
    const accessToken = getAccessToken(req);
    const availableOrgs = await getAccessibleOrgs(accessToken, configuredOrgs);
    const requestedOrg = String(req.query.org || "all");
    const selectedOrg = requestedOrg === "all"
      ? "all"
      : availableOrgs.includes(requestedOrg)
        ? requestedOrg
        : (configuredOrgs[0] || availableOrgs[0] || "all");
    const orgsToLoad = selectedOrg === "all" ? availableOrgs : [selectedOrg];
    const dashboards = await Promise.all(orgsToLoad.map((orgName) => getDashboardData(orgName, accessToken)));
    const data = combineDashboards(dashboards, selectedOrg);
    res.json({
      ...data,
      orgOptions: availableOrgs,
      viewer: authEnabled ? req.session?.githubAuth?.viewer || null : null,
      provider
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get("/api/pull-request-details", requireAuth, async (req, res) => {
  const repoFullName = req.query.repo;
  const pullNumber = Number(req.query.number);

  if (!repoFullName || !pullNumber) {
    res.status(400).json({ error: "Missing repo or number query parameter." });
    return;
  }

  try {
    const accessToken = getAccessToken(req);
    const data = await getPullRequestDetails(org, repoFullName, pullNumber, accessToken);
    res.json(data);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/pull-request-review", requireAuth, async (req, res) => {
  const { repo, number, action, body, comments } = req.body || {};
  const pullNumber = Number(number);
  const allowedActions = new Set(["APPROVE", "REQUEST_CHANGES", "COMMENT"]);
  const normalizedComments = Array.isArray(comments)
    ? comments
      .map((comment) => ({
        path: String(comment?.path || ""),
        position: Number(comment?.position),
        body: String(comment?.body || "").trim()
      }))
      .filter((comment) => comment.path && comment.body && Number.isFinite(comment.position) && comment.position > 0)
    : [];

  if (!repo || !pullNumber || !allowedActions.has(action)) {
    res.status(400).json({ error: "Invalid review request payload." });
    return;
  }

  if ((action === "REQUEST_CHANGES" || action === "COMMENT") && !String(body || "").trim() && normalizedComments.length === 0) {
    res.status(400).json({ error: "A comment is required for this review action." });
    return;
  }

  try {
    const accessToken = getAccessToken(req);
    const result = await submitPullRequestReview(
      repo,
      pullNumber,
      action,
      String(body || "").trim(),
      accessToken,
      normalizedComments
    );

    res.json({
      ok: true,
      review: result
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/pull-request-inline-comment", requireAuth, async (req, res) => {
  const { repo, number, body, commitId, path, position, line, side } = req.body || {};
  const pullNumber = Number(number);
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
    (!hasPosition && (!targetLine || !allowedSides.has(normalizedSide)))
  ) {
    res.status(400).json({ error: "Invalid inline comment payload." });
    return;
  }

  try {
    const accessToken = getAccessToken(req);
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

    res.json({
      ok: true,
      comment: result
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get("/healthz", (req, res) => {
  res.json({ ok: true });
});

app.get("/readyz", (req, res) => {
  res.json({ ok: true });
});

app.listen(port, () => {
  console.log(`octo-pane listening on http://localhost:${port}`);
});
