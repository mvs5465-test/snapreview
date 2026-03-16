const generatedAt = "2026-03-16T12:00:00.000Z";

const pullRequests = [
  {
    id: 1001,
    repo: "te-dev-portal",
    repoFullName: "Solutions-Center/te-dev-portal",
    number: 349,
    title: "feat: add MCP server for catalog and marketplace queries",
    bodyPreview: "Adds the MCP server integration and catalog query support.",
    author: "Herbert-Edward",
    authorAvatarUrl: "",
    url: "https://github.example.test/Solutions-Center/te-dev-portal/pull/349",
    draft: false,
    createdAt: "2026-03-12T14:00:00.000Z",
    updatedAt: "2026-03-14T10:00:00.000Z",
    ageDays: 4,
    idleDays: 2,
    commentCount: 8,
    reviewState: "needs review",
    checksState: "passing",
    assignedToViewer: true
  },
  {
    id: 1002,
    repo: "cdk-core-constructs",
    repoFullName: "Solutions-Center/cdk-core-constructs",
    number: 454,
    title: "chore(deps): upgrade dependencies",
    bodyPreview: "Dependency refresh across core packages.",
    author: "Schwartz-Matthew2",
    authorAvatarUrl: "",
    url: "https://github.example.test/Solutions-Center/cdk-core-constructs/pull/454",
    draft: false,
    createdAt: "2026-03-11T09:30:00.000Z",
    updatedAt: "2026-03-16T09:00:00.000Z",
    ageDays: 5,
    idleDays: 0,
    commentCount: 2,
    reviewState: "approved",
    checksState: "passing",
    assignedToViewer: false
  },
  {
    id: 1003,
    repo: "trusted-environments-saas-dev",
    repoFullName: "Solutions-Center/trusted-environments-saas-dev",
    number: 101,
    title: "fix: stabilize cluster permission sync",
    bodyPreview: "Tightens permission sync behavior for cluster controllers.",
    author: "te-bot",
    authorAvatarUrl: "",
    url: "https://github.example.test/Solutions-Center/trusted-environments-saas-dev/pull/101",
    draft: false,
    createdAt: "2026-03-10T08:00:00.000Z",
    updatedAt: "2026-03-15T16:15:00.000Z",
    ageDays: 6,
    idleDays: 1,
    commentCount: 5,
    reviewState: "changes requested",
    checksState: "pending",
    assignedToViewer: false
  }
];

const filesByPr = {
  "Solutions-Center/te-dev-portal#349": [
    {
      filename: "catalog/query-server.ts",
      status: "modified",
      additions: 48,
      deletions: 8,
      changes: 56,
      patch: "@@ -12,6 +12,11 @@ export function buildServer() {\n+  const marketplaceClient = createMarketplaceClient();\n+  const catalogClient = createCatalogClient();\n+\n+  server.registerTool(\"catalog.search\", async (input) => {\n+    return catalogClient.search(input);\n+  });\n }\n"
    },
    {
      filename: "marketplace/index.ts",
      status: "modified",
      additions: 17,
      deletions: 3,
      changes: 20,
      patch: "@@ -3,4 +3,8 @@ export async function searchMarketplace(query) {\n-  return [];\n+  return fetchMarketplaceResults(query);\n }\n"
    }
  ],
  "Solutions-Center/cdk-core-constructs#454": [
    {
      filename: "package.json",
      status: "modified",
      additions: 6,
      deletions: 6,
      changes: 12,
      patch: "@@ -12,7 +12,7 @@\n-    \"typescript\": \"5.5.4\",\n+    \"typescript\": \"5.6.2\",\n"
    }
  ],
  "Solutions-Center/trusted-environments-saas-dev#101": [
    {
      filename: "controllers/sync.ts",
      status: "modified",
      additions: 24,
      deletions: 9,
      changes: 33,
      patch: "@@ -40,7 +40,13 @@ export async function reconcilePermissions() {\n-  await syncTeamPermissions();\n+  await syncTeamPermissions({\n+    includeInherited: true,\n+    timeoutMs: 5000\n+  });\n }\n"
    }
  ]
};

const activityByPr = {
  "Solutions-Center/te-dev-portal#349": {
    reviews: [
      {
        id: 1,
        state: "COMMENTED",
        body: "Need another pass on the marketplace search shape.",
        submittedAt: "2026-03-14T09:00:00.000Z",
        author: "api-reviewer",
        authorAvatarUrl: ""
      }
    ],
    inlineComments: [
      {
        id: 11,
        path: "catalog/query-server.ts",
        position: 5,
        line: 15,
        side: "RIGHT",
        body: "Can this be shared with the marketplace handler?",
        createdAt: "2026-03-14T09:10:00.000Z",
        url: "https://github.example.test/comment/11",
        author: "api-reviewer",
        authorAvatarUrl: ""
      }
    ],
    commits: [
      {
        sha: "1111111111111111111111111111111111111111",
        shortSha: "1111111",
        message: "feat: add MCP server for catalog and marketplace queries",
        createdAt: "2026-03-14T08:45:00.000Z",
        author: "Herbert-Edward",
        authorAvatarUrl: ""
      }
    ]
  },
  "Solutions-Center/cdk-core-constructs#454": {
    reviews: [],
    inlineComments: [],
    commits: [
      {
        sha: "2222222222222222222222222222222222222222",
        shortSha: "2222222",
        message: "chore(deps): upgrade dependencies",
        createdAt: "2026-03-16T08:30:00.000Z",
        author: "Schwartz-Matthew2",
        authorAvatarUrl: ""
      }
    ]
  },
  "Solutions-Center/trusted-environments-saas-dev#101": {
    reviews: [
      {
        id: 2,
        state: "CHANGES_REQUESTED",
        body: "Need to make the timeout configurable before merging.",
        submittedAt: "2026-03-15T17:20:00.000Z",
        author: "platform-reviewer",
        authorAvatarUrl: ""
      }
    ],
    inlineComments: [],
    commits: [
      {
        sha: "3333333333333333333333333333333333333333",
        shortSha: "3333333",
        message: "fix: stabilize cluster permission sync",
        createdAt: "2026-03-15T16:00:00.000Z",
        author: "te-bot",
        authorAvatarUrl: ""
      }
    ]
  }
};

const summaryOverrides = {
  "Solutions-Center/te-dev-portal#349": {
    body: [
      "## Summary",
      "",
      "Adds the MCP server entrypoints for catalog and marketplace queries.",
      "",
      "## Changes",
      "- wires catalog search",
      "- wires marketplace search",
      "- registers new tool contracts",
      "- updates server bootstrap",
      "- adds docs",
      "- expands integration coverage",
      "- keeps existing auth behavior"
    ].join("\n"),
    mergeable: false,
    mergeableState: "blocked",
    viewerPermissions: { pull: true, triage: true, push: true, maintain: false, admin: false, canWrite: true },
    availableMergeMethods: ["squash"],
    preferredMergeMethod: "squash",
    actionAuthorization: {
      merge: { visible: true, enabled: false, adminOnly: true },
      update: { visible: false, enabled: false },
      close: { visible: true, enabled: true }
    }
  },
  "Solutions-Center/cdk-core-constructs#454": {
    body: "Dependency refresh across construct libraries.",
    mergeable: true,
    mergeableState: "clean",
    viewerPermissions: { pull: true, triage: true, push: true, maintain: false, admin: false, canWrite: true },
    availableMergeMethods: ["squash", "merge"],
    preferredMergeMethod: "squash",
    actionAuthorization: {
      merge: { visible: true, enabled: true, adminOnly: false },
      update: { visible: false, enabled: false },
      close: { visible: true, enabled: true }
    }
  },
  "Solutions-Center/trusted-environments-saas-dev#101": {
    body: "Stabilizes reconciliation timing around cluster permission sync.",
    mergeable: false,
    mergeableState: "behind",
    viewerPermissions: { pull: true, triage: true, push: true, maintain: false, admin: false, canWrite: true },
    availableMergeMethods: ["squash"],
    preferredMergeMethod: "squash",
    actionAuthorization: {
      merge: { visible: true, enabled: false, adminOnly: false },
      update: { visible: true, enabled: true },
      close: { visible: true, enabled: true }
    }
  }
};

function key(repoFullName, pullNumber) {
  return `${repoFullName}#${pullNumber}`;
}

function requirePull(repoFullName, pullNumber) {
  const pull = pullRequests.find((item) => item.repoFullName === repoFullName && item.number === Number(pullNumber));
  if (!pull) {
    const error = new Error(`Fixture pull request not found: ${repoFullName}#${pullNumber}`);
    error.status = 404;
    throw error;
  }
  return pull;
}

function baseSummary(repoFullName, pullNumber) {
  const pull = requirePull(repoFullName, pullNumber);
  const override = summaryOverrides[key(repoFullName, pullNumber)] || {};
  const files = filesByPr[key(repoFullName, pullNumber)] || [];

  return {
    repoFullName,
    pullNumber,
    commitId: `${pull.number}`.padStart(40, String(pull.number).slice(-1) || "0"),
    state: "open",
    merged: false,
    title: pull.title,
    url: pull.url,
    draft: pull.draft,
    author: pull.author,
    body: override.body || pull.bodyPreview,
    additions: files.reduce((total, file) => total + file.additions, 0),
    deletions: files.reduce((total, file) => total + file.deletions, 0),
    createdAt: pull.createdAt,
    updatedAt: pull.updatedAt,
    commentCount: pull.commentCount,
    baseBranch: "main",
    headBranch: `branch-${pull.number}`,
    reviewState: pull.reviewState,
    checksState: pull.checksState,
    mergeable: override.mergeable ?? true,
    mergeableState: override.mergeableState || "clean",
    viewerPermissions: override.viewerPermissions,
    availableMergeMethods: override.availableMergeMethods || ["squash"],
    preferredMergeMethod: override.preferredMergeMethod || "squash",
    actionAuthorization: override.actionAuthorization,
    changedFiles: files.length,
    summaryLoaded: true,
    filesLoaded: false,
    activityLoaded: false
  };
}

export function fixtureViewer() {
  return {
    login: "snapreview-fixture",
    avatarUrl: "",
    profileUrl: "#"
  };
}

export function getFixtureAccessibleOrgs(configuredOrgs = []) {
  return [...new Set([...configuredOrgs.filter(Boolean), "Solutions-Center"])];
}

export function getFixtureDashboardData(org) {
  return {
    org,
    generatedAt,
    overview: {
      repoCount: 3,
      activeRepoCount: 3,
      openPrCount: pullRequests.length,
      stalePrCount: pullRequests.filter((pr) => pr.idleDays >= 3).length,
      failingRepoCount: 0,
      inactiveRepoCount: 0,
      healthyRepoCount: pullRequests.filter((pr) => pr.checksState === "passing").length,
      recentActivityCount: 3
    },
    pullRequests: [...pullRequests],
    repos: []
  };
}

export function getFixturePullRequestSummary(org, repoFullName, pullNumber) {
  return { ...baseSummary(repoFullName, pullNumber) };
}

export function getFixturePullRequestFiles(org, repoFullName, pullNumber) {
  const pull = requirePull(repoFullName, pullNumber);
  const files = filesByPr[key(repoFullName, pullNumber)] || [];

  return {
    repoFullName,
    pullNumber,
    commitId: `${pull.number}`.padStart(40, String(pull.number).slice(-1) || "0"),
    changedFiles: files.length,
    files,
    truncatedFiles: false,
    filesLoaded: true
  };
}

export function getFixturePullRequestActivity(org, repoFullName, pullNumber) {
  const activity = activityByPr[key(repoFullName, pullNumber)] || { reviews: [], inlineComments: [], commits: [] };

  return {
    repoFullName,
    pullNumber,
    ...activity,
    activityLoaded: true
  };
}

export function getFixturePullRequestDetails(org, repoFullName, pullNumber) {
  return {
    ...getFixturePullRequestSummary(org, repoFullName, pullNumber),
    ...getFixturePullRequestFiles(org, repoFullName, pullNumber),
    ...getFixturePullRequestActivity(org, repoFullName, pullNumber)
  };
}
