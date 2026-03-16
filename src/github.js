import "./env.js";
import { Octokit } from "@octokit/rest";
import { createHash } from "node:crypto";
import { context, SpanStatusCode, trace } from "@opentelemetry/api";
import { TtlCache } from "./cache.js";
import { recordGithubOperation } from "./metrics.js";
import { isValidPullNumber } from "./pull-number.js";
import { getActionAuthorization } from "./pull-request-auth.js";
import {
  fixtureViewer,
  getFixtureAccessibleOrgs,
  getFixtureDashboardData,
  getFixturePullRequestActivity,
  getFixturePullRequestDetails,
  getFixturePullRequestFiles,
  getFixturePullRequestSummary
} from "./test-fixtures.js";
import { isFixtureModeEnabled } from "./test-mode.js";

const DASHBOARD_TTL_MS = Number(process.env.CACHE_TTL_MS || 2 * 60 * 1000);
const DASHBOARD_CACHE_MAX_SIZE = Number(process.env.CACHE_MAX_SIZE || 1000);
const cache = new TtlCache(DASHBOARD_TTL_MS, DASHBOARD_CACHE_MAX_SIZE);
const GITHUB_MODE = (process.env.GITHUB_MODE || "ghec").toLowerCase();
const tracer = trace.getTracer("snapreview-github");

function defaultApiBaseUrl() {
  if (GITHUB_MODE === "ghes") {
    const webBaseUrl = process.env.GITHUB_WEB_BASE_URL;
    if (!webBaseUrl) {
      throw new Error("Missing GITHUB_WEB_BASE_URL environment variable for GHES mode.");
    }

    return `${webBaseUrl.replace(/\/$/, "")}/api/v3`;
  }

  return "https://api.github.com";
}

function createOctokit(authToken) {
  if (!authToken) {
    throw new Error("Missing GitHub access token.");
  }

  return new Octokit({
    auth: authToken,
    baseUrl: process.env.GITHUB_API_BASE_URL || defaultApiBaseUrl()
  });
}

function authScopeKey(authToken) {
  return createHash("sha256").update(authToken).digest("hex").slice(0, 16);
}

function daysBetween(isoString) {
  const diffMs = Date.now() - new Date(isoString).getTime();
  return Math.max(0, Math.floor(diffMs / 86_400_000));
}

function statusFromCombinedState(state) {
  switch (state) {
    case "success":
      return "passing";
    case "pending":
      return "pending";
    case "failure":
    case "error":
      return "failing";
    default:
      return "unknown";
  }
}

function checksStateFromConclusion(conclusion) {
  switch (conclusion) {
    case "success":
    case "neutral":
    case "skipped":
      return "passing";
    case "failure":
    case "timed_out":
    case "action_required":
    case "startup_failure":
    case "stale":
    case "cancelled":
      return "failing";
    default:
      return "pending";
  }
}

function summarizeChecks(combinedState, checkRuns) {
  if (checkRuns.length) {
    if (checkRuns.some((run) => run.status !== "completed")) {
      return "pending";
    }

    if (checkRuns.some((run) => checksStateFromConclusion(run.conclusion) === "failing")) {
      return "failing";
    }

    if (checkRuns.every((run) => checksStateFromConclusion(run.conclusion) === "passing")) {
      return "passing";
    }

    return "pending";
  }

  if (combinedState === "failure" || combinedState === "error") {
    return "failing";
  }

  if (combinedState === "pending") {
    return "pending";
  }

  return combinedState === "success" ? "passing" : "none";
}

async function getRequiredChecks(octokit, owner, repo, branch, cacheByBranch) {
  const cacheKey = `${owner}/${repo}:${branch}`;
  if (cacheByBranch.has(cacheKey)) {
    return cacheByBranch.get(cacheKey);
  }

  try {
    const protection = await octokit.repos.getBranchProtection({
      owner,
      repo,
      branch
    });

    const requiredChecks = protection.data.required_status_checks?.checks || [];
    const contexts = protection.data.required_status_checks?.contexts || [];
    const value = {
      count: Math.max(requiredChecks.length, contexts.length)
    };
    cacheByBranch.set(cacheKey, value);
    return value;
  } catch (error) {
    if (error.status === 404) {
      const value = { count: 0 };
      cacheByBranch.set(cacheKey, value);
      return value;
    }
    throw error;
  }
}

function summarizeReviewState(pull, reviews) {
  if (pull.draft) {
    return "draft";
  }

  const latestReviewByUser = new Map();
  for (const review of reviews) {
    const reviewer = review.user?.login;
    if (!reviewer) {
      continue;
    }
    latestReviewByUser.set(reviewer, review.state);
  }

  const latestStates = [...latestReviewByUser.values()];

  if (latestStates.includes("CHANGES_REQUESTED")) {
    return "changes requested";
  }

  if (latestStates.includes("APPROVED")) {
    return "approved";
  }

  const hasRequestedReviewers =
    pull.requested_reviewers.length > 0 || pull.requested_teams.length > 0;

  if (hasRequestedReviewers || latestStates.length === 0) {
    return "needs review";
  }

  return "needs review";
}

function isAssignedToViewer(pull, viewerLogin) {
  if (!viewerLogin) {
    return false;
  }

  return pull.requested_reviewers.some((reviewer) => reviewer?.login === viewerLogin);
}

async function paginate(octokit, method, params) {
  return octokit.paginate(method, params);
}

async function mapLimit(items, limit, mapper) {
  const results = new Array(items.length);
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < items.length) {
      const currentIndex = nextIndex;
      nextIndex += 1;
      results[currentIndex] = await mapper(items[currentIndex], currentIndex);
    }
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

async function listOrgRepos(octokit, org) {
  const repos = await paginate(octokit, octokit.repos.listForOrg, {
    org,
    type: "all",
    sort: "updated",
    per_page: 100
  });

  return repos
    .filter((repo) => !repo.disabled)
    .sort((left, right) => new Date(right.pushed_at) - new Date(left.pushed_at));
}

async function listOpenPrIssues(octokit, org) {
  return paginate(octokit, octokit.search.issuesAndPullRequests, {
    q: `is:pr is:open org:${org} archived:false`,
    sort: "updated",
    order: "desc",
    per_page: 100
  });
}

function summarizeLightweightPr(issue) {
  const owner = issue.repository_url.split("/").at(-2);
  const repo = issue.repository_url.split("/").at(-1);
  return {
    id: issue.id,
    repo,
    repoFullName: `${owner}/${repo}`,
    number: issue.number,
    title: issue.title,
    bodyPreview: issue.body || "",
    author: issue.user?.login || "unknown",
    authorAvatarUrl: issue.user?.avatar_url || "",
    url: issue.html_url,
    draft: false,
    createdAt: issue.created_at,
    updatedAt: issue.updated_at,
    ageDays: daysBetween(issue.created_at),
    idleDays: daysBetween(issue.updated_at),
    commentCount: issue.comments || 0
  };
}

function buildActionAuthorizationContext(pull, repoSettings, tokenScopes) {
  return {
    state: pull.data.state || "open",
    merged: Boolean(pull.data.merged),
    draft: Boolean(pull.data.draft),
    repoPrivate: Boolean(pull.data.base.repo?.private),
    mergeable: pull.data.mergeable,
    mergeableState: pull.data.mergeable_state || "unknown",
    viewerPermissions: repoSettings.viewerPermissions,
    preferredMergeMethod: repoSettings.preferredMergeMethod,
    tokenScopes
  };
}

async function getRepoHealth(octokit, repo) {
  const branch = await octokit.repos.getBranch({
    owner: repo.owner.login,
    repo: repo.name,
    branch: repo.default_branch
  });

  const ref = branch.data.commit.sha;
  const combined = await octokit.repos.getCombinedStatusForRef({
    owner: repo.owner.login,
    repo: repo.name,
    ref
  });

  return {
    branchCommitSha: ref,
    defaultBranchStatus: statusFromCombinedState(combined.data.state),
    defaultBranchStatusCount: combined.data.statuses.length
  };
}

async function getPrDetail(octokit, issue, branchProtectionCache) {
  const owner = issue.repository_url.split("/").at(-2);
  const repo = issue.repository_url.split("/").at(-1);
  const pull = await octokit.pulls.get({
    owner,
    repo,
    pull_number: issue.number
  });

  const [reviews, combinedStatus, checkRuns, requiredChecks] = await Promise.all([
    paginate(octokit, octokit.pulls.listReviews, {
      owner,
      repo,
      pull_number: issue.number,
      per_page: 100
    }),
    octokit.repos.getCombinedStatusForRef({
      owner,
      repo,
      ref: pull.data.head.sha
    }),
    octokit.checks.listForRef({
      owner,
      repo,
      ref: pull.data.head.sha,
      per_page: 100
    }),
    getRequiredChecks(
      octokit,
      owner,
      repo,
      pull.data.base.ref,
      branchProtectionCache
    )
  ]);

  const reviewState = summarizeReviewState(pull.data, reviews);
  let checksState = summarizeChecks(
    combinedStatus.data.state,
    checkRuns.data.check_runs
  );

  if (
    checksState === "pending" &&
    combinedStatus.data.total_count === 0 &&
    checkRuns.data.total_count === 0
  ) {
    checksState = requiredChecks.count > 0 ? "missing" : "none";
  }

  return {
    id: pull.data.id,
    repo,
    repoFullName: pull.data.base.repo.full_name,
    number: pull.data.number,
    title: pull.data.title,
    bodyPreview: pull.data.body || "",
    author: pull.data.user?.login || "unknown",
    authorAvatarUrl: pull.data.user?.avatar_url || "",
    url: pull.data.html_url,
    draft: pull.data.draft,
    createdAt: pull.data.created_at,
    updatedAt: pull.data.updated_at,
    ageDays: daysBetween(pull.data.created_at),
    idleDays: daysBetween(pull.data.updated_at),
    commentCount: (pull.data.comments || 0) + (pull.data.review_comments || 0),
    baseBranch: pull.data.base.ref,
    headBranch: pull.data.head.ref,
    reviewState,
    checksState,
    assignedToViewer: false,
    requiredChecksCount: requiredChecks.count,
    mergeableState: pull.data.mergeable_state || "unknown"
  };
}

async function getPullRequestMetadata(octokit, repoFullName, pullNumber, branchProtectionCache, viewerLogin) {
  const { owner, repo } = toOwnerRepo(repoFullName);
  const pull = await octokit.pulls.get({
    owner,
    repo,
    pull_number: pullNumber
  });

  const [reviews, combinedStatus, checkRuns, requiredChecks] = await Promise.all([
    paginate(octokit, octokit.pulls.listReviews, {
      owner,
      repo,
      pull_number: pullNumber,
      per_page: 100
    }),
    octokit.repos.getCombinedStatusForRef({
      owner,
      repo,
      ref: pull.data.head.sha
    }),
    octokit.checks.listForRef({
      owner,
      repo,
      ref: pull.data.head.sha,
      per_page: 100
    }),
    getRequiredChecks(octokit, owner, repo, pull.data.base.ref, branchProtectionCache)
  ]);

  const reviewState = summarizeReviewState(pull.data, reviews);
  let checksState = summarizeChecks(
    combinedStatus.data.state,
    checkRuns.data.check_runs
  );

  if (
    checksState === "pending" &&
    combinedStatus.data.total_count === 0 &&
    checkRuns.data.total_count === 0
  ) {
    checksState = requiredChecks.count > 0 ? "missing" : "none";
  }

  return {
    repoFullName,
    pullNumber,
    draft: pull.data.draft,
    reviewState,
    checksState,
    assignedToViewer: isAssignedToViewer(pull.data, viewerLogin)
  };
}

function buildOverview(repos, pullRequests) {
  const activeRepos = repos.filter((repo) => !repo.archived);
  const stalePrs = pullRequests.filter((pr) => pr.idleDays >= 3);
  const failingRepos = activeRepos.filter((repo) => repo.defaultBranchStatus === "failing");
  const inactiveRepos = activeRepos.filter((repo) => repo.daysSincePush >= 14);
  const healthyRepos = activeRepos.filter((repo) => repo.defaultBranchStatus === "passing");
  const recentActivity = activeRepos.filter((repo) => repo.daysSincePush <= 7);

  return {
    repoCount: repos.length,
    activeRepoCount: activeRepos.length,
    openPrCount: pullRequests.length,
    stalePrCount: stalePrs.length,
    failingRepoCount: failingRepos.length,
    inactiveRepoCount: inactiveRepos.length,
    healthyRepoCount: healthyRepos.length,
    recentActivityCount: recentActivity.length
  };
}

async function observeGithubOperation(operation, attributes, fn) {
  const span = tracer.startSpan(`github.${operation}`, {
    attributes: {
      "github.operation": operation,
      ...attributes
    }
  });
  const startedAt = process.hrtime.bigint();

  try {
    const result = await context.with(trace.setSpan(context.active(), span), fn);
    const durationSeconds = Number(process.hrtime.bigint() - startedAt) / 1_000_000_000;
    span.setStatus({ code: SpanStatusCode.OK });
    recordGithubOperation(operation, "success", durationSeconds);
    return result;
  } catch (error) {
    const durationSeconds = Number(process.hrtime.bigint() - startedAt) / 1_000_000_000;
    span.recordException(error);
    span.setStatus({
      code: SpanStatusCode.ERROR,
      message: error.message
    });
    recordGithubOperation(operation, "failure", durationSeconds);
    throw error;
  } finally {
    span.end();
  }
}

export async function getDashboardData(org, authToken, options = {}) {
  if (isFixtureModeEnabled()) {
    return getFixtureDashboardData(org);
  }
  return observeGithubOperation("get_dashboard_data", { "github.org": org }, async () => {
    const includeAdvancedMetadata = Boolean(options.includeAdvancedMetadata);
    const cacheKey = `dashboard:${org}:${includeAdvancedMetadata ? "advanced" : "light"}:${authScopeKey(authToken)}`;
    const cached = cache.get(cacheKey);
    if (cached) {
      return cached;
    }

    const octokit = createOctokit(authToken);
    const openPrIssues = await listOpenPrIssues(octokit, org);
    let pullRequests = openPrIssues.map(summarizeLightweightPr);

    if (includeAdvancedMetadata && pullRequests.length) {
      const metadata = await getPullRequestMetadataBatch(
        pullRequests.map((pr) => ({
          repoFullName: pr.repoFullName,
          pullNumber: pr.number
        })),
        authToken
      );
      const metadataByKey = new Map(
        metadata.map((item) => [`${item.repoFullName}#${item.pullNumber}`, item])
      );
      pullRequests = pullRequests.map((pr) => ({
        ...pr,
        ...metadataByKey.get(`${pr.repoFullName}#${pr.number}`)
      }));
    }

    const data = {
      org,
      generatedAt: new Date().toISOString(),
      overview: buildOverview([], pullRequests),
      pullRequests: pullRequests.sort((left, right) => right.idleDays - left.idleDays),
      repos: []
    };

    cache.set(cacheKey, data);
    return data;
  });
}

function toOwnerRepo(fullName) {
  const [owner, repo] = fullName.split("/");
  return { owner, repo };
}

function summarizeFile(file) {
  return {
    filename: file.filename,
    status: file.status,
    additions: file.additions,
    deletions: file.deletions,
    changes: file.changes,
    patch: file.patch || ""
  };
}

function summarizeInlineComment(comment) {
  return {
    id: comment.id,
    path: comment.path,
    position: comment.position || null,
    line: comment.line || null,
    side: comment.side || null,
    body: comment.body || "",
    createdAt: comment.created_at || null,
    url: comment.html_url || "",
    author: comment.user?.login || "unknown",
    authorAvatarUrl: comment.user?.avatar_url || ""
  };
}

const REVIEW_COMMENT_SIDES = new Set(["LEFT", "RIGHT"]);

export function normalizeReviewDraftComments(comments = []) {
  if (!Array.isArray(comments)) {
    return [];
  }

  return comments
    .map((comment) => {
      const path = String(comment?.path || "");
      const body = String(comment?.body || "").trim();
      const position = Number(comment?.position);
      const line = Number(comment?.line);
      const side = String(comment?.side || "").toUpperCase();

      if (!path || !body) {
        return null;
      }

      if (Number.isFinite(position) && position > 0) {
        return {
          path,
          position,
          body
        };
      }

      if (isValidPullNumber(line) && REVIEW_COMMENT_SIDES.has(side)) {
        return {
          path,
          line,
          side,
          body
        };
      }

      return null;
    })
    .filter(Boolean);
}

export function serializeReviewDraftComment(comment) {
  if (!comment || !comment.path || !comment.body) {
    return null;
  }

  if (Number.isFinite(comment.position) && comment.position > 0) {
    return {
      path: comment.path,
      position: comment.position,
      body: comment.body
    };
  }

  if (isValidPullNumber(comment.line) && REVIEW_COMMENT_SIDES.has(String(comment.side || "").toUpperCase())) {
    return {
      path: comment.path,
      line: comment.line,
      side: String(comment.side).toUpperCase(),
      body: comment.body
    };
  }

  return null;
}

function summarizeReview(review) {
  return {
    id: review.id,
    state: (review.state || "").toUpperCase(),
    body: review.body || "",
    submittedAt: review.submitted_at || review.created_at || null,
    author: review.user?.login || "unknown",
    authorAvatarUrl: review.user?.avatar_url || ""
  };
}

function summarizeCommit(commit) {
  return {
    sha: commit.sha,
    shortSha: commit.sha.slice(0, 7),
    message: commit.commit?.message || "",
    createdAt: commit.commit?.author?.date || commit.commit?.committer?.date || null,
    author: commit.author?.login || commit.commit?.author?.name || "unknown",
    authorAvatarUrl: commit.author?.avatar_url || ""
  };
}

function summarizeViewerPermissions(permissions = {}) {
  const canWrite = Boolean(permissions.push || permissions.maintain || permissions.admin);
  return {
    pull: Boolean(permissions.pull),
    triage: Boolean(permissions.triage),
    push: Boolean(permissions.push),
    maintain: Boolean(permissions.maintain),
    admin: Boolean(permissions.admin),
    canWrite
  };
}

export function summarizeRepoMergeMethods(repo = {}) {
  const availableMergeMethods = [];

  if (repo.allow_squash_merge) {
    availableMergeMethods.push("squash");
  }

  if (repo.allow_merge_commit) {
    availableMergeMethods.push("merge");
  }

  if (repo.allow_rebase_merge) {
    availableMergeMethods.push("rebase");
  }

  return {
    availableMergeMethods,
    preferredMergeMethod: availableMergeMethods[0] || null
  };
}

async function getViewerPermissions(octokit, owner, repo) {
  const response = await octokit.repos.get({
    owner,
    repo
  });

  return {
    viewerPermissions: summarizeViewerPermissions(response.data?.permissions),
    ...summarizeRepoMergeMethods(response.data || {})
  };
}

function summarizeTokenScopes(headers = {}) {
  return String(headers["x-oauth-scopes"] || headers["X-OAuth-Scopes"] || "")
    .split(",")
    .map((scope) => scope.trim())
    .filter(Boolean);
}

export async function getPullRequestSummary(org, repoFullName, pullNumber, authToken, options = {}) {
  if (isFixtureModeEnabled()) {
    return getFixturePullRequestSummary(org, repoFullName, pullNumber);
  }
  return observeGithubOperation(
    "get_pull_request_summary",
    {
      "github.org": org,
      "github.repo_full_name": repoFullName,
      "github.pull_number": pullNumber
    },
    async () => {
      const cacheKey = `pr-summary:${org}:${repoFullName}:${pullNumber}:${authScopeKey(authToken)}`;
      const useCache = !options?.fresh;
      const cached = useCache ? cache.get(cacheKey) : null;
      if (cached) {
        return cached;
      }

      const octokit = createOctokit(authToken);
      const { owner, repo } = toOwnerRepo(repoFullName);
      const pull = await octokit.pulls.get({
        owner,
        repo,
        pull_number: pullNumber
      });

      const branchProtectionCache = new Map();
      const [reviews, combinedStatus, checkRuns, requiredChecks, repoSettings] = await Promise.all([
        paginate(octokit, octokit.pulls.listReviews, {
          owner,
          repo,
          pull_number: pullNumber,
          per_page: 100
        }),
        octokit.repos.getCombinedStatusForRef({
          owner,
          repo,
          ref: pull.data.head.sha
        }).catch(() => null),
        octokit.checks.listForRef({
          owner,
          repo,
          ref: pull.data.head.sha,
          per_page: 100
        }).catch(() => null),
        getRequiredChecks(octokit, owner, repo, pull.data.base.ref, branchProtectionCache).catch(() => ({ count: 0 })),
        getViewerPermissions(octokit, owner, repo)
      ]);

      const reviewState = summarizeReviewState(pull.data, reviews);
      const tokenScopes = summarizeTokenScopes(pull.headers);
      let checksState = combinedStatus && checkRuns
        ? summarizeChecks(combinedStatus.data.state, checkRuns.data.check_runs)
        : "none";

      if (
        combinedStatus &&
        checkRuns &&
        checksState === "pending" &&
        combinedStatus.data.total_count === 0 &&
        checkRuns.data.total_count === 0
      ) {
        checksState = requiredChecks.count > 0 ? "missing" : "none";
      }

      const data = {
        repoFullName,
        pullNumber,
        commitId: pull.data.head.sha,
        state: pull.data.state || "open",
        merged: Boolean(pull.data.merged),
        title: pull.data.title,
        url: pull.data.html_url,
        draft: pull.data.draft,
        author: pull.data.user?.login || "unknown",
        body: pull.data.body || "",
        additions: pull.data.additions || 0,
        deletions: pull.data.deletions || 0,
        createdAt: pull.data.created_at,
        updatedAt: pull.data.updated_at,
        commentCount: (pull.data.comments || 0) + (pull.data.review_comments || 0),
        baseBranch: pull.data.base.ref,
        headBranch: pull.data.head.ref,
        reviewState,
        checksState,
        mergeable: pull.data.mergeable,
        mergeableState: pull.data.mergeable_state || "unknown",
        viewerPermissions: repoSettings.viewerPermissions,
        availableMergeMethods: repoSettings.availableMergeMethods,
        preferredMergeMethod: repoSettings.preferredMergeMethod,
        actionAuthorization: getActionAuthorization(buildActionAuthorizationContext(pull, repoSettings, tokenScopes)),
        changedFiles: pull.data.changed_files || 0,
        summaryLoaded: true,
        filesLoaded: false,
        activityLoaded: false
      };

      cache.set(cacheKey, data);
      return data;
    }
  );
}

export async function getPullRequestFiles(org, repoFullName, pullNumber, authToken, options = {}) {
  if (isFixtureModeEnabled()) {
    return getFixturePullRequestFiles(org, repoFullName, pullNumber);
  }
  return observeGithubOperation(
    "get_pull_request_files",
    {
      "github.org": org,
      "github.repo_full_name": repoFullName,
      "github.pull_number": pullNumber
    },
    async () => {
      const cacheKey = `pr-files:${org}:${repoFullName}:${pullNumber}:${authScopeKey(authToken)}`;
      const useCache = !options?.fresh;
      const cached = useCache ? cache.get(cacheKey) : null;
      if (cached) {
        return cached;
      }

      const octokit = createOctokit(authToken);
      const { owner, repo } = toOwnerRepo(repoFullName);
      const [pull, files] = await Promise.all([
        octokit.pulls.get({
          owner,
          repo,
          pull_number: pullNumber
        }),
        paginate(octokit, octokit.pulls.listFiles, {
          owner,
          repo,
          pull_number: pullNumber,
          per_page: 100
        })
      ]);

      const data = {
        repoFullName,
        pullNumber,
        commitId: pull.data.head.sha,
        changedFiles: pull.data.changed_files || files.length,
        files: files.slice(0, 25).map(summarizeFile),
        truncatedFiles: files.length > 25,
        filesLoaded: true
      };

      cache.set(cacheKey, data);
      return data;
    }
  );
}

export async function getPullRequestActivity(org, repoFullName, pullNumber, authToken, options = {}) {
  if (isFixtureModeEnabled()) {
    return getFixturePullRequestActivity(org, repoFullName, pullNumber);
  }
  return observeGithubOperation(
    "get_pull_request_activity",
    {
      "github.org": org,
      "github.repo_full_name": repoFullName,
      "github.pull_number": pullNumber
    },
    async () => {
      const cacheKey = `pr-activity:${org}:${repoFullName}:${pullNumber}:${authScopeKey(authToken)}`;
      const useCache = !options?.fresh;
      const cached = useCache ? cache.get(cacheKey) : null;
      if (cached) {
        return cached;
      }

      const octokit = createOctokit(authToken);
      const { owner, repo } = toOwnerRepo(repoFullName);
      const [reviewComments, reviews, commits] = await Promise.all([
        paginate(octokit, octokit.pulls.listReviewComments, {
          owner,
          repo,
          pull_number: pullNumber,
          per_page: 100
        }),
        paginate(octokit, octokit.pulls.listReviews, {
          owner,
          repo,
          pull_number: pullNumber,
          per_page: 100
        }),
        paginate(octokit, octokit.pulls.listCommits, {
          owner,
          repo,
          pull_number: pullNumber,
          per_page: 100
        })
      ]);

      const data = {
        repoFullName,
        pullNumber,
        commits: commits.map(summarizeCommit),
        reviews: reviews
          .filter((review) => review.state !== "PENDING")
          .map(summarizeReview),
        inlineComments: reviewComments.map(summarizeInlineComment),
        activityLoaded: true
      };

      cache.set(cacheKey, data);
      return data;
    }
  );
}

export async function getPullRequestDetails(org, repoFullName, pullNumber, authToken, options = {}) {
  if (isFixtureModeEnabled()) {
    return getFixturePullRequestDetails(org, repoFullName, pullNumber);
  }
  return observeGithubOperation(
    "get_pull_request_details",
    {
      "github.org": org,
      "github.repo_full_name": repoFullName,
      "github.pull_number": pullNumber
    },
    async () => {
      const cacheKey = `pr:${org}:${repoFullName}:${pullNumber}:${authScopeKey(authToken)}`;
      const useCache = !options?.fresh;
      const cached = useCache ? cache.get(cacheKey) : null;
      if (cached) {
        return cached;
      }

      const octokit = createOctokit(authToken);
      const { owner, repo } = toOwnerRepo(repoFullName);
      const pull = await octokit.pulls.get({
        owner,
        repo,
        pull_number: pullNumber
      });

      const branchProtectionCache = new Map();
      const [files, reviewComments, reviews, commits, combinedStatus, checkRuns, requiredChecks, repoSettings] = await Promise.all([
        paginate(octokit, octokit.pulls.listFiles, {
          owner,
          repo,
          pull_number: pullNumber,
          per_page: 100
        }),
        paginate(octokit, octokit.pulls.listReviewComments, {
          owner,
          repo,
          pull_number: pullNumber,
          per_page: 100
        }),
        paginate(octokit, octokit.pulls.listReviews, {
          owner,
          repo,
          pull_number: pullNumber,
          per_page: 100
        }),
        paginate(octokit, octokit.pulls.listCommits, {
          owner,
          repo,
          pull_number: pullNumber,
          per_page: 100
        }),
        octokit.repos.getCombinedStatusForRef({
          owner,
          repo,
          ref: pull.data.head.sha
        }).catch(() => null),
        octokit.checks.listForRef({
          owner,
          repo,
          ref: pull.data.head.sha,
          per_page: 100
        }).catch(() => null),
        getRequiredChecks(octokit, owner, repo, pull.data.base.ref, branchProtectionCache).catch(() => ({ count: 0 })),
        getViewerPermissions(octokit, owner, repo)
      ]);

      const reviewState = summarizeReviewState(pull.data, reviews);
      const tokenScopes = summarizeTokenScopes(pull.headers);
      let checksState = combinedStatus && checkRuns
        ? summarizeChecks(combinedStatus.data.state, checkRuns.data.check_runs)
        : "none";

      if (
        combinedStatus &&
        checkRuns &&
        checksState === "pending" &&
        combinedStatus.data.total_count === 0 &&
        checkRuns.data.total_count === 0
      ) {
        checksState = requiredChecks.count > 0 ? "missing" : "none";
      }

      const data = {
        repoFullName,
        pullNumber,
        commitId: pull.data.head.sha,
        state: pull.data.state || "open",
        merged: Boolean(pull.data.merged),
        title: pull.data.title,
        url: pull.data.html_url,
        draft: pull.data.draft,
        author: pull.data.user?.login || "unknown",
        body: pull.data.body || "",
        additions: pull.data.additions || 0,
        deletions: pull.data.deletions || 0,
        createdAt: pull.data.created_at,
        updatedAt: pull.data.updated_at,
        commentCount: (pull.data.comments || 0) + (pull.data.review_comments || 0),
        baseBranch: pull.data.base.ref,
        headBranch: pull.data.head.ref,
        reviewState,
        checksState,
        mergeable: pull.data.mergeable,
        mergeableState: pull.data.mergeable_state || "unknown",
        viewerPermissions: repoSettings.viewerPermissions,
        availableMergeMethods: repoSettings.availableMergeMethods,
        preferredMergeMethod: repoSettings.preferredMergeMethod,
        actionAuthorization: getActionAuthorization(buildActionAuthorizationContext(pull, repoSettings, tokenScopes)),
        changedFiles: pull.data.changed_files || files.length,
        files: files.slice(0, 25).map(summarizeFile),
        commits: commits.map(summarizeCommit),
        reviews: reviews
          .filter((review) => review.state !== "PENDING")
          .map(summarizeReview),
        inlineComments: reviewComments.map(summarizeInlineComment),
        truncatedFiles: files.length > 25
      };

      cache.set(cacheKey, data);
      return data;
    }
  );
}

export async function getPullRequestMetadataBatch(items, authToken) {
  return observeGithubOperation("get_pull_request_metadata_batch", {}, async () => {
    const normalizedItems = Array.isArray(items)
      ? items
        .map((item) => ({
          repoFullName: String(item?.repoFullName || ""),
          pullNumber: Number(item?.pullNumber)
        }))
        .filter((item) => item.repoFullName && isValidPullNumber(item.pullNumber))
      : [];

    if (!normalizedItems.length) {
      return [];
    }

    const octokit = createOctokit(authToken);
    const branchProtectionCache = new Map();
    const viewer = await getAuthenticatedViewer(authToken);

    return mapLimit(normalizedItems, 5, (item) =>
      getPullRequestMetadata(octokit, item.repoFullName, item.pullNumber, branchProtectionCache, viewer.login)
    );
  });
}

export async function getPullRequestWriteContext(repoFullName, pullNumber, authToken) {
  return observeGithubOperation(
    "get_pull_request_write_context",
    {
      "github.repo_full_name": repoFullName,
      "github.pull_number": pullNumber
    },
    async () => {
      const octokit = createOctokit(authToken);
      const { owner, repo } = toOwnerRepo(repoFullName);
      const [response, repoSettings] = await Promise.all([
        octokit.pulls.get({
          owner,
          repo,
          pull_number: pullNumber
        }),
        getViewerPermissions(octokit, owner, repo)
      ]);

      const tokenScopes = summarizeTokenScopes(response.headers);

      return {
        repoFullName,
        pullNumber,
        state: response.data.state || "open",
        merged: Boolean(response.data.merged),
        draft: Boolean(response.data.draft),
        author: response.data.user?.login || "unknown",
        repoPrivate: Boolean(response.data.base.repo?.private),
        mergeable: response.data.mergeable,
        mergeableState: response.data.mergeable_state || "unknown",
        viewerPermissions: repoSettings.viewerPermissions,
        availableMergeMethods: repoSettings.availableMergeMethods,
        preferredMergeMethod: repoSettings.preferredMergeMethod,
        tokenScopes,
        actionAuthorization: getActionAuthorization(buildActionAuthorizationContext(response, repoSettings, tokenScopes))
      };
    }
  );
}

export function getGithubProviderConfig() {
  const apiBaseUrl = process.env.GITHUB_API_BASE_URL || defaultApiBaseUrl();
  const webBaseUrl = process.env.GITHUB_WEB_BASE_URL || (GITHUB_MODE === "ghes" ? null : "https://github.com");

  return {
    mode: GITHUB_MODE,
    apiBaseUrl,
    webBaseUrl
  };
}

export async function getAuthenticatedViewer(authToken) {
  if (isFixtureModeEnabled()) {
    return fixtureViewer();
  }
  return observeGithubOperation("get_authenticated_viewer", {}, async () => {
    const octokit = createOctokit(authToken);
    const response = await octokit.users.getAuthenticated();

    return {
      login: response.data.login,
      avatarUrl: response.data.avatar_url || "",
      profileUrl: response.data.html_url || ""
    };
  });
}

export async function submitPullRequestReview(repoFullName, pullNumber, event, body, authToken, comments = []) {
  return observeGithubOperation(
    "submit_pull_request_review",
    {
      "github.repo_full_name": repoFullName,
      "github.pull_number": pullNumber,
      "github.review_event": event
    },
    async () => {
      const octokit = createOctokit(authToken);
      const { owner, repo } = toOwnerRepo(repoFullName);

      const response = await octokit.pulls.createReview({
        owner,
        repo,
        pull_number: pullNumber,
        event,
        body: body || undefined,
        comments: comments.length
          ? comments.map(serializeReviewDraftComment).filter(Boolean)
          : undefined
      });

      return {
        id: response.data.id,
        state: response.data.state,
        htmlUrl: response.data.html_url || "",
        submittedAt: response.data.submitted_at || null
      };
    }
  );
}

export async function mergePullRequest(repoFullName, pullNumber, authToken, mergeMethod) {
  return observeGithubOperation(
    "merge_pull_request",
    {
      "github.repo_full_name": repoFullName,
      "github.pull_number": pullNumber
    },
    async () => {
      const octokit = createOctokit(authToken);
      const { owner, repo } = toOwnerRepo(repoFullName);
      const [, repoResponse] = await Promise.all([
        octokit.pulls.get({
          owner,
          repo,
          pull_number: pullNumber
        }),
        octokit.repos.get({
          owner,
          repo
        })
      ]);

      const repoMergeMethods = summarizeRepoMergeMethods(repoResponse.data || {});
      const requestedMergeMethod = mergeMethod ? String(mergeMethod).toLowerCase() : null;
      const selectedMergeMethod = requestedMergeMethod && repoMergeMethods.availableMergeMethods.includes(requestedMergeMethod)
        ? requestedMergeMethod
        : repoMergeMethods.preferredMergeMethod;

      if (!selectedMergeMethod) {
        const error = new Error("No supported merge methods are enabled for this repository.");
        error.status = 409;
        throw error;
      }

      const response = await octokit.pulls.merge({
        owner,
        repo,
        pull_number: pullNumber,
        merge_method: selectedMergeMethod
      });

      return {
        merged: Boolean(response.data.merged),
        message: response.data.message || "",
        sha: response.data.sha || "",
        mergeMethod: selectedMergeMethod
      };
    }
  );
}

export async function closePullRequest(repoFullName, pullNumber, authToken) {
  return observeGithubOperation(
    "close_pull_request",
    {
      "github.repo_full_name": repoFullName,
      "github.pull_number": pullNumber
    },
    async () => {
      const octokit = createOctokit(authToken);
      const { owner, repo } = toOwnerRepo(repoFullName);

      const response = await octokit.pulls.update({
        owner,
        repo,
        pull_number: pullNumber,
        state: "closed"
      });

      return {
        state: response.data.state || "closed",
        merged: Boolean(response.data.merged)
      };
    }
  );
}

export async function updatePullRequestBranch(repoFullName, pullNumber, authToken, expectedHeadSha = null) {
  return observeGithubOperation(
    "update_pull_request_branch",
    {
      "github.repo_full_name": repoFullName,
      "github.pull_number": pullNumber
    },
    async () => {
      const octokit = createOctokit(authToken);
      const { owner, repo } = toOwnerRepo(repoFullName);
      const normalizedExpectedHeadSha = /^[0-9a-f]{40}$/i.test(String(expectedHeadSha || ""))
        ? String(expectedHeadSha)
        : undefined;

      const response = await octokit.pulls.updateBranch({
        owner,
        repo,
        pull_number: pullNumber,
        expected_head_sha: normalizedExpectedHeadSha
      });

      return {
        message: response.data?.message || "Branch update requested."
      };
    }
  );
}

export async function submitInlinePullRequestComment(
  repoFullName,
  pullNumber,
  {
    body,
    commitId,
    path,
    position,
    line,
    side
  },
  authToken
) {
  return observeGithubOperation(
    "submit_inline_pull_request_comment",
    {
      "github.repo_full_name": repoFullName,
      "github.pull_number": pullNumber,
      "github.path": path
    },
    async () => {
      const octokit = createOctokit(authToken);
      const { owner, repo } = toOwnerRepo(repoFullName);

      const params = {
        owner,
        repo,
        pull_number: pullNumber,
        body,
        commit_id: commitId,
        path
      };

      if (position) {
        params.position = position;
      } else {
        params.line = line;
        params.side = side;
      }

      const response = await octokit.pulls.createReviewComment(params);

      return {
        id: response.data.id,
        htmlUrl: response.data.html_url || "",
        path: response.data.path,
        position: response.data.position || position || null,
        line: response.data.line || line,
        side: response.data.side || side,
        body: response.data.body || body,
        createdAt: response.data.created_at || new Date().toISOString(),
        author: response.data.user?.login || "you",
        authorAvatarUrl: response.data.user?.avatar_url || ""
      };
    }
  );
}

export async function getAccessibleOrgs(authToken, configuredOrgs = []) {
  if (isFixtureModeEnabled()) {
    return getFixtureAccessibleOrgs(configuredOrgs);
  }
  return observeGithubOperation("get_accessible_orgs", {}, async () => {
    const dedupedConfigured = [...new Set(configuredOrgs.filter(Boolean))];

    try {
      const octokit = createOctokit(authToken);
      const orgs = await paginate(octokit, octokit.orgs.listForAuthenticatedUser, {
        per_page: 100
      });

      const logins = orgs.map((org) => org.login);
      return [...new Set([...dedupedConfigured, ...logins])].sort((left, right) =>
        left.localeCompare(right)
      );
    } catch (error) {
      return dedupedConfigured;
    }
  });
}
