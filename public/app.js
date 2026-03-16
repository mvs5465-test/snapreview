(function () {
  function fallbackEscapeHtml(value) {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  }

  let renderSyntaxHighlightedLine = (code) => ({
    language: null,
    html: fallbackEscapeHtml(code || "")
  });
  let buildPullRequestActionPayload = (details, action) => ({
    repo: details.repoFullName,
    number: details.pullNumber,
    mergeMethod: action === "merge" ? details.preferredMergeMethod || null : undefined,
    expectedHeadSha: action === "update" ? details.commitId || null : undefined
  });
  let resolveSelectedKey = (pullRequests, selectedKey) => {
    if (!pullRequests.length || !selectedKey) {
      return null;
    }

    const visibleKeys = new Set(pullRequests.map((pr) => `${pr.repoFullName}#${pr.number}`));
    if (visibleKeys.has(selectedKey)) {
      return selectedKey;
    }

    return `${pullRequests[0].repoFullName}#${pullRequests[0].number}`;
  };
  let resolveAuthRecoveryLocation = (response, data = null) => {
    const loginUrl = typeof data?.loginUrl === "string" ? data.loginUrl : "";
    if (response?.status === 401 && loginUrl) {
      return loginUrl;
    }

    if (response?.redirected && /\/login(?:[/?#]|$)/.test(String(response.url || ""))) {
      return response.url;
    }

    return null;
  };

  import("/syntax-highlight.js")
    .then((module) => {
      if (typeof module.renderSyntaxHighlightedLine === "function") {
        renderSyntaxHighlightedLine = module.renderSyntaxHighlightedLine;
      }
    })
    .catch(() => {
      // Keep the diff preview functional even if the syntax helper fails to load.
    });
  import("/pull-request-action-payload.js")
    .then((module) => {
      if (typeof module.buildPullRequestActionPayload === "function") {
        buildPullRequestActionPayload = module.buildPullRequestActionPayload;
      }
    })
    .catch(() => {
      // Keep the action workflow functional even if the payload helper fails to load.
    });

  import("/workflow-recovery.js")
    .then((module) => {
      if (typeof module.resolveSelectedKey === "function") {
        resolveSelectedKey = module.resolveSelectedKey;
      }
      if (typeof module.resolveAuthRecoveryLocation === "function") {
        resolveAuthRecoveryLocation = module.resolveAuthRecoveryLocation;
      }
    })
    .catch(() => {
      // Keep the workflow usable even if the recovery helper fails to load.
    });

  const page = document.body.dataset.page;
  if (page !== "pull-requests") {
    return;
  }

  const initialDataNode = document.getElementById("initial-dashboard-data");
  const listNode = document.querySelector("[data-pr-list]");
  const workspaceNode = document.querySelector("[data-workspace]");
  const queueStripNode = document.querySelector("[data-queue-strip]");
  const queueControlsNode = document.querySelector("[data-queue-controls]");
  const queueBodyNode = document.querySelector("[data-queue-body]");
  const queueFooterNode = document.querySelector("[data-queue-footer]");
  const refreshSelectNode = document.querySelector("[data-refresh-select]");
  const refreshNowNode = document.querySelector("[data-refresh-now]");
  const refreshMenuToggleNode = document.querySelector("[data-refresh-menu-toggle]");
  const refreshMenuNode = document.querySelector("[data-refresh-menu]");
  const includeAdvancedMetadataNode = document.querySelector("[data-include-advanced-metadata]");
  const autoRefreshStateNode = document.querySelector("[data-auto-refresh-state]");
  const lastRefreshedNode = document.querySelector("[data-last-refreshed]");
  const refreshStatusNode = document.querySelector("[data-refresh-status]");
  const refreshStatusTextNode = document.querySelector("[data-refresh-status-text]");
  const searchNode = document.querySelector("[data-filter-search]");
  const filterMenuToggleNode = document.querySelector("[data-filter-menu-toggle]");
  const filterMenuNode = document.querySelector("[data-filter-menu]");
  const orgOptionsNode = document.querySelector("[data-filter-org-options]");
  const advancedFilterHelperNode = document.querySelector("[data-advanced-filter-helper]");
  const resultsMetaNode = document.querySelector("[data-results-meta]");

  if (!initialDataNode || !listNode || !workspaceNode) {
    return;
  }

  const QUEUE_PAGE_SIZE = 25;
  const ADVANCED_METADATA_BATCH_SIZE = 10;

  const iconSvg = {
    open: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13Zm0 1.5a5 5 0 1 1 0 10A5 5 0 0 1 8 3Z"></path><path d="M8 4.75a.75.75 0 0 1 .75.75v2.75h2.75a.75.75 0 0 1 0 1.5H8a.75.75 0 0 1-.75-.75V5.5A.75.75 0 0 1 8 4.75Z"></path></svg>',
    approved: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13.78 4.22a.75.75 0 0 1 0 1.06l-6.25 6.25a.75.75 0 0 1-1.06 0L2.22 7.28a.75.75 0 1 1 1.06-1.06L7 9.94l5.72-5.72a.75.75 0 0 1 1.06 0Z"></path></svg>',
    changes: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.72 3.72a.75.75 0 0 1 1.06 0L8 6.94l3.22-3.22a.75.75 0 1 1 1.06 1.06L9.06 8l3.22 3.22a.75.75 0 1 1-1.06 1.06L8 9.06l-3.22 3.22a.75.75 0 1 1-1.06-1.06L6.94 8 3.72 4.78a.75.75 0 0 1 0-1.06Z"></path></svg>',
    draft: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 1.75A1.75 1.75 0 0 1 4.25 0h7.5A1.75 1.75 0 0 1 13.5 1.75v12.5A1.75 1.75 0 0 1 11.75 16h-7.5A1.75 1.75 0 0 1 2.5 14.25V1.75Zm1.75-.25a.25.25 0 0 0-.25.25v12.5c0 .138.112.25.25.25h7.5a.25.25 0 0 0 .25-.25V1.75a.25.25 0 0 0-.25-.25h-7.5Z"></path><path d="M5.75 4.75a.75.75 0 0 1 .75-.75h3a.75.75 0 0 1 0 1.5h-3a.75.75 0 0 1-.75-.75Zm0 3.5A.75.75 0 0 1 6.5 7.5h3a.75.75 0 0 1 0 1.5h-3a.75.75 0 0 1-.75-.75Zm.75 2.75a.75.75 0 0 0 0 1.5h1.5a.75.75 0 0 0 0-1.5H6.5Z"></path></svg>',
    attention: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8.75 3.5a.75.75 0 0 0-1.5 0v4.75a.75.75 0 0 0 1.5 0V3.5Z"></path><path d="M8 10.75a1.125 1.125 0 1 0 0 2.25 1.125 1.125 0 0 0 0-2.25Z"></path></svg>',
    review: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.75 2A1.75 1.75 0 0 0 0 3.75v6.5C0 11.216.784 12 1.75 12H4.5v3.25a.75.75 0 0 0 1.238.57L9.8 12h4.45A1.75 1.75 0 0 0 16 10.25v-6.5A1.75 1.75 0 0 0 14.25 2H1.75Zm0 1.5h12.5a.25.25 0 0 1 .25.25v6.5a.25.25 0 0 1-.25.25H9.5a.75.75 0 0 0-.52.21L6 13.44V11.25a.75.75 0 0 0-.75-.75h-3.5a.25.25 0 0 1-.25-.25v-6.5a.25.25 0 0 1 .25-.25Z"></path></svg>',
    checks: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 0a5.5 5.5 0 0 0-5.236 7.178c.11.354.034.74-.166 1.05L1.13 10.64a1.75 1.75 0 0 0 1.48 2.69h1.741a.75.75 0 0 1 .62.328l1.246 1.869A1.75 1.75 0 0 0 9.136 15h1.364A5.5 5.5 0 0 0 8 0Zm3.28 6.28-3.25 3.25a.75.75 0 0 1-1.06 0L5.22 7.78a.75.75 0 0 1 1.06-1.06L7.5 7.94l2.72-2.72a.75.75 0 0 1 1.06 1.06Z"></path></svg>',
    dot: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="4.5"></circle></svg>',
    comment: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.75 2A1.75 1.75 0 0 0 0 3.75v6.5C0 11.216.784 12 1.75 12H4.5v3.25a.75.75 0 0 0 1.238.57L9.8 12h4.45A1.75 1.75 0 0 0 16 10.25v-6.5A1.75 1.75 0 0 0 14.25 2H1.75Z"></path></svg>',
    clock: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM3 8a5 5 0 1 1 5 5 5 5 0 0 1-5-5Zm5.75-2.5a.75.75 0 0 0-1.5 0v2.69l-1.72 1.72a.75.75 0 1 0 1.06 1.06l1.94-1.94a.75.75 0 0 0 .22-.53V5.5Z"></path></svg>',
    code: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M9.78 3.22a.75.75 0 0 1 1.06 0l4.25 4.25a.75.75 0 0 1 0 1.06l-4.25 4.25a.75.75 0 1 1-1.06-1.06L13.47 8 9.78 4.28a.75.75 0 0 1 0-1.06Zm-3.56 0a.75.75 0 0 1 0 1.06L2.53 8l3.69 3.72a.75.75 0 1 1-1.06 1.06L.91 8.53a.75.75 0 0 1 0-1.06l4.25-4.25a.75.75 0 0 1 1.06 0Z"></path></svg>'
    ,
    external: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10.5 1a.75.75 0 0 0 0 1.5h1.94L7.22 7.72a.75.75 0 1 0 1.06 1.06l5.22-5.22V5.5a.75.75 0 0 0 1.5 0V1.75A.75.75 0 0 0 14.25 1H10.5Z"></path><path d="M3.75 2A1.75 1.75 0 0 0 2 3.75v8.5C2 13.216 2.784 14 3.75 14h8.5A1.75 1.75 0 0 0 14 12.25V8.5a.75.75 0 0 0-1.5 0v3.75a.25.25 0 0 1-.25.25h-8.5a.25.25 0 0 1-.25-.25v-8.5a.25.25 0 0 1 .25-.25H7.5A.75.75 0 0 0 7.5 2h-3.75Z"></path></svg>'
    ,
    close: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.72 3.72a.75.75 0 0 1 1.06 0L8 6.94l3.22-3.22a.75.75 0 1 1 1.06 1.06L9.06 8l3.22 3.22a.75.75 0 1 1-1.06 1.06L8 9.06l-3.22 3.22a.75.75 0 1 1-1.06-1.06L6.94 8 3.72 4.78a.75.75 0 0 1 0-1.06Z"></path></svg>'
  };

  const state = {
    dashboard: JSON.parse(initialDataNode.textContent),
    selectedKey: null,
    detailsCache: new Map(),
    detailRequests: new Map(),
    activeFileByPr: new Map(),
    activeConversationByPr: new Map(),
    activeWorkspaceTabByPr: new Map(),
    collapsedFiles: new Set(),
    expandedLargeFiles: new Set(),
    prActionState: new Map(),
    reviewPanelOpen: false,
    closeConfirmOpen: false,
    adminMergeConfirmOpen: false,
    queueMode: "compact",
    queueVisibleCount: QUEUE_PAGE_SIZE,
    pendingReviews: new Map(),
    refreshInFlight: false,
    advancedFiltersLoading: false,
    advancedFiltersError: "",
    advancedFiltersScheduled: false,
    refreshTelemetry: {
      state: "success",
      at: JSON.parse(initialDataNode.textContent).generatedAt,
      durationMs: null,
      message: "Refresh ok"
    },
    includeAdvancedMetadata: false,
    filters: {
      search: "",
      orgs: new Set(),
      review: new Set(["needs review"]),
      checks: new Set(["passing", "pending", "failing", "missing"]),
      assignedToMe: true,
      sort: "last-activity"
    },
    clientPerformance: {
      loadId: (globalThis.crypto?.randomUUID?.() || `load-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`).replace(/[^a-zA-Z0-9_-]/g, ""),
      sentMilestones: new Set(),
      workspaceShellShown: false
    }
  };

  state.filters.orgs = new Set(state.dashboard.orgOptions || []);

  const REFRESH_STORAGE_KEY = "snapreview-auto-refresh-seconds";
  const MIN_REFRESH_SECONDS = 30;
  let refreshTimer = null;
  let refreshTelemetryTimer = null;
  let workspaceDialogReturnSelector = null;

  function escapeHtml(value) {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  }

  function focusableElements(container) {
    if (!container) {
      return [];
    }

    return [...container.querySelectorAll([
      "a[href]",
      "button:not([disabled])",
      "input:not([disabled])",
      "select:not([disabled])",
      "textarea:not([disabled])",
      "[tabindex]:not([tabindex='-1'])"
    ].join(","))].filter((node) => !node.hidden && node.getAttribute("aria-hidden") !== "true");
  }

  function focusFirstElement(container) {
    const firstNode = focusableElements(container)[0];
    if (firstNode) {
      firstNode.focus();
      return;
    }

    container?.focus();
  }

  function focusLastElement(container) {
    const nodes = focusableElements(container);
    const lastNode = nodes[nodes.length - 1];
    if (lastNode) {
      lastNode.focus();
      return;
    }

    container?.focus();
  }

  function restoreWorkspaceDialogFocus() {
    if (!workspaceDialogReturnSelector) {
      return;
    }

    const selector = workspaceDialogReturnSelector;
    requestAnimationFrame(() => {
      document.querySelector(selector)?.focus();
    });
  }

  function closeReviewPanel({ restoreFocus = false } = {}) {
    if (!state.reviewPanelOpen) {
      return;
    }

    state.reviewPanelOpen = false;
    renderWorkspace();
    if (restoreFocus) {
      restoreWorkspaceDialogFocus();
    }
  }

  function closeCloseConfirm({ restoreFocus = false } = {}) {
    if (!state.closeConfirmOpen) {
      return;
    }

    state.closeConfirmOpen = false;
    renderWorkspace();
    if (restoreFocus) {
      restoreWorkspaceDialogFocus();
    }
  }

  function closeAdminMergeConfirm({ restoreFocus = false } = {}) {
    if (!state.adminMergeConfirmOpen) {
      return;
    }

    state.adminMergeConfirmOpen = false;
    renderWorkspace();
    if (restoreFocus) {
      restoreWorkspaceDialogFocus();
    }
  }

  function activeWorkspaceDialogNode() {
    if (state.adminMergeConfirmOpen) {
      return workspaceNode.querySelector("[data-admin-merge-confirm-dialog]");
    }

    if (state.closeConfirmOpen) {
      return workspaceNode.querySelector("[data-close-confirm-dialog]");
    }

    if (state.reviewPanelOpen) {
      return workspaceNode.querySelector("[data-review-dialog]");
    }

    return null;
  }

  function closeActiveWorkspaceDialog({ restoreFocus = false } = {}) {
    if (state.adminMergeConfirmOpen) {
      closeAdminMergeConfirm({ restoreFocus });
      return true;
    }

    if (state.closeConfirmOpen) {
      closeCloseConfirm({ restoreFocus });
      return true;
    }

    if (state.reviewPanelOpen) {
      closeReviewPanel({ restoreFocus });
      return true;
    }

    return false;
  }

  function focusWorkspaceDialog() {
    requestAnimationFrame(() => {
      const dialogNode = activeWorkspaceDialogNode();
      const preferredNode = dialogNode?.querySelector("[data-dialog-initial-focus]");
      if (preferredNode) {
        preferredNode.focus();
        return;
      }

      focusFirstElement(dialogNode);
    });
  }

  function openFilterMenu() {
    if (!filterMenuNode || !filterMenuToggleNode) {
      return;
    }

    if (refreshMenuNode && !refreshMenuNode.hidden) {
      closeRefreshMenu();
    }

    filterMenuToggleNode.setAttribute("aria-expanded", "true");
    filterMenuNode.hidden = false;
    requestAnimationFrame(() => {
      focusFirstElement(filterMenuNode);
    });
  }

  function closeFilterMenu({ restoreFocus = false } = {}) {
    if (!filterMenuNode || !filterMenuToggleNode) {
      return;
    }

    filterMenuNode.hidden = true;
    filterMenuToggleNode.setAttribute("aria-expanded", "false");
    if (restoreFocus) {
      requestAnimationFrame(() => {
        filterMenuToggleNode.focus();
      });
    }
  }

  function openRefreshMenu() {
    if (!refreshMenuNode || !refreshMenuToggleNode) {
      return;
    }

    if (filterMenuNode && !filterMenuNode.hidden) {
      closeFilterMenu();
    }

    refreshMenuToggleNode.setAttribute("aria-expanded", "true");
    refreshMenuNode.hidden = false;
    requestAnimationFrame(() => {
      focusFirstElement(refreshMenuNode);
    });
  }

  function closeRefreshMenu({ restoreFocus = false } = {}) {
    if (!refreshMenuNode || !refreshMenuToggleNode) {
      return;
    }

    refreshMenuNode.hidden = true;
    refreshMenuToggleNode.setAttribute("aria-expanded", "false");
    if (restoreFocus) {
      requestAnimationFrame(() => {
        refreshMenuToggleNode.focus();
      });
    }
  }

  function reportClientPerformanceMilestone(milestone, durationMs, metadata = null) {
    if (!milestone || state.clientPerformance.sentMilestones.has(milestone)) {
      return;
    }
    if (!Number.isFinite(durationMs) || durationMs < 0) {
      return;
    }

    state.clientPerformance.sentMilestones.add(milestone);

    fetch("/api/client-performance", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(state.dashboard.csrfToken ? { "X-CSRF-Token": state.dashboard.csrfToken } : {})
      },
      credentials: "same-origin",
      body: JSON.stringify({
        loadId: state.clientPerformance.loadId,
        milestone,
        durationMs: Math.round(durationMs),
        ...(metadata ? { metadata } : {})
      })
    }).catch(() => {
      // Client performance telemetry should never affect the review flow.
    });
  }

  function summarizeDetailsPerformance(details) {
    if (!details) {
      return null;
    }

    return {
      fileCount: Array.isArray(details.files) ? details.files.length : 0,
      conversationCount: conversationItems(details).length,
      patchLineCount: Array.isArray(details.files)
        ? details.files.reduce((total, file) => total + (file.patch ? String(file.patch).split("\n").length : 0), 0)
        : 0
    };
  }

  function reportNavigationPerformanceMilestones() {
    const navigationEntry = performance.getEntriesByType("navigation")[0];
    if (navigationEntry) {
      reportClientPerformanceMilestone("dom_interactive", navigationEntry.domInteractive);
      reportClientPerformanceMilestone("dom_content_loaded", navigationEntry.domContentLoadedEventEnd);
      if (navigationEntry.loadEventEnd > 0) {
        reportClientPerformanceMilestone("window_load", navigationEntry.loadEventEnd);
        return;
      }
    }

    const sendLoadTiming = () => reportClientPerformanceMilestone("window_load", performance.now());
    if (document.readyState === "complete") {
      sendLoadTiming();
      return;
    }
    window.addEventListener("load", sendLoadTiming, { once: true });
  }

  function safeExternalUrl(value, fallback = "#") {
    if (!value) {
      return fallback;
    }

    try {
      const parsed = new URL(String(value), window.location.origin);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        return parsed.toString();
      }
    } catch {
      return fallback;
    }

    return fallback;
  }

  function csrfHeaders(extraHeaders = {}) {
    return {
      ...extraHeaders,
      ...(state.dashboard.csrfToken ? { "X-CSRF-Token": state.dashboard.csrfToken } : {})
    };
  }

  function readRefreshStorageValue() {
    return localStorage.getItem(REFRESH_STORAGE_KEY) || "off";
  }

  function humanizeStatus(status) {
    return status
      .split(" ")
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" ");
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
      case "pending":
      case "missing":
        return "badge warning";
      case "draft":
        return "badge pending";
      case "none":
        return "badge muted";
      default:
        return "badge neutral";
    }
  }

  function badgeIcon(status) {
    switch (status) {
      case "approved":
      case "passing":
        return iconSvg.approved;
      case "changes requested":
      case "failing":
        return iconSvg.changes;
      case "needs review":
        return iconSvg.attention;
      case "pending":
      case "missing":
        return iconSvg.dot;
      case "draft":
        return iconSvg.draft;
      default:
        return iconSvg.open;
    }
  }

  function lifecycleIcon(stateName, draft = false) {
    if (draft) {
      return { icon: iconSvg.draft, label: "Draft", tone: "muted" };
    }

    switch (stateName) {
      case "merged":
        return { icon: iconSvg.approved, label: "Merged", tone: "passing" };
      case "closed":
        return { icon: iconSvg.changes, label: "Closed", tone: "failing" };
      default:
        return { icon: iconSvg.open, label: "Open", tone: "open" };
    }
  }

  function reviewIcon(reviewState) {
    switch (reviewState) {
      case "approved":
        return { icon: iconSvg.approved, label: "Approved", tone: "passing" };
      case "changes requested":
        return { icon: iconSvg.changes, label: "Changes requested", tone: "failing" };
      default:
        return { icon: iconSvg.attention, label: "Needs review", tone: "warning" };
    }
  }

  function checksIcon(checksState) {
    switch (checksState) {
      case "passing":
        return { icon: iconSvg.approved, label: "Checks passing", tone: "passing" };
      case "failing":
        return { icon: iconSvg.changes, label: "Checks failing", tone: "failing" };
      case "pending":
        return { icon: iconSvg.dot, label: "Checks pending", tone: "warning" };
      case "missing":
        return { icon: iconSvg.dot, label: "Required checks missing", tone: "warning" };
      case "none":
        return { icon: iconSvg.code, label: "No checks", tone: "neutral" };
      default:
        return { icon: iconSvg.code, label: "Checks unknown", tone: "neutral" };
    }
  }

  function renderStateIcon(item) {
    return `<span class="queue-state-icon tone-${item.tone}" title="${escapeHtml(item.label)}" aria-label="${escapeHtml(item.label)}"><span class="octicon">${item.icon}</span></span>`;
  }

  function renderStateBadge(item) {
    const badgeTone = item.tone === "neutral" ? "neutral" : item.tone;
    return `<span class="status-badge ${badgeTone}"><span class="octicon">${item.icon}</span>${escapeHtml(item.label)}</span>`;
  }

  function formatRelativeDays(days) {
    if (days === 0) return "today";
    if (days === 1) return "1 day ago";
    return `${days} days ago`;
  }

  function formatLastActivity(isoString, days) {
    return `${formatRelativeDays(days)} · ${new Date(isoString).toLocaleDateString()}`;
  }

  function formatRelativeUpdateAge(isoString) {
    if (!isoString) {
      return "just now";
    }

    const diffSeconds = Math.max(1, Math.round((Date.now() - new Date(isoString).getTime()) / 1000));
    if (diffSeconds < 60) {
      return "just now";
    }
    if (diffSeconds >= 3600) {
      const hours = Math.round(diffSeconds / 3600);
      return `${hours} hr${hours === 1 ? "" : "s"} ago`;
    }
    if (diffSeconds >= 60) {
      const minutes = Math.round(diffSeconds / 60);
      return `${minutes} min${minutes === 1 ? "" : "s"} ago`;
    }
    return "just now";
  }

  function mergeButtonConfig(details) {
    const authorization = details.actionAuthorization?.merge || {};
    const preferredMergeMethod = String(details.preferredMergeMethod || "");

    return {
      visible: Boolean(authorization.visible),
      enabled: Boolean(authorization.enabled) && Boolean(preferredMergeMethod),
      label: humanizeMergeMethod(preferredMergeMethod || "merge"),
      adminOnly: Boolean(authorization.adminOnly)
    };
  }

  function updateBranchButtonConfig(details) {
    const authorization = details.actionAuthorization?.update || {};
    return {
      visible: Boolean(authorization.visible),
      enabled: Boolean(authorization.enabled)
    };
  }

  function humanizeMergeMethod(method) {
    switch (String(method || "").toLowerCase()) {
      case "squash":
        return "Squash merge";
      case "rebase":
        return "Rebase merge";
      case "merge":
      default:
        return "Merge";
    }
  }

  function workspaceReadinessMessage(details, pr, mergeConfig) {
    if (details.mergeableState === "behind") {
      return {
        tone: "warning",
        message: "This branch is behind the base branch. Update it before merging."
      };
    }

    if (pr.reviewState === "needs review") {
      return {
        tone: "warning",
        message: "This pull request still needs review before it should be merged."
      };
    }

    if (pr.reviewState === "changes requested") {
      return {
        tone: "danger",
        message: "Reviewers have requested changes before this should be merged."
      };
    }

    if (pr.checksState === "missing") {
      return {
        tone: "warning",
        message: "Required checks have not reported yet."
      };
    }

    if (pr.checksState === "pending") {
      return {
        tone: "warning",
        message: "Checks are still running."
      };
    }

    if (pr.checksState === "failing") {
      return {
        tone: "danger",
        message: "Checks are failing."
      };
    }

    if (mergeConfig.adminOnly) {
      return {
        tone: "neutral",
        message: "This merge currently requires admin privileges."
      };
    }

    return null;
  }

  function closeButtonConfig(details) {
    const authorization = details.actionAuthorization?.close || {};
    return {
      visible: Boolean(authorization.visible),
      enabled: Boolean(authorization.enabled)
    };
  }

  function describeAutoRefreshState(value) {
    switch (value) {
      case "60":
        return "1 min";
      case "300":
        return "5 min";
      case "600":
        return "10 min";
      default:
        return "Off";
    }
  }

  function syncAutoRefreshStateUi(value) {
    if (!autoRefreshStateNode) {
      return;
    }

    autoRefreshStateNode.textContent = describeAutoRefreshState(value);
    autoRefreshStateNode.classList.toggle("is-off", value === "off");
    autoRefreshStateNode.classList.toggle("is-on", value !== "off");
  }

  function detailsKey(repoFullName, number) {
    return `${repoFullName}#${number}`;
  }

  function fileStateKey(repoFullName, number, filename) {
    return `${detailsKey(repoFullName, number)}:${filename}`;
  }

  function isLargeFile(file) {
    const patchLineCount = file.patch ? file.patch.split("\n").length : 0;
    return file.changes >= 300 || patchLineCount >= 220;
  }

  function isFileCollapsed(details, file) {
    const key = fileStateKey(details.repoFullName, details.pullNumber, file.filename);
    if (state.collapsedFiles.has(key)) {
      return true;
    }
    return isLargeFile(file) && !state.expandedLargeFiles.has(key);
  }

  function selectedPr() {
    const pullRequests = filteredPullRequests();
    return pullRequests.find((pr) => detailsKey(pr.repoFullName, pr.number) === state.selectedKey) || null;
  }

  function selectedDetails() {
    return state.selectedKey ? state.detailsCache.get(state.selectedKey) || null : null;
  }

  function requestCacheKey(kind, repoFullName, number) {
    return `${kind}:${detailsKey(repoFullName, number)}`;
  }

  function activeWorkspaceTab(repoFullName, number) {
    return state.activeWorkspaceTabByPr.get(detailsKey(repoFullName, number)) || "files";
  }

  function actionStateForPr(repoFullName, number) {
    return state.prActionState.get(detailsKey(repoFullName, number)) || {
      inFlight: false,
      message: "",
      tone: "neutral"
    };
  }

  function checkedFilterValues(name) {
    return [...document.querySelectorAll(`input[name="${name}"]:checked`)].map((input) => input.value);
  }

  function hasAdvancedMetadata(pr) {
    return typeof pr.reviewState === "string" && typeof pr.checksState === "string";
  }

  function defaultAdvancedReviewFilters() {
    return ["approved", "needs review", "changes requested", "draft"];
  }

  function defaultAdvancedChecksFilters() {
    return ["passing", "pending", "failing", "missing"];
  }

  function currentQueueMetadataStats() {
    const pullRequests = state.dashboard.pullRequests.filter((pr) => {
      const orgName = pr.repoFullName.split("/")[0];
      if (state.filters.orgs.size && !state.filters.orgs.has(orgName)) {
        return false;
      }

      const normalizedSearch = state.filters.search.trim().toLowerCase();
      if (!normalizedSearch) {
        return true;
      }

      const haystack = [
        pr.title,
        pr.bodyPreview || "",
        pr.author,
        pr.repo,
        pr.repoFullName,
        pr.baseBranch || "",
        pr.headBranch || ""
      ].join(" ").toLowerCase();

      return haystack.includes(normalizedSearch);
    });

    const missing = pullRequests.filter((pr) => !hasAdvancedMetadata(pr));
    const loaded = pullRequests.length - missing.length;
    return {
      total: pullRequests.length,
      loaded,
      missing,
      available: loaded > 0,
      ready: pullRequests.length > 0 && missing.length === 0
    };
  }

  function advancedMetadataBatchTargets(stats = currentQueueMetadataStats()) {
    if (!stats.total || !stats.missing.length) {
      return [];
    }

    const filtered = filteredPullRequests();
    const missingKeys = new Set(stats.missing.map((pr) => detailsKey(pr.repoFullName, pr.number)));
    const orderedCandidates = [];
    const seenKeys = new Set();

    const pushCandidate = (pr) => {
      if (!pr) {
        return;
      }
      const key = detailsKey(pr.repoFullName, pr.number);
      if (!missingKeys.has(key) || seenKeys.has(key)) {
        return;
      }
      seenKeys.add(key);
      orderedCandidates.push(pr);
    };

    if (state.queueMode === "compact") {
      const selectedIndex = state.selectedKey
        ? filtered.findIndex((pr) => detailsKey(pr.repoFullName, pr.number) === state.selectedKey)
        : 0;
      const currentIndex = selectedIndex >= 0 ? selectedIndex : 0;
      compactQueueWindow(filtered, currentIndex).forEach(({ pr }) => pushCandidate(pr));
    } else {
      filtered.slice(0, state.queueVisibleCount).forEach((pr) => pushCandidate(pr));
    }

    filtered.forEach((pr) => pushCandidate(pr));
    return orderedCandidates.slice(0, ADVANCED_METADATA_BATCH_SIZE);
  }

  function syncAdvancedFilterUi() {
    const stats = currentQueueMetadataStats();
    const batchTargets = advancedMetadataBatchTargets(stats);
    const enabled = stats.total > 0;
    document.querySelectorAll('input[name="filter-review"], input[name="filter-checks"], input[name="filter-assignment"]').forEach((input) => {
      input.disabled = !enabled;
    });

    if (advancedFilterHelperNode) {
      advancedFilterHelperNode.textContent = state.advancedFiltersError
        ? state.advancedFiltersError
        : state.advancedFiltersLoading
        ? `Loading advanced metadata for ${stats.loaded} of ${stats.total} pull requests. Refining results in the background...`
        : stats.total === 0
          ? "Advanced filters become available when the queue has results."
        : stats.ready
          ? `Advanced filters ready for ${stats.total} pull requests.`
          : state.filters.assignedToMe || state.filters.review.size !== defaultAdvancedReviewFilters().length || state.filters.checks.size !== defaultAdvancedChecksFilters().length
            ? `Advanced filters are loaded for ${stats.loaded} of ${stats.total} pull requests. Unloaded pull requests stay visible until their metadata is loaded.`
            : `Advanced metadata is loading for ${stats.loaded} of ${stats.total} pull requests. Filters are already available and results will refine as more metadata arrives.`;
    }
  }

  function renderOrgFilterOptions(orgOptions, selectedOrgs) {
    if (!orgOptionsNode) {
      return;
    }

    orgOptionsNode.innerHTML = orgOptions.map((orgName) => `
      <label class="filter-option">
        <input class="filter-option-input" type="checkbox" name="filter-org" value="${escapeHtml(orgName)}"${selectedOrgs.has(orgName) ? " checked" : ""} />
        <span class="filter-option-control" aria-hidden="true"></span>
        <span class="filter-option-label">${escapeHtml(orgName)}</span>
      </label>
    `).join("");
  }

  function updateFilterSummary() {
    if (!filterMenuToggleNode) {
      return;
    }

    const activeBits = [];
    if (state.filters.orgs.size !== (state.dashboard.orgOptions || []).length) activeBits.push(`${state.filters.orgs.size} orgs`);
    if (currentQueueMetadataStats().available && state.filters.review.size !== defaultAdvancedReviewFilters().length) activeBits.push(`${state.filters.review.size} review`);
    if (currentQueueMetadataStats().available && state.filters.checks.size !== defaultAdvancedChecksFilters().length) activeBits.push(`${state.filters.checks.size} checks`);
    if (currentQueueMetadataStats().available && state.filters.assignedToMe) activeBits.push("Assigned");
    if (state.filters.sort !== "last-activity") activeBits.push(`Sort: ${humanizeStatus(state.filters.sort.replaceAll("-", " "))}`);

    filterMenuToggleNode.textContent = activeBits.length
      ? `Filters · ${activeBits.length}`
      : "Filters";
  }

  function getPendingReview(repoFullName, number) {
    return state.pendingReviews.get(detailsKey(repoFullName, number)) || {
      active: false,
      comments: []
    };
  }

  function ensurePendingReview(repoFullName, number) {
    const key = detailsKey(repoFullName, number);
    if (!state.pendingReviews.has(key)) {
      state.pendingReviews.set(key, {
        active: false,
        comments: []
      });
    }
    return state.pendingReviews.get(key);
  }

  function resetPendingReview(repoFullName, number) {
    state.pendingReviews.delete(detailsKey(repoFullName, number));
  }

  function filteredPullRequests() {
    const normalizedSearch = state.filters.search.trim().toLowerCase();
    const advancedAvailable = currentQueueMetadataStats().available;

    const filtered = state.dashboard.pullRequests.filter((pr) => {
      const orgName = pr.repoFullName.split("/")[0];
      if (state.filters.orgs.size && !state.filters.orgs.has(orgName)) {
        return false;
      }
      if (advancedAvailable && hasAdvancedMetadata(pr)) {
        if (state.filters.review.size && !state.filters.review.has(pr.reviewState)) {
          return false;
        }
        if (state.filters.checks.size && !state.filters.checks.has(pr.checksState)) {
          return false;
        }
        if (state.filters.assignedToMe && !pr.assignedToViewer) {
          return false;
        }
      }
      if (!normalizedSearch) {
        return true;
      }

      const haystack = [
        pr.title,
        pr.bodyPreview || "",
        pr.author,
        pr.repo,
        pr.repoFullName,
        pr.baseBranch,
        pr.headBranch
      ].join(" ").toLowerCase();

      return haystack.includes(normalizedSearch);
    });

    filtered.sort((left, right) => {
      if (state.filters.sort === "newest") {
        return new Date(right.createdAt) - new Date(left.createdAt);
      }
      if (state.filters.sort === "repo") {
        return left.repo.localeCompare(right.repo) || new Date(right.updatedAt) - new Date(left.updatedAt);
      }
      return new Date(right.updatedAt) - new Date(left.updatedAt);
    });

    return filtered;
  }

  function firstVisiblePullRequest() {
    return filteredPullRequests()[0] || null;
  }

  function syncSelectedPullRequest() {
    const pullRequests = filteredPullRequests();
    state.selectedKey = resolveSelectedKey(pullRequests, state.selectedKey);
  }

  async function readApiResponse(response) {
    const contentType = String(response.headers.get("content-type") || "");
    const data = contentType.includes("application/json") ? await response.json() : null;
    const loginUrl = resolveAuthRecoveryLocation(response, data);
    if (loginUrl) {
      window.location.assign(loginUrl);
      throw new Error((data && data.error) || "Authentication required.");
    }

    return data;
  }

  function renderQueueItem(pr) {
    const key = detailsKey(pr.repoFullName, pr.number);
    const selected = key === state.selectedKey;
    const orgName = pr.repoFullName.split("/")[0];
    const lifecycle = lifecycleIcon("open", pr.draft);
    const stateIcons = [renderStateIcon(lifecycle)];

    if (pr.reviewState) {
      stateIcons.push(renderStateIcon(reviewIcon(pr.reviewState)));
    }
    if (pr.checksState) {
      stateIcons.push(renderStateIcon(checksIcon(pr.checksState)));
    }

    return `<button class="queue-item${selected ? " selected" : ""}" type="button" data-select-pr data-repo-full-name="${escapeHtml(pr.repoFullName)}" data-pr-number="${pr.number}" data-pr-key="${escapeHtml(key)}" aria-pressed="${selected ? "true" : "false"}">
      <div class="queue-item-top">
        <span class="queue-item-repo">${escapeHtml(pr.repo)} <span class="queue-item-number">#${pr.number}</span></span>
        <span class="queue-state-cluster">
          ${stateIcons.join("")}
        </span>
      </div>
      <div class="queue-item-title">${escapeHtml(pr.title)}</div>
      <div class="queue-item-subtle">
        <span>${escapeHtml(orgName)}</span>
        <span>${escapeHtml(pr.author)}</span>
        <span>${pr.commentCount}c</span>
        <span>${escapeHtml(formatRelativeDays(pr.idleDays))}</span>
      </div>
    </button>`;
  }

  function renderQueueLoadMoreItem(remaining) {
    const loadCount = Math.min(QUEUE_PAGE_SIZE, remaining);
    return `<button class="queue-item queue-item-load-more" type="button" data-queue-load-more>
      <span class="queue-item-load-more-label">More</span>
      <span class="queue-item-load-more-title">Load ${loadCount} more</span>
      <span class="queue-item-load-more-copy">${remaining} pull requests remain in this queue.</span>
    </button>`;
  }

  function renderCompactQueueItem(pr, label, selected = false) {
    if (!pr) {
      return `<div class="queue-compact-slot empty">
        <span class="queue-compact-label">${escapeHtml(label)}</span>
        <span class="queue-compact-title">None</span>
      </div>`;
    }

    const lifecycle = lifecycleIcon("open", pr.draft);
    const stateIcons = [renderStateIcon(lifecycle)];
    if (pr.reviewState) {
      stateIcons.push(renderStateIcon(reviewIcon(pr.reviewState)));
    }
    if (pr.checksState) {
      stateIcons.push(renderStateIcon(checksIcon(pr.checksState)));
    }

    return `<button class="queue-compact-slot${selected ? " selected" : ""}" type="button" data-select-pr data-repo-full-name="${escapeHtml(pr.repoFullName)}" data-pr-number="${pr.number}" data-pr-key="${escapeHtml(detailsKey(pr.repoFullName, pr.number))}">
      <div class="queue-compact-top">
        <span class="queue-compact-label">${escapeHtml(label)}</span>
        <span class="queue-state-cluster">
          ${stateIcons.join("")}
        </span>
      </div>
      <span class="queue-compact-title">${escapeHtml(pr.title)}</span>
      <span class="queue-compact-meta">${escapeHtml(pr.repo)} #${pr.number}</span>
    </button>`;
  }

  function compactQueueLabel(index, currentIndex) {
    if (index === currentIndex) {
      return "Current";
    }
    if (index === currentIndex - 1) {
      return "Previous";
    }
    if (index < currentIndex - 1) {
      return "Earlier";
    }
    if (index === currentIndex + 1) {
      return "Next";
    }
    return "Later";
  }

  function compactQueueWindow(pullRequests, currentIndex) {
    const windowStart = Math.min(
      Math.max(currentIndex - 1, 0),
      Math.max(pullRequests.length - 3, 0)
    );

    return pullRequests
      .slice(windowStart, windowStart + 3)
      .map((pr, offset) => ({
        pr,
        absoluteIndex: windowStart + offset
      }));
  }

  function renderCompactQueue(pullRequests) {
    if (!pullRequests.length) {
      return '<div class="empty-state"><h3>No pull requests match these filters.</h3><p>Try widening the queue filters or picking another org.</p></div>';
    }

    const selectedIndex = state.selectedKey
      ? pullRequests.findIndex((pr) => detailsKey(pr.repoFullName, pr.number) === state.selectedKey)
      : 0;
    const currentIndex = selectedIndex >= 0 ? selectedIndex : 0;
    const visibleItems = compactQueueWindow(pullRequests, currentIndex)
      .map(({ pr, absoluteIndex }) => {
        const key = detailsKey(pr.repoFullName, pr.number);
        return {
          pr,
          label: compactQueueLabel(absoluteIndex, currentIndex),
          selected: Boolean(state.selectedKey) && key === state.selectedKey
        };
      });

    return `<div class="queue-compact-bar">
      ${visibleItems.map((item) => renderCompactQueueItem(item.pr, item.label, item.selected)).join("")}
      ${Array.from({ length: Math.max(0, 3 - visibleItems.length) }, () => '<div class="queue-compact-spacer" aria-hidden="true"></div>').join("")}
      <div class="queue-compact-progress">${currentIndex + 1} of ${pullRequests.length}</div>
    </div>`;
  }

  function prewarmCompactQueueSummaries(pullRequests) {
    if (!pullRequests.length) {
      return;
    }

    const selectedIndex = state.selectedKey
      ? pullRequests.findIndex((pr) => detailsKey(pr.repoFullName, pr.number) === state.selectedKey)
      : 0;
    const currentIndex = selectedIndex >= 0 ? selectedIndex : 0;

    compactQueueWindow(pullRequests, currentIndex).forEach(({ pr }) => {
      ensurePullRequestSummary(pr.repoFullName, pr.number, { render: false }).catch(() => {
        // Keep the queue interactive even if silent prewarm fails.
      });
    });
  }

  function renderQueue() {
    const pullRequests = filteredPullRequests();
    const startedAt = performance.now();

    if (state.queueMode === "compact") {
      listNode.innerHTML = renderCompactQueue(pullRequests);
      if (queueFooterNode) {
        queueFooterNode.innerHTML = "";
        queueFooterNode.hidden = true;
      }
      return;
    }

    if (!pullRequests.length) {
      listNode.innerHTML = '<div class="empty-state"><h3>No pull requests match these filters.</h3><p>Try widening the queue filters or picking another org.</p></div>';
      if (queueFooterNode) {
        queueFooterNode.innerHTML = "";
        queueFooterNode.hidden = true;
      }
      return;
    }

    const visiblePullRequests = pullRequests.slice(0, state.queueVisibleCount);
    const remaining = pullRequests.length - visiblePullRequests.length;
    listNode.innerHTML = [
      ...visiblePullRequests.map(renderQueueItem),
      ...(remaining > 0 ? [renderQueueLoadMoreItem(remaining)] : [])
    ].join("");
    if (visiblePullRequests.length) {
      reportClientPerformanceMilestone("queue_ready", performance.now());
      reportClientPerformanceMilestone("queue_render_duration", performance.now() - startedAt);
    }

    if (queueFooterNode) {
      queueFooterNode.hidden = true;
      queueFooterNode.innerHTML = "";
    }
  }

  function syncQueueModeUi() {
    if (!queueStripNode || !queueControlsNode || !queueBodyNode) {
      return;
    }

    const compact = state.queueMode === "compact";
    queueStripNode.classList.toggle("compact", compact);
    queueControlsNode.hidden = compact;
    queueBodyNode.hidden = false;

    const toggle = queueStripNode.querySelector("[data-queue-toggle]");
    if (toggle) {
      toggle.setAttribute("aria-expanded", compact ? "false" : "true");
    }

    const modeLabel = queueStripNode.querySelector("[data-queue-mode-label]");
    if (modeLabel) {
      modeLabel.textContent = compact ? "Compact" : "Expanded";
    }

    const chevron = queueStripNode.querySelector("[data-queue-chevron]");
    if (chevron) {
      chevron.textContent = compact ? "▸" : "▾";
    }
  }

  function syncRefreshTelemetryUi() {
    if (lastRefreshedNode) {
      lastRefreshedNode.textContent = "";
    }

    if (refreshStatusNode) {
      refreshStatusNode.classList.toggle("is-success", state.refreshTelemetry.state === "success");
      refreshStatusNode.classList.toggle("is-failure", state.refreshTelemetry.state === "failure");
    }

    if (refreshStatusTextNode) {
      const actionText = state.refreshTelemetry.state === "failure"
        ? "Failed"
        : "Updated";
      refreshStatusTextNode.textContent = `${actionText} ${formatRelativeUpdateAge(state.refreshTelemetry.at)}`;
    }
  }

  function setRefreshTelemetrySuccess(durationMs, refreshedAt = new Date().toISOString()) {
    state.refreshTelemetry = {
      state: "success",
      at: refreshedAt,
      durationMs
    };
    syncRefreshTelemetryUi();
  }

  function setRefreshTelemetryFailure(durationMs) {
    state.refreshTelemetry = {
      state: "failure",
      at: state.refreshTelemetry.at,
      durationMs
    };
    syncRefreshTelemetryUi();
  }

  function renderMarkdown(text) {
    const source = String(text || "").replace(/\r\n/g, "\n");
    if (!source.trim()) {
      return "";
    }

    function renderHighlightedFence(code, hint = "") {
      const trimmedHint = String(hint || "").trim().toLowerCase();
      const firstToken = trimmedHint.split(/\s+/)[0] || "";
      const normalizedHint = ({
        js: "snippet.js",
        jsx: "snippet.jsx",
        ts: "snippet.ts",
        tsx: "snippet.tsx",
        json: "snippet.json",
        yml: "snippet.yml",
        yaml: "snippet.yml",
        sh: "snippet.sh",
        bash: "snippet.sh",
        shell: "snippet.sh",
        zsh: "snippet.zsh",
        py: "snippet.py",
        python: "snippet.py",
        rb: "snippet.rb",
        ruby: "snippet.rb",
        go: "snippet.go",
        rs: "snippet.rs",
        rust: "snippet.rs",
        java: "snippet.java",
        kt: "snippet.kt",
        kotlin: "snippet.kt",
        css: "snippet.css",
        html: "snippet.html",
        xml: "snippet.xml",
        svg: "snippet.svg"
      })[firstToken] || firstToken;

      const html = String(code || "")
        .split("\n")
        .map((line) => renderSyntaxHighlightedLine(line, normalizedHint).html)
        .join("\n");
      return `<pre class="markdown-code-block"><code>${html}</code></pre>`;
    }

    function renderInline(value) {
      return escapeHtml(value)
        .replace(/`([^`]+)`/g, "<code>$1</code>")
        .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
        .replace(/\*([^*]+)\*/g, "<em>$1</em>")
        .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (_, label, url) => `<a href="${escapeHtml(safeExternalUrl(url))}" target="_blank" rel="noreferrer">${escapeHtml(label)}</a>`);
    }

    const blocks = [];
    const lines = source.split("\n");
    let index = 0;

    while (index < lines.length) {
      const line = lines[index];

      if (!line.trim()) {
        index += 1;
        continue;
      }

      if (line.startsWith("```")) {
        const fenceHint = line.slice(3).trim();
        const fence = [];
        index += 1;
        while (index < lines.length && !lines[index].startsWith("```")) {
          fence.push(lines[index]);
          index += 1;
        }
        if (index < lines.length) {
          index += 1;
        }
        blocks.push(renderHighlightedFence(fence.join("\n"), fenceHint));
        continue;
      }

      const headingMatch = line.match(/^(#{1,6})\s+(.*)$/);
      if (headingMatch) {
        const level = Math.min(6, headingMatch[1].length + 2);
        blocks.push(`<h${level}>${renderInline(headingMatch[2])}</h${level}>`);
        index += 1;
        continue;
      }

      if (line.startsWith("> ")) {
        const quoteLines = [];
        while (index < lines.length && lines[index].startsWith("> ")) {
          quoteLines.push(lines[index].slice(2));
          index += 1;
        }
        blocks.push(`<blockquote>${quoteLines.map(renderInline).join("<br />")}</blockquote>`);
        continue;
      }

      if (/^[-*]\s+/.test(line)) {
        const items = [];
        while (index < lines.length && /^[-*]\s+/.test(lines[index])) {
          items.push(`<li>${renderInline(lines[index].replace(/^[-*]\s+/, ""))}</li>`);
          index += 1;
        }
        blocks.push(`<ul>${items.join("")}</ul>`);
        continue;
      }

      if (/^\d+\.\s+/.test(line)) {
        const items = [];
        while (index < lines.length && /^\d+\.\s+/.test(lines[index])) {
          items.push(`<li>${renderInline(lines[index].replace(/^\d+\.\s+/, ""))}</li>`);
          index += 1;
        }
        blocks.push(`<ol>${items.join("")}</ol>`);
        continue;
      }

      const paragraph = [];
      while (index < lines.length && lines[index].trim() && !/^(#{1,6})\s+/.test(lines[index]) && !lines[index].startsWith("> ") && !/^[-*]\s+/.test(lines[index]) && !/^\d+\.\s+/.test(lines[index]) && !lines[index].startsWith("```")) {
        paragraph.push(lines[index]);
        index += 1;
      }
      if (!paragraph.length) {
        blocks.push(`<p>${renderInline(line)}</p>`);
        index += 1;
        continue;
      }
      blocks.push(`<p>${paragraph.map(renderInline).join("<br />")}</p>`);
    }

    return blocks.join("");
  }

  function descriptionPreviewText(text, maxLines = 10) {
    return String(text || "")
      .split("\n")
      .slice(0, maxLines)
      .join("\n");
  }

  function descriptionHasOverflow(text, maxLines = 10) {
    return String(text || "").split("\n").length > maxLines;
  }

  function parsePatchLines(patch) {
    if (!patch) {
      return [];
    }

    const rows = [];
    let leftLine = 0;
    let rightLine = 0;
    let position = 0;

    for (const rawLine of patch.split("\n")) {
      if (rawLine.startsWith("@@")) {
        const match = rawLine.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
        if (match) {
          leftLine = Number(match[1]);
          rightLine = Number(match[2]);
        }

        rows.push({
          kind: "hunk",
          text: rawLine,
          leftNumber: "",
          rightNumber: "",
          commentable: false
        });
        continue;
      }

      if (rawLine.startsWith("\\ No newline")) {
        rows.push({
          kind: "meta",
          text: rawLine,
          leftNumber: "",
          rightNumber: "",
          commentable: false
        });
        continue;
      }

      if (rawLine.startsWith("+")) {
        position += 1;
        rows.push({
          kind: "add",
          text: rawLine,
          leftNumber: "",
          rightNumber: rightLine,
          commentable: true,
          position,
          targetLine: rightLine,
          targetSide: "RIGHT"
        });
        rightLine += 1;
        continue;
      }

      if (rawLine.startsWith("-")) {
        position += 1;
        rows.push({
          kind: "remove",
          text: rawLine,
          leftNumber: leftLine,
          rightNumber: "",
          commentable: true,
          position,
          targetLine: leftLine,
          targetSide: "LEFT"
        });
        leftLine += 1;
        continue;
      }

      position += 1;
      rows.push({
        kind: "context",
        text: rawLine,
        leftNumber: leftLine,
        rightNumber: rightLine,
        commentable: true,
        position,
        targetLine: rightLine,
        targetSide: "RIGHT"
      });
      leftLine += 1;
      rightLine += 1;
    }

    return rows;
  }

  function renderInlineComment(comment) {
    return `<article class="inline-comment-card">
      <div class="inline-comment-header">
        <div class="inline-comment-author">
          ${comment.authorAvatarUrl ? `<img class="inline-comment-avatar" src="${escapeHtml(safeExternalUrl(comment.authorAvatarUrl, ""))}" alt="" />` : ""}
          <strong>${escapeHtml(comment.author)}</strong>
          ${comment.pending ? '<span class="inline-comment-pending-badge">Pending</span>' : ""}
        </div>
        ${comment.createdAt ? `<span class="inline-comment-time">${new Date(comment.createdAt).toLocaleString()}</span>` : ""}
      </div>
      <div class="inline-comment-body">${renderMarkdown(comment.body)}</div>
    </article>`;
  }

  function commentsForLine(details, path, line) {
    const pendingReview = getPendingReview(details.repoFullName, details.pullNumber);
    const comments = [
      ...(details.inlineComments || []),
      ...pendingReview.comments.map((comment) => ({
        ...comment,
        pending: true
      }))
    ];

    return comments.filter((comment) => {
      if (comment.path !== path) {
        return false;
      }

      if (line.position && comment.position) {
        return Number(comment.position) === Number(line.position);
      }

      return Number(comment.line) === Number(line.targetLine) && String(comment.side || "") === String(line.targetSide || "");
    });
  }

  function renderInlineComposer(meta) {
    const pendingReview = getPendingReview(meta.repoFullName, meta.pullNumber);
    const details = state.detailsCache.get(detailsKey(meta.repoFullName, meta.pullNumber));
    const isOwnPullRequest = Boolean(state.dashboard.viewer?.login && details?.author === state.dashboard.viewer.login);
    const primaryLabel = pendingReview.active ? "Add to review" : "Add comment";

    return `<div class="inline-comment-composer" hidden data-inline-comment-composer>
      <form
        class="inline-comment-form"
        data-inline-comment-form
        data-repo-full-name="${escapeHtml(meta.repoFullName)}"
        data-pr-number="${meta.pullNumber}"
        data-commit-id="${escapeHtml(meta.commitId)}"
        data-path="${escapeHtml(meta.path)}"
        data-position="${meta.position || ""}"
        data-line="${meta.line || ""}"
        data-side="${meta.side || ""}"
      >
        <textarea class="inline-comment-textarea" name="body" rows="3" placeholder="Leave an inline comment"></textarea>
        <div class="inline-comment-actions">
          <button class="inline-comment-submit" type="submit" data-inline-submit-mode="comment">${primaryLabel}</button>
          ${pendingReview.active ? "" : `<button class="inline-comment-secondary" type="submit" data-inline-submit-mode="review"${isOwnPullRequest ? " disabled" : ""}>Start review</button>`}
          <button class="inline-comment-cancel" type="button" data-inline-comment-cancel>Cancel</button>
        </div>
        <p class="review-status" data-inline-comment-status></p>
      </form>
    </div>`;
  }

  function isMarkdownFilename(filename) {
    return /\.md(?:own)?$/i.test(String(filename || ""));
  }

  function renderMarkdownDiffText(value) {
    const line = String(value || "");
    if (!line) {
      return " ";
    }

    const escape = (text) => escapeHtml(text);
    const renderInlineMarkdown = (text) => {
      let html = escape(text);
      html = html.replace(/(`)([^`]+)(`)/g, '<span class="md-code-marker">$1</span><span class="md-code-text">$2</span><span class="md-code-marker">$3</span>');
      html = html.replace(/(\*\*)(.+?)(\*\*)/g, '<span class="md-strong-marker">$1</span><span class="md-strong-text">$2</span><span class="md-strong-marker">$3</span>');
      html = html.replace(/(__)(.+?)(__)/g, '<span class="md-strong-marker">$1</span><span class="md-strong-text">$2</span><span class="md-strong-marker">$3</span>');
      html = html.replace(/(^|[^*])(\*)([^*\n]+)(\*)(?!\*)/g, '$1<span class="md-em-marker">$2</span><span class="md-em-text">$3</span><span class="md-em-marker">$4</span>');
      html = html.replace(/(^|[^_])(_)([^_\n]+)(_)(?!_)/g, '$1<span class="md-em-marker">$2</span><span class="md-em-text">$3</span><span class="md-em-marker">$4</span>');
      return html;
    };

    const headingMatch = line.match(/^(#{1,6})(\s+)(.*)$/);
    if (headingMatch) {
      return `<span class="md-heading md-heading-${headingMatch[1].length}"><span class="md-heading-marker">${escape(headingMatch[1])}</span>${escape(headingMatch[2])}<span class="md-heading-text">${renderInlineMarkdown(headingMatch[3])}</span></span>`;
    }

    const quoteMatch = line.match(/^(>\s?)(.*)$/);
    if (quoteMatch) {
      return `<span class="md-quote-marker">${escape(quoteMatch[1])}</span><span class="md-quote-text">${renderInlineMarkdown(quoteMatch[2])}</span>`;
    }

    const listMatch = line.match(/^(\s*)([-*+])(\s+)(.*)$/);
    if (listMatch) {
      return `${escape(listMatch[1])}<span class="md-list-marker">${escape(listMatch[2])}</span>${escape(listMatch[3])}<span class="md-list-text">${renderInlineMarkdown(listMatch[4])}</span>`;
    }

    return renderInlineMarkdown(line);
  }

  function renderPatch(details, file) {
    if (!file.patch) {
      return '<div class="patch-empty">Binary file or patch preview unavailable.</div>';
    }

    return `<div class="patch-preview">${parsePatchLines(file.patch).map((line) => {
      const commentMeta = {
        repoFullName: details.repoFullName,
        pullNumber: details.pullNumber,
        commitId: details.commitId,
        path: file.filename,
        position: line.position,
        line: line.targetLine,
        side: line.targetSide
      };
      const comments = line.commentable ? commentsForLine(details, file.filename, line) : [];
      const hasInlineThread = comments.length > 0;
      const lineSymbol = line.kind === "add"
        ? "+"
        : line.kind === "remove"
          ? "-"
          : line.kind === "context"
            ? " "
            : "";
      const lineText = line.commentable ? line.text.slice(1) : line.text;
      const syntax = line.commentable ? renderSyntaxHighlightedLine(lineText || " ", file.filename) : null;
      const lineTextHtml = line.commentable
        ? (isMarkdownFilename(file.filename)
          ? renderMarkdownDiffText(lineText || " ")
          : syntax.html)
        : escapeHtml(lineText || " ");
      const syntaxAttribute = syntax?.language ? ` data-syntax-language="${escapeHtml(syntax.language)}"` : "";
      const syntaxClass = isMarkdownFilename(file.filename)
        ? " patch-line-text-markdown"
        : (syntax?.language ? " patch-line-text-syntax" : "");

      return `<div class="patch-line patch-${line.kind}${hasInlineThread ? " has-inline-thread" : ""}" data-patch-line>
        <div class="patch-line-gutter">
          <span class="patch-line-number">${line.leftNumber || ""}</span>
          <span class="patch-line-number">${line.rightNumber || ""}</span>
        </div>
        <button class="patch-line-code" type="button"${line.commentable ? ' data-inline-comment-focus' : " disabled"}>
          <span class="patch-line-symbol patch-line-symbol-${line.kind}" aria-hidden="true">${escapeHtml(lineSymbol || " ")}</span>
          <span class="patch-line-text${syntaxClass}"${syntaxAttribute}>${lineTextHtml}</span>
        </button>
        ${line.commentable ? '<button class="inline-comment-trigger" type="button" data-inline-comment-trigger aria-label="Add inline comment"><span class="octicon">' + iconSvg.comment + '</span></button>' : '<span class="inline-comment-trigger-spacer"></span>'}
        <div class="patch-line-thread"${hasInlineThread ? "" : " hidden"}>
          ${comments.length ? `<div class="inline-comment-thread">${comments.map(renderInlineComment).join("")}</div>` : ""}
          ${line.commentable ? renderInlineComposer(commentMeta) : ""}
        </div>
      </div>`;
    }).join("")}</div>`;
  }

  function renderFileList(details, activeFileName) {
    return details.files.map((file) => `
      <button class="file-nav-item${file.filename === activeFileName ? " selected" : ""}" type="button" data-select-file data-file-name="${escapeHtml(file.filename)}">
        <span class="file-nav-path">${escapeHtml(file.filename)}</span>
        <span class="file-nav-stats">
          <span class="file-stats-add">+${file.additions}</span>
          <span class="file-stats-divider">|</span>
          <span class="file-stats-remove">-${file.deletions}</span>
        </span>
      </button>
    `).join("");
  }

  function renderConversationList(items, activeItemId) {
    return items.map((item) => `
      <button class="file-nav-item${item.id === activeItemId ? " selected" : ""}" type="button" data-select-conversation data-conversation-id="${escapeHtml(item.id)}">
        <span class="file-nav-path">${escapeHtml(item.label)}</span>
        <span class="file-nav-preview">${escapeHtml(item.author)}</span>
      </button>
    `).join("");
  }

  function renderDiffSections(details) {
    return details.files.map((file) => {
      const fileCollapsed = isFileCollapsed(details, file);
      const stateKey = fileStateKey(details.repoFullName, details.pullNumber, file.filename);
      return `<section class="workspace-card diff-card diff-file-card" data-file-section data-file-name="${escapeHtml(file.filename)}">
        <button class="workspace-card-header diff-card-header" type="button" data-toggle-file-header data-file-state-key="${escapeHtml(stateKey)}" data-file-name="${escapeHtml(file.filename)}">
          <h3>${escapeHtml(file.filename)}</h3>
          <p>
            <span class="file-stats-add">+${file.additions}</span>
            <span class="file-stats-remove">-${file.deletions}</span>
            <span class="diff-card-chevron" aria-hidden="true">${fileCollapsed ? "▸" : "▾"}</span>
          </p>
        </button>
        ${fileCollapsed
          ? `<div class="diff-card-collapsed-note">${isLargeFile(file) ? "Large file collapsed by default." : "File collapsed."}</div>`
          : renderPatch(details, file)}
      </section>`;
    }).join("");
  }

  function renderPendingReviewSummary(details) {
    const pendingReview = getPendingReview(details.repoFullName, details.pullNumber);
    if (!pendingReview.active || !pendingReview.comments.length) {
      return '<p class="review-sidebar-empty">No pending inline comments yet.</p>';
    }

    return `<div class="pending-comment-list">${pendingReview.comments.map((comment) => `
      <article class="pending-comment-card">
        <div class="pending-comment-path">${escapeHtml(comment.path)}</div>
        <div class="pending-comment-body">${escapeHtml(comment.body)}</div>
      </article>
    `).join("")}</div>`;
  }

  function reviewStateLabel(reviewState) {
    switch (reviewState) {
      case "APPROVED":
        return "Approved";
      case "CHANGES_REQUESTED":
        return "Requested changes";
      case "COMMENTED":
        return "Commented";
      case "DISMISSED":
        return "Dismissed";
      default:
        return humanizeStatus(String(reviewState || "reviewed").toLowerCase().replaceAll("_", " "));
    }
  }

  function conversationItems(details) {
    const items = [];
    let sequence = 0;
    for (const review of details.reviews || []) {
      if (!review.body?.trim() && !["APPROVED", "CHANGES_REQUESTED"].includes(review.state)) {
        continue;
      }
      items.push({
        id: `review-${review.id}`,
        kind: "review",
        tone: review.state === "APPROVED" ? "approval" : review.state === "CHANGES_REQUESTED" ? "changes" : "comment",
        label: review.state === "APPROVED" ? "Approval" : review.state === "CHANGES_REQUESTED" ? "Changes requested" : "Review comment",
        icon: review.state === "APPROVED" ? iconSvg.approved : review.state === "CHANGES_REQUESTED" ? iconSvg.changes : iconSvg.review,
        title: reviewStateLabel(review.state),
        body: review.body || "",
        createdAt: review.submittedAt,
        author: review.author,
        authorAvatarUrl: review.authorAvatarUrl,
        meta: reviewStateLabel(review.state),
        sortGroup: 2,
        sequence: sequence += 1
      });
    }

    for (const commit of details.commits || []) {
      items.push({
        id: `commit-${commit.sha}`,
        kind: "commit",
        tone: "commit",
        label: "Commit",
        icon: iconSvg.code,
        title: `${commit.shortSha} committed`,
        body: commit.message,
        createdAt: commit.createdAt,
        author: commit.author,
        authorAvatarUrl: commit.authorAvatarUrl,
        meta: commit.shortSha,
        sortGroup: 0,
        sequence: sequence += 1
      });
    }

    for (const comment of details.inlineComments || []) {
      items.push({
        id: `inline-${comment.id}`,
        kind: "inline",
        tone: "comment",
        label: "Inline comment",
        icon: iconSvg.comment,
        title: comment.path,
        body: comment.body,
        createdAt: comment.createdAt,
        author: comment.author,
        authorAvatarUrl: comment.authorAvatarUrl,
        meta: comment.path,
        sortGroup: 1,
        sequence: sequence += 1
      });
    }

    return items.sort((left, right) => {
      const leftTime = new Date(left.createdAt || 0).getTime();
      const rightTime = new Date(right.createdAt || 0).getTime();
      if (leftTime !== rightTime) {
        return leftTime - rightTime;
      }
      if (left.sortGroup !== right.sortGroup) {
        return left.sortGroup - right.sortGroup;
      }
      return left.sequence - right.sequence;
    });
  }

  function renderConversation(details) {
    const items = conversationItems(details);
    if (!items.length) {
      return '<div class="empty-state"><h3>No conversation yet.</h3><p>Reviews, commits, and inline comments will appear here.</p></div>';
    }

    return `<section class="conversation-list">${items.map((item) => `
      <article class="workspace-card conversation-card conversation-${item.kind} conversation-tone-${item.tone}" data-conversation-section data-conversation-id="${escapeHtml(item.id)}">
        <div class="conversation-card-header">
          <div class="conversation-card-leading">
            <span class="conversation-card-badge tone-${item.tone}">
              <span class="octicon">${item.icon}</span>
              <span>${escapeHtml(item.label)}</span>
            </span>
            <div class="inline-comment-author">
              ${item.authorAvatarUrl ? `<img class="inline-comment-avatar" src="${escapeHtml(safeExternalUrl(item.authorAvatarUrl, ""))}" alt="" />` : ""}
              <strong>${escapeHtml(item.author)}</strong>
            </div>
          </div>
          <div class="conversation-card-meta">
            <span class="conversation-card-title">${escapeHtml(item.title)}</span>
            ${item.createdAt ? `<span class="inline-comment-time">${new Date(item.createdAt).toLocaleString()}</span>` : ""}
          </div>
        </div>
        <div class="conversation-card-body">${item.body ? renderMarkdown(item.body) : '<p class="review-sidebar-empty">No message body.</p>'}</div>
      </article>
    `).join("")}</section>`;
  }

  function renderWorkspacePanelLoading(kind) {
    const sidebarCards = kind === "files"
      ? '<div class="workspace-loading-card"></div><div class="workspace-loading-card"></div><div class="workspace-loading-card"></div>'
      : '<div class="workspace-loading-card"></div><div class="workspace-loading-card"></div>';
    const contentCards = kind === "files"
      ? `<section class="workspace-card workspace-loading-diff-card">
          <div class="workspace-skeleton-line workspace-skeleton-line-short"></div>
          <div class="workspace-skeleton-line"></div>
          <div class="workspace-skeleton-line"></div>
          <div class="workspace-skeleton-line workspace-skeleton-line-medium"></div>
        </section>`
      : `<section class="workspace-card workspace-loading-diff-card">
          <div class="workspace-skeleton-line workspace-skeleton-line-short"></div>
          <div class="workspace-skeleton-line"></div>
          <div class="workspace-skeleton-line workspace-skeleton-line-medium"></div>
        </section>
        <section class="workspace-card workspace-loading-diff-card">
          <div class="workspace-skeleton-line workspace-skeleton-line-short"></div>
          <div class="workspace-skeleton-line"></div>
          <div class="workspace-skeleton-line"></div>
        </section>`;

    return {
      sidebar: `<div class="file-nav-list workspace-loading-list">${sidebarCards}</div>`,
      content: `<div class="diff-card-list workspace-loading-diff-list">${contentCards}</div>`
    };
  }

  function renderReviewPanel(pr, details) {
    const pendingReview = getPendingReview(details.repoFullName, details.pullNumber);
    const isOwnPullRequest = Boolean(state.dashboard.viewer?.login && details.author === state.dashboard.viewer.login);
    const reviewPlaceholder = pendingReview.active ? "Wrap up your review" : "Leave a summary comment";

    return `<aside class="review-overlay${state.reviewPanelOpen ? " open" : ""}" data-review-overlay>
      <div class="review-overlay-scrim" data-review-close></div>
      <div class="review-flyout">
        <section class="workspace-card review-flyout-card" id="review-dialog" role="dialog" aria-modal="true" aria-labelledby="review-dialog-title" aria-describedby="review-dialog-description" tabindex="-1" data-review-dialog>
          <div class="review-sidebar-stack">
            <div class="workspace-card-header">
              <div>
                <h3 id="review-dialog-title">Submit review</h3>
                <p class="workspace-header-subline" id="review-dialog-description">Add a summary comment and choose how to send your review.</p>
              </div>
              <button class="toolbar-chip review-action-toggle" type="button" data-review-close>Close</button>
            </div>
            <form class="review-form" data-review-form data-repo-full-name="${escapeHtml(details.repoFullName)}" data-pr-number="${details.pullNumber}">
              <label class="review-form-label" for="review-summary-textarea">Summary</label>
              <textarea id="review-summary-textarea" class="review-textarea" name="body" rows="5" placeholder="${reviewPlaceholder}" data-dialog-initial-focus></textarea>
              <div class="review-actions">
                <button class="review-button review-comment" type="submit" data-review-action="COMMENT">Comment</button>
                <button class="review-button review-approve" type="submit" data-review-action="APPROVE"${isOwnPullRequest ? " disabled" : ""}>Approve</button>
                <button class="review-button review-request-changes" type="submit" data-review-action="REQUEST_CHANGES"${isOwnPullRequest ? " disabled" : ""}>Request changes</button>
              </div>
              ${isOwnPullRequest ? '<p class="review-own-pr-note">You cannot approve or request changes on your own pull request.</p>' : ""}
              <p class="review-status" data-review-status></p>
            </form>
            ${pendingReview.active ? `<button class="pending-review-cancel" type="button" data-cancel-review data-repo-full-name="${escapeHtml(details.repoFullName)}" data-pr-number="${details.pullNumber}">Cancel pending review</button>` : ""}
          </div>
        </section>
      </div>
    </aside>`;
  }

  function renderCloseConfirm(details) {
    return `<aside class="review-overlay${state.closeConfirmOpen ? " open" : ""}" data-close-confirm-overlay>
      <div class="review-overlay-scrim" data-close-confirm-cancel></div>
      <div class="review-flyout close-confirm-flyout">
        <section class="workspace-card close-confirm-card" id="close-confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="close-confirm-title" aria-describedby="close-confirm-description" tabindex="-1" data-close-confirm-dialog>
          <h3 id="close-confirm-title">Close pull request?</h3>
          <p class="workspace-header-subline" id="close-confirm-description">This will close <strong>${escapeHtml(details.repoFullName)}#${details.pullNumber}</strong> without merging it.</p>
          <div class="close-confirm-actions">
            <button class="toolbar-chip review-action-toggle" type="button" data-close-confirm-cancel data-dialog-initial-focus>Cancel</button>
            <button class="toolbar-chip workspace-action-button workspace-action-close" type="button" data-close-confirm-accept>Close pull request</button>
          </div>
        </section>
      </div>
    </aside>`;
  }

  function renderAdminMergeConfirm(details) {
    return `<aside class="review-overlay${state.adminMergeConfirmOpen ? " open" : ""}" data-admin-merge-confirm-overlay>
      <div class="review-overlay-scrim" data-admin-merge-confirm-cancel></div>
      <div class="review-flyout close-confirm-flyout">
        <section class="workspace-card close-confirm-card" id="admin-merge-confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="admin-merge-confirm-title" aria-describedby="admin-merge-confirm-description" tabindex="-1" data-admin-merge-confirm-dialog>
          <h3 id="admin-merge-confirm-title">Admin merge required</h3>
          <p class="workspace-header-subline" id="admin-merge-confirm-description">This merge currently requires admin privileges. Confirm that you want to ${escapeHtml(String(details.preferredMergeMethod || "merge"))} this pull request as an admin.</p>
          <div class="close-confirm-actions">
            <button class="toolbar-chip review-action-toggle" type="button" data-admin-merge-confirm-cancel data-dialog-initial-focus>Cancel</button>
            <button class="toolbar-chip workspace-action-button workspace-action-merge" type="button" data-admin-merge-confirm-accept>Confirm merge</button>
          </div>
        </section>
      </div>
    </aside>`;
  }

  function renderWorkspaceBody(pr, details) {
    const files = details.files || [];
    const reviews = details.reviews || [];
    const commits = details.commits || [];
    const inlineComments = details.inlineComments || [];
    const hydratedDetails = { ...details, files, reviews, commits, inlineComments };
    const activeFileName = state.activeFileByPr.get(detailsKey(pr.repoFullName, pr.number)) || files[0]?.filename || "";
    const conversationItemsList = details.activityLoaded ? conversationItems(hydratedDetails) : [];
    const activeConversationId = state.activeConversationByPr.get(detailsKey(pr.repoFullName, pr.number)) || conversationItemsList[0]?.id || "";
    const workspaceTab = activeWorkspaceTab(pr.repoFullName, pr.number);
    const mergeConfig = mergeButtonConfig(details);
    const updateBranchConfig = updateBranchButtonConfig(details);
    const closeConfig = closeButtonConfig(details);
    const actionState = actionStateForPr(details.repoFullName, details.pullNumber);
    const readinessMessage = workspaceReadinessMessage(details, pr, mergeConfig);
    const reviewState = details.reviewState || pr.reviewState;
    const checksState = details.checksState || pr.checksState;
    const statusBadges = [
      renderStateBadge(lifecycleIcon(details.state || "open", details.draft)),
      renderStateBadge(reviewIcon(reviewState)),
      renderStateBadge(checksIcon(checksState))
    ];

    if (files[0] && !state.activeFileByPr.has(detailsKey(pr.repoFullName, pr.number))) {
      state.activeFileByPr.set(detailsKey(pr.repoFullName, pr.number), files[0].filename);
    }
    if (details.activityLoaded && conversationItemsList[0] && !state.activeConversationByPr.has(detailsKey(pr.repoFullName, pr.number))) {
      state.activeConversationByPr.set(detailsKey(pr.repoFullName, pr.number), conversationItemsList[0].id);
    }

    const conversationCount = conversationItemsList.length;
    const panelLoading = renderWorkspacePanelLoading(workspaceTab === "conversation" ? "activity" : "files");
    const filesLoading = workspaceTab === "files" && !details.filesLoaded;
    const activityLoading = workspaceTab === "conversation" && !details.activityLoaded;

    return `<div class="workspace-body" data-workspace-state="${filesLoading || activityLoading ? "loading" : "ready"}" data-workspace-pr="${escapeHtml(detailsKey(pr.repoFullName, pr.number))}">
      <div class="workspace-main">
        <section class="workspace-card workspace-header-card">
          <div class="workspace-header-top">
            <div class="workspace-header-copy">
              <div class="workspace-status-badges workspace-status-badges-inline">
                ${statusBadges.join("")}
              </div>
              <h2><a class="pr-title-link" href="${escapeHtml(safeExternalUrl(pr.url))}" target="_blank" rel="noreferrer">${escapeHtml(pr.title)} <span class="octicon external-link-icon">${iconSvg.external}</span></a></h2>
              <p class="workspace-header-subline">
                <strong>${escapeHtml(pr.author)}</strong> opened this in <strong>${escapeHtml(pr.repo)}</strong> and last updated it ${escapeHtml(formatLastActivity(pr.updatedAt, pr.idleDays))}
              </p>
              ${details.body?.trim() ? `<details class="workspace-description">
                <summary>
                  <span>Description</span>
                  <span class="workspace-description-summary-meta">${descriptionHasOverflow(details.body) ? "Previewing first 10 lines" : "Click to expand"}</span>
                </summary>
                <div class="workspace-description-preview workspace-description-body">${renderMarkdown(descriptionPreviewText(details.body))}</div>
                <div class="workspace-description-full workspace-description-body">${renderMarkdown(details.body)}</div>
              </details>` : ""}
            </div>
            <div class="workspace-header-actions">
            ${(() => {
              const pendingCount = getPendingReview(details.repoFullName, details.pullNumber).comments.length;
              return `<div class="workspace-action-stack">
                ${(updateBranchConfig.visible || mergeConfig.visible) ? `<div class="workspace-action-rail workspace-action-rail-primary">
                  ${updateBranchConfig.visible ? `<button class="toolbar-chip workspace-action-button workspace-action-update" type="button" data-update-branch${updateBranchConfig.enabled && !actionState.inFlight ? "" : " disabled"}>
                    <span>Update branch</span>
                  </button>` : ""}
                  ${!updateBranchConfig.visible && mergeConfig.visible ? `<button class="toolbar-chip workspace-action-button workspace-action-merge" type="button" data-merge-pr${mergeConfig.adminOnly ? ' aria-haspopup="dialog" aria-controls="admin-merge-confirm-dialog"' : ""}${mergeConfig.enabled && !actionState.inFlight ? "" : " disabled"}>
                    <span>${escapeHtml(mergeConfig.label)}</span>
                    ${mergeConfig.adminOnly ? '<span class="workspace-action-badge">Admin only</span>' : ""}
                  </button>` : ""}
                </div>` : ""}
                <div class="workspace-action-rail workspace-action-rail-secondary">
                  <button class="toolbar-chip review-action-toggle" type="button" data-review-open aria-haspopup="dialog" aria-expanded="${state.reviewPanelOpen ? "true" : "false"}" aria-controls="review-dialog">
                    <span class="octicon">${iconSvg.review}</span>
                    <span>Review</span>
                    ${pendingCount ? `<span class="review-action-count">${pendingCount}</span>` : ""}
                  </button>
                  ${closeConfig.visible ? `<button class="toolbar-chip workspace-action-button workspace-action-close" type="button" data-close-pr aria-haspopup="dialog" aria-controls="close-confirm-dialog"${closeConfig.enabled && !actionState.inFlight ? "" : " disabled"}>
                    <span class="octicon">${iconSvg.close}</span>
                    <span>Close</span>
                  </button>` : ""}
                </div>
                ${readinessMessage ? `<p class="workspace-readiness tone-${escapeHtml(readinessMessage.tone)}">${escapeHtml(readinessMessage.message)}</p>` : ""}
              </div>`;
            })()}
            </div>
          </div>
          ${actionState.message ? `<p class="workspace-action-status tone-${escapeHtml(actionState.tone)}">${escapeHtml(actionState.message)}</p>` : ""}
        </section>
        <div class="diff-layout">
          <section class="workspace-card file-nav-card">
            <div class="workspace-card-header workspace-sidebar-header">
              <div class="workspace-view-toggle workspace-view-toggle-sidebar" role="tablist" aria-label="Pull request views">
                <button class="workspace-view-toggle-button${workspaceTab === "files" ? " active" : ""}" type="button" role="tab" aria-selected="${workspaceTab === "files" ? "true" : "false"}" data-workspace-tab="files">
                  <span class="octicon">${iconSvg.code}</span>
                  <span>Files</span>
                </button>
                <button class="workspace-view-toggle-button${workspaceTab === "conversation" ? " active" : ""}" type="button" role="tab" aria-selected="${workspaceTab === "conversation" ? "true" : "false"}" data-workspace-tab="conversation">
                  <span class="octicon">${iconSvg.comment}</span>
                  <span>Activity</span>
                  <span class="workspace-tab-count">${conversationCount}</span>
                </button>
              </div>
              <h3 class="workspace-sidebar-title">${workspaceTab === "files" ? "Files changed" : "Activity"}</h3>
              <p class="workspace-sidebar-count">${workspaceTab === "files"
                ? (details.filesLoaded
                  ? `${files.length}${details.truncatedFiles ? " of 25 shown" : ""}`
                  : `${details.changedFiles || 0} files`)
                : (details.activityLoaded
                  ? `${conversationItemsList.length} items`
                  : "Loading activity...")}</p>
            </div>
            ${filesLoading || activityLoading
              ? panelLoading.sidebar
              : `<div class="file-nav-list">${workspaceTab === "files"
                ? renderFileList(hydratedDetails, activeFileName)
                : renderConversationList(conversationItemsList, activeConversationId)}</div>`}
          </section>
          ${filesLoading || activityLoading
            ? panelLoading.content
            : `<div class="diff-card-list">
              ${workspaceTab === "files"
                ? (files.length
                  ? renderDiffSections(hydratedDetails)
                  : '<div class="empty-state"><h3>No previewable files.</h3><p>Select a pull request with changed files to start reviewing.</p></div>')
                : renderConversation(hydratedDetails)}
            </div>`}
        </div>
      </div>
      ${renderReviewPanel(pr, hydratedDetails)}
      ${renderCloseConfirm(details)}
      ${renderAdminMergeConfirm(details)}
    </div>`;
  }

  function renderWorkspaceLoading(pr) {
    const statusBadges = [renderStateBadge(lifecycleIcon("open", pr.draft))];
    if (pr.reviewState) {
      statusBadges.push(renderStateBadge(reviewIcon(pr.reviewState)));
    }
    if (pr.checksState) {
      statusBadges.push(renderStateBadge(checksIcon(pr.checksState)));
    }

    return `<div class="workspace-body workspace-loading-body" data-workspace-state="loading" data-workspace-pr="${escapeHtml(detailsKey(pr.repoFullName, pr.number))}">
      <div class="workspace-main">
        <section class="workspace-card workspace-header-card">
          <div class="workspace-header-top">
            <div class="workspace-header-copy">
              <div class="workspace-status-badges workspace-status-badges-inline">
                ${statusBadges.join("")}
              </div>
              <h2>${escapeHtml(pr.title)}</h2>
              <p class="workspace-header-subline">
                <strong>${escapeHtml(pr.author)}</strong> opened this in <strong>${escapeHtml(pr.repo)}</strong> and last updated it ${escapeHtml(formatLastActivity(pr.updatedAt, pr.idleDays))}
              </p>
              <div class="workspace-description workspace-description-loading" open>
                <div class="workspace-skeleton-line workspace-skeleton-line-short"></div>
                <div class="workspace-skeleton-line"></div>
                <div class="workspace-skeleton-line"></div>
                <div class="workspace-skeleton-line workspace-skeleton-line-medium"></div>
              </div>
            </div>
            <div class="workspace-header-actions">
              <div class="workspace-action-stack workspace-action-stack-loading">
                <div class="workspace-skeleton-button workspace-skeleton-button-primary"></div>
                <div class="workspace-action-rail workspace-action-rail-secondary">
                  <div class="workspace-skeleton-button"></div>
                  <div class="workspace-skeleton-button"></div>
                </div>
              </div>
              <p class="workspace-readiness workspace-readiness-loading">Loading mergeability, files, and review context...</p>
            </div>
          </div>
        </section>
        <div class="diff-layout">
          <section class="workspace-card file-nav-card">
            <div class="workspace-card-header workspace-sidebar-header">
              <div class="workspace-view-toggle workspace-view-toggle-sidebar" role="tablist" aria-label="Pull request views">
                <button class="workspace-view-toggle-button active" type="button" role="tab" aria-selected="true" disabled>
                  <span class="octicon">${iconSvg.code}</span>
                  <span>Files</span>
                </button>
                <button class="workspace-view-toggle-button" type="button" role="tab" aria-selected="false" disabled>
                  <span class="octicon">${iconSvg.comment}</span>
                  <span>Activity</span>
                </button>
              </div>
              <h3 class="workspace-sidebar-title">Files changed</h3>
              <p class="workspace-sidebar-count">Loading preview...</p>
            </div>
            <div class="file-nav-list workspace-loading-list">
              <div class="workspace-loading-card"></div>
              <div class="workspace-loading-card"></div>
              <div class="workspace-loading-card"></div>
            </div>
          </section>
          <div class="diff-card-list workspace-loading-diff-list">
            <section class="workspace-card workspace-loading-diff-card">
              <div class="workspace-skeleton-line workspace-skeleton-line-short"></div>
              <div class="workspace-skeleton-line"></div>
              <div class="workspace-skeleton-line"></div>
              <div class="workspace-skeleton-line workspace-skeleton-line-medium"></div>
            </section>
            <section class="workspace-card workspace-loading-diff-card">
              <div class="workspace-skeleton-line workspace-skeleton-line-short"></div>
              <div class="workspace-skeleton-line"></div>
              <div class="workspace-skeleton-line workspace-skeleton-line-medium"></div>
            </section>
          </div>
        </div>
      </div>
    </div>`;
  }

  function renderWorkspace() {
    const pr = selectedPr();
    if (!pr) {
      workspaceNode.innerHTML = '<div class="empty-state workspace-empty"><h2>Pick a pull request.</h2><p>The review workspace stays empty until you choose one from the queue.</p></div>';
      return;
    }

    const details = selectedDetails();
    if (!details || !details.summaryLoaded) {
      workspaceNode.innerHTML = renderWorkspaceLoading(pr);
      if (!state.clientPerformance.workspaceShellShown) {
        state.clientPerformance.workspaceShellShown = true;
        reportClientPerformanceMilestone("first_workspace_shell", performance.now());
      }
      return;
    }

    const detailSummary = summarizeDetailsPerformance(details);
    const renderStartedAt = performance.now();
    reportClientPerformanceMilestone("first_workspace_render_start", renderStartedAt, detailSummary);
    workspaceNode.innerHTML = renderWorkspaceBody(pr, details);
    const renderCompletedAt = performance.now();
    reportClientPerformanceMilestone("first_workspace_render_duration", renderCompletedAt - renderStartedAt, detailSummary);
    reportClientPerformanceMilestone("first_workspace_ready", renderCompletedAt, detailSummary);
    requestAnimationFrame(() => {
      reportClientPerformanceMilestone("first_workspace_painted", performance.now(), detailSummary);
    });
  }

  function syncActiveFileNav() {
    const pr = selectedPr();
    if (!pr) {
      return;
    }
    const activeFileName = state.activeFileByPr.get(detailsKey(pr.repoFullName, pr.number));
    workspaceNode.querySelectorAll("[data-select-file]").forEach((node) => {
      node.classList.toggle("selected", node.getAttribute("data-file-name") === activeFileName);
    });
  }

  function syncActiveConversationNav() {
    const pr = selectedPr();
    if (!pr) {
      return;
    }
    const activeConversationId = state.activeConversationByPr.get(detailsKey(pr.repoFullName, pr.number));
    workspaceNode.querySelectorAll("[data-select-conversation]").forEach((node) => {
      node.classList.toggle("selected", node.getAttribute("data-conversation-id") === activeConversationId);
    });
  }

  function updateActiveFileFromScroll() {
    const pr = selectedPr();
    const details = selectedDetails();
    if (!pr || !details) {
      return;
    }

    const sections = [...workspaceNode.querySelectorAll("[data-file-section]")];
    if (!sections.length) {
      return;
    }

    const targetOffset = 140;
    let bestSection = sections[0];
    let bestScore = Infinity;

    for (const section of sections) {
      const rect = section.getBoundingClientRect();
      const score = rect.top <= targetOffset
        ? Math.abs(targetOffset - rect.top)
        : Math.abs(rect.top - targetOffset) + 200;
      if (score < bestScore) {
        bestSection = section;
        bestScore = score;
      }
    }

    const fileName = bestSection.getAttribute("data-file-name");
    if (!fileName) {
      return;
    }

    const key = detailsKey(pr.repoFullName, pr.number);
    if (state.activeFileByPr.get(key) === fileName) {
      return;
    }

    state.activeFileByPr.set(key, fileName);
    syncActiveFileNav();
  }

  function updateActiveConversationFromScroll() {
    const pr = selectedPr();
    const details = selectedDetails();
    if (!pr || !details) {
      return;
    }

    const sections = [...workspaceNode.querySelectorAll("[data-conversation-section]")];
    if (!sections.length) {
      return;
    }

    const targetOffset = 140;
    let bestSection = sections[0];
    let bestScore = Infinity;

    for (const section of sections) {
      const rect = section.getBoundingClientRect();
      const score = rect.top <= targetOffset
        ? Math.abs(targetOffset - rect.top)
        : Math.abs(rect.top - targetOffset) + 200;
      if (score < bestScore) {
        bestSection = section;
        bestScore = score;
      }
    }

    const conversationId = bestSection.getAttribute("data-conversation-id");
    if (!conversationId) {
      return;
    }

    const key = detailsKey(pr.repoFullName, pr.number);
    if (state.activeConversationByPr.get(key) === conversationId) {
      return;
    }

    state.activeConversationByPr.set(key, conversationId);
    syncActiveConversationNav();
  }

  function updateActiveNavigatorFromScroll() {
    const pr = selectedPr();
    if (!pr) {
      return;
    }

    if (activeWorkspaceTab(pr.repoFullName, pr.number) === "conversation") {
      updateActiveConversationFromScroll();
      return;
    }

    updateActiveFileFromScroll();
  }

  async function loadSelectedDetails() {
    const pr = selectedPr();
    if (!pr) {
      return;
    }

    const key = detailsKey(pr.repoFullName, pr.number);
    if (state.detailsCache.has(key)) {
      return;
    }

    renderWorkspace();

    try {
      await ensurePullRequestSummary(pr.repoFullName, pr.number);
    } catch (error) {
      workspaceNode.innerHTML = `<div class="empty-state workspace-empty"><h2>${escapeHtml(pr.title)}</h2><p>${escapeHtml(error.message)}</p></div>`;
    }
  }

  function ensureSelectedWorkspaceData() {
    const pr = selectedPr();
    const details = selectedDetails();
    if (!pr || !details?.summaryLoaded) {
      return;
    }

    if (activeWorkspaceTab(pr.repoFullName, pr.number) === "conversation") {
      if (details.activityLoaded) {
        return;
      }
      ensurePullRequestActivity(pr.repoFullName, pr.number, { render: false }).then(() => {
        renderWorkspace();
      }).catch(() => {
        // Keep the current shell visible if a secondary panel load fails.
      });
      return;
    }

    if (details.filesLoaded) {
      return;
    }

    ensurePullRequestFiles(pr.repoFullName, pr.number, { render: false }).then(() => {
      renderWorkspace();
    }).catch(() => {
      // Keep the current shell visible if a secondary panel load fails.
    });
  }

  function renderAll() {
    syncSelectedPullRequest();
    renderQueue();
    renderWorkspace();
    updateFilterSummary();
    syncQueueModeUi();
    syncAdvancedFilterUi();
    syncRefreshTelemetryUi();

    const pullRequests = filteredPullRequests();
    if (resultsMetaNode) {
      resultsMetaNode.textContent = `${pullRequests.length} pull requests found`;
    }

    if (state.selectedKey && !selectedDetails()?.summaryLoaded) {
      loadSelectedDetails();
    }

    if (state.selectedKey && selectedDetails()?.summaryLoaded) {
      ensureSelectedWorkspaceData();
    }

    if (state.queueMode === "compact") {
      prewarmCompactQueueSummaries(pullRequests);
    } else if (!state.selectedKey) {
      prewarmFirstPullRequestSummary();
    }

    scheduleAdvancedMetadataLoad();
  }

  async function loadNextAdvancedMetadataBatch() {
    const stats = currentQueueMetadataStats();
    const batchTargets = advancedMetadataBatchTargets(stats);
    if (!stats.total || state.advancedFiltersLoading || !batchTargets.length) {
      return;
    }

    state.advancedFiltersLoading = true;
    state.advancedFiltersError = "";
    syncAdvancedFilterUi();

    try {
      const response = await fetch("/api/pull-request-metadata", {
        method: "POST",
        credentials: "same-origin",
        headers: csrfHeaders({
          "Content-Type": "application/json"
        }),
        body: JSON.stringify({
          items: batchTargets.map((pr) => ({
            repoFullName: pr.repoFullName,
            pullNumber: pr.number
          }))
        })
      });
      const result = await readApiResponse(response);
      if (!response.ok) {
        throw new Error(result?.error || "Failed to load advanced filter metadata.");
      }

      const metadataByKey = new Map((result.items || []).map((item) => [
        detailsKey(item.repoFullName, item.pullNumber),
        item
      ]));

      state.dashboard.pullRequests = state.dashboard.pullRequests.map((pr) => {
        const metadata = metadataByKey.get(detailsKey(pr.repoFullName, pr.number));
        return metadata ? { ...pr, ...metadata } : pr;
      });
      renderAll();
    } catch (error) {
      console.error(error);
      state.advancedFiltersError = error.message;
    } finally {
      state.advancedFiltersLoading = false;
      syncAdvancedFilterUi();
      if (!state.advancedFiltersError) {
        scheduleAdvancedMetadataLoad();
      }
    }
  }

  function scheduleAdvancedMetadataLoad() {
    const stats = currentQueueMetadataStats();
    if (
      document.visibilityState !== "visible" ||
      state.advancedFiltersScheduled ||
      state.advancedFiltersLoading ||
      !stats.total ||
      !stats.missing.length
    ) {
      return;
    }

    state.advancedFiltersScheduled = true;
    window.setTimeout(() => {
      state.advancedFiltersScheduled = false;
      void loadNextAdvancedMetadataBatch();
    }, 0);
  }

  async function refreshDashboard(org = "all") {
    if (document.visibilityState !== "visible" || state.refreshInFlight) {
      return;
    }

    state.refreshInFlight = true;
    const startedAt = performance.now();

    try {
      const params = new URLSearchParams();
      if (org !== "all") {
        params.set("org", org);
      }
      if (state.includeAdvancedMetadata) {
        params.set("includeAdvancedMetadata", "1");
      }
      const suffix = params.size ? `?${params.toString()}` : "";
      const response = await fetch(`/api/dashboard${suffix}`);
      const data = await readApiResponse(response);
      if (!response.ok) {
        throw new Error(data?.error || "Refresh failed.");
      }

      const existingCsrfToken = state.dashboard.csrfToken || null;
      state.dashboard = data;
      state.dashboard.csrfToken = data.csrfToken || existingCsrfToken;
      if (data.orgOptions) {
        if (!state.filters.orgs.size) {
          state.filters.orgs = new Set(data.orgOptions);
        }
        renderOrgFilterOptions(data.orgOptions, state.filters.orgs);
      }
      setRefreshTelemetrySuccess(Math.round(performance.now() - startedAt), data.generatedAt);
      renderAll();
    } catch (error) {
      setRefreshTelemetryFailure(Math.round(performance.now() - startedAt));
      console.error(error);
    } finally {
      state.refreshInFlight = false;
    }
  }

  function sleep(ms) {
    return new Promise((resolve) => window.setTimeout(resolve, ms));
  }

  async function fetchPullRequestSegment(repoFullName, pullNumber, segment, options = {}) {
    const params = new URLSearchParams({
      repo: repoFullName,
      number: String(pullNumber)
    });
    if (options.fresh) {
      params.set("fresh", "1");
    }
    const response = await fetch(`/api/pull-request-${segment}?${params.toString()}`);
    const details = await readApiResponse(response);
    if (!response.ok) {
      throw new Error(details?.error || "Failed to load details.");
    }
    return details;
  }

  function applyPullRequestDetails(details, options = {}) {
    const key = detailsKey(details.repoFullName, details.pullNumber);
    const previous = state.detailsCache.get(key) || {};
    const nextDetails = {
      ...previous,
      ...details,
      files: details.files ?? previous.files ?? [],
      reviews: details.reviews ?? previous.reviews ?? [],
      commits: details.commits ?? previous.commits ?? [],
      inlineComments: details.inlineComments ?? previous.inlineComments ?? []
    };
    state.detailsCache.set(key, nextDetails);
    state.dashboard.pullRequests = state.dashboard.pullRequests.map((item) =>
      detailsKey(item.repoFullName, item.number) === key
        ? { ...item, ...nextDetails }
        : item
    );
    if (!state.activeFileByPr.has(key) && nextDetails.files[0]) {
      state.activeFileByPr.set(key, nextDetails.files[0].filename);
    }
    const items = nextDetails.activityLoaded ? conversationItems(nextDetails) : [];
    if (!state.activeConversationByPr.has(key) && items[0]) {
      state.activeConversationByPr.set(key, items[0].id);
    }
    if (options.render !== false) {
      renderAll();
    }
  }

  async function ensurePullRequestSegment(repoFullName, pullNumber, segment, options = {}) {
    const key = detailsKey(repoFullName, pullNumber);
    const current = state.detailsCache.get(key);
    if (!options.fresh) {
      if (segment === "summary" && current?.summaryLoaded) {
        return current;
      }
      if (segment === "files" && current?.filesLoaded) {
        return current;
      }
      if (segment === "activity" && current?.activityLoaded) {
        return current;
      }
    }
    const cacheKey = requestCacheKey(segment, repoFullName, pullNumber);
    if (!options.fresh && state.detailRequests.has(cacheKey)) {
      const pendingRequest = state.detailRequests.get(cacheKey);
      if (options.render === false) {
        return pendingRequest;
      }

      return pendingRequest.then((details) => {
        if (state.selectedKey === key) {
          renderAll();
        }
        return details;
      });
    }

    const startedAt = performance.now();
    if (segment === "summary") {
      reportClientPerformanceMilestone("first_pull_request_details_request_started", startedAt);
    }
    const request = fetchPullRequestSegment(repoFullName, pullNumber, segment, options)
      .then((details) => {
        if (segment === "summary") {
          const detailSummary = summarizeDetailsPerformance(details);
          reportClientPerformanceMilestone("first_pull_request_details_fetch", performance.now() - startedAt, detailSummary);
          reportClientPerformanceMilestone("first_pull_request_details_loaded", performance.now(), detailSummary);
        }
        applyPullRequestDetails(details, options);
        return state.detailsCache.get(key);
      })
      .finally(() => {
        if (state.detailRequests.get(cacheKey) === request) {
          state.detailRequests.delete(cacheKey);
        }
      });

    if (!options.fresh) {
      state.detailRequests.set(cacheKey, request);
    }

    return request;
  }

  function ensurePullRequestSummary(repoFullName, pullNumber, options = {}) {
    return ensurePullRequestSegment(repoFullName, pullNumber, "summary", options);
  }

  function ensurePullRequestFiles(repoFullName, pullNumber, options = {}) {
    return ensurePullRequestSegment(repoFullName, pullNumber, "files", options);
  }

  function ensurePullRequestActivity(repoFullName, pullNumber, options = {}) {
    return ensurePullRequestSegment(repoFullName, pullNumber, "activity", options);
  }

  function prewarmFirstPullRequestSummary() {
    const pr = firstVisiblePullRequest();
    if (!pr) {
      return;
    }

    ensurePullRequestSummary(pr.repoFullName, pr.number, { render: false }).catch(() => {
      // Keep the queue interactive even if the silent prewarm fails.
    });
  }

  async function refreshSelectedPullRequestDetails(options = {}) {
    const pr = selectedPr();
    if (!pr) {
      return null;
    }

    const details = await ensurePullRequestSummary(pr.repoFullName, pr.number, { ...options, fresh: true });
    const workspaceTab = activeWorkspaceTab(pr.repoFullName, pr.number);
    if (workspaceTab === "conversation") {
      await ensurePullRequestActivity(pr.repoFullName, pr.number, { ...options, fresh: true });
    } else {
      await ensurePullRequestFiles(pr.repoFullName, pr.number, { ...options, fresh: true });
    }
    return details;
  }

  async function awaitBranchUpdate(details) {
    const key = detailsKey(details.repoFullName, details.pullNumber);
    const maxAttempts = 14;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      await sleep(attempt === 0 ? 1500 : 2500);

      try {
        const nextDetails = await fetchPullRequestSegment(details.repoFullName, details.pullNumber, "summary", { fresh: true });
        applyPullRequestDetails(nextDetails);
        const mergeabilitySettled =
          nextDetails.mergeable !== null &&
          !["behind", "unknown"].includes(String(nextDetails.mergeableState || "unknown"));

        if ((nextDetails.commitId !== details.commitId || nextDetails.mergeableState !== "behind") && mergeabilitySettled) {
          state.prActionState.set(key, {
            inFlight: false,
            message: "Branch updated.",
            tone: "success"
          });
          renderWorkspace();
          return;
        }

        state.prActionState.set(key, {
          inFlight: true,
          message: "Waiting for GitHub to recalculate mergeability...",
          tone: "neutral"
        });
        renderWorkspace();
      } catch (error) {
        if (attempt === maxAttempts - 1) {
          state.prActionState.set(key, {
            inFlight: false,
            message: error.message,
            tone: "danger"
          });
          renderWorkspace();
          return;
        }
      }
    }

    state.prActionState.set(key, {
      inFlight: false,
      message: "Branch update requested. GitHub is still processing it.",
      tone: "neutral"
    });
    renderWorkspace();
  }

  async function submitPullRequestAction(details, action) {
    const key = detailsKey(details.repoFullName, details.pullNumber);
    const actionMessages = {
      merge: "Merging pull request...",
      close: "Closing pull request...",
      update: "Updating branch..."
    };
    const successMessages = {
      merge: "Pull request merged.",
      close: "Pull request closed.",
      update: "Branch update requested."
    };
    const actionPaths = {
      merge: "/api/pull-request-merge",
      close: "/api/pull-request-close",
      update: "/api/pull-request-update-branch"
    };
    state.prActionState.set(key, {
      inFlight: true,
      message: actionMessages[action] || "Working...",
      tone: "neutral"
    });
    renderWorkspace();

    try {
      const response = await fetch(actionPaths[action], {
        method: "POST",
        credentials: "same-origin",
        headers: csrfHeaders({
          "Content-Type": "application/json"
        }),
        body: JSON.stringify(buildPullRequestActionPayload(details, action))
      });
      const result = await readApiResponse(response);
      if (!response.ok) {
        throw new Error(result?.error || `Failed to ${action} pull request.`);
      }

      if (action === "update") {
        state.prActionState.set(key, {
          inFlight: true,
          message: "Updating branch on GitHub...",
          tone: "neutral"
        });
        state.reviewPanelOpen = false;
        state.detailsCache.delete(key);
        await refreshDashboard(state.dashboard.selectedOrg || "all");
        await awaitBranchUpdate(details);
        return;
      }

      state.prActionState.set(key, {
        inFlight: false,
        message: successMessages[action] || "Done.",
        tone: action === "merge" ? "success" : action === "close" ? "danger" : "neutral"
      });
      state.reviewPanelOpen = false;
      state.closeConfirmOpen = false;
      state.adminMergeConfirmOpen = false;
      state.detailsCache.delete(key);
      await refreshDashboard(state.dashboard.selectedOrg || "all");
    } catch (error) {
      state.prActionState.set(key, {
        inFlight: false,
        message: error.message,
        tone: "danger"
      });
      renderWorkspace();
    }
  }

  function setAutoRefreshInterval(secondsValue) {
    const normalizedValue = secondsValue === "off"
      ? "off"
      : String(Math.max(MIN_REFRESH_SECONDS, Number(secondsValue) || MIN_REFRESH_SECONDS));

    localStorage.setItem(REFRESH_STORAGE_KEY, normalizedValue);

    if (refreshTimer) {
      window.clearInterval(refreshTimer);
      refreshTimer = null;
    }

    if (refreshSelectNode) {
      refreshSelectNode.value = normalizedValue;
    }

    syncAutoRefreshStateUi(normalizedValue);

    if (normalizedValue !== "off") {
      refreshTimer = window.setInterval(() => refreshDashboard("all"), Number(normalizedValue) * 1000);
    }
  }

  listNode.addEventListener("click", (event) => {
    const button = event.target.closest("[data-select-pr]");
    if (!button) {
      return;
    }

    state.selectedKey = detailsKey(button.getAttribute("data-repo-full-name"), Number(button.getAttribute("data-pr-number")));
    state.reviewPanelOpen = false;
    state.closeConfirmOpen = false;
    state.adminMergeConfirmOpen = false;
    renderQueue();
    renderWorkspace();
    updateFilterSummary();
    syncQueueModeUi();
    syncAdvancedFilterUi();
    syncRefreshTelemetryUi();

    if (!selectedDetails()?.summaryLoaded) {
      loadSelectedDetails();
      return;
    }

    ensureSelectedWorkspaceData();
  });

  workspaceNode.addEventListener("click", (event) => {
    const reviewOpen = event.target.closest("[data-review-open]");
    if (reviewOpen) {
      workspaceDialogReturnSelector = "[data-review-open]";
      state.reviewPanelOpen = true;
      renderWorkspace();
      focusWorkspaceDialog();
      return;
    }

    const reviewToggle = event.target.closest("[data-review-toggle]");
    if (reviewToggle) {
      state.reviewPanelOpen = !state.reviewPanelOpen;
      renderWorkspace();
      return;
    }

    const reviewClose = event.target.closest("[data-review-close]");
    if (reviewClose) {
      closeReviewPanel({ restoreFocus: true });
      return;
    }

    const closeConfirmCancel = event.target.closest("[data-close-confirm-cancel]");
    if (closeConfirmCancel) {
      closeCloseConfirm({ restoreFocus: true });
      return;
    }

    const adminMergeConfirmCancel = event.target.closest("[data-admin-merge-confirm-cancel]");
    if (adminMergeConfirmCancel) {
      closeAdminMergeConfirm({ restoreFocus: true });
      return;
    }

    const mergeButton = event.target.closest("[data-merge-pr]");
    if (mergeButton) {
      const details = selectedDetails();
      if (details) {
        const mergeConfig = mergeButtonConfig(details);
        if (mergeConfig.adminOnly) {
          workspaceDialogReturnSelector = "[data-merge-pr]";
          state.adminMergeConfirmOpen = true;
          renderWorkspace();
          focusWorkspaceDialog();
          return;
        }
        submitPullRequestAction(details, "merge");
      }
      return;
    }

    const closeButton = event.target.closest("[data-close-pr]");
    if (closeButton) {
      workspaceDialogReturnSelector = "[data-close-pr]";
      state.closeConfirmOpen = true;
      renderWorkspace();
      focusWorkspaceDialog();
      return;
    }

    const closeConfirmAccept = event.target.closest("[data-close-confirm-accept]");
    if (closeConfirmAccept) {
      const details = selectedDetails();
      if (details) {
        submitPullRequestAction(details, "close");
      }
      return;
    }

    const adminMergeConfirmAccept = event.target.closest("[data-admin-merge-confirm-accept]");
    if (adminMergeConfirmAccept) {
      const details = selectedDetails();
      if (details) {
        submitPullRequestAction(details, "merge");
      }
      return;
    }

    const updateBranchButton = event.target.closest("[data-update-branch]");
    if (updateBranchButton) {
      const details = selectedDetails();
      if (details) {
        submitPullRequestAction(details, "update");
      }
      return;
    }

      const workspaceTabButton = event.target.closest("[data-workspace-tab]");
    if (workspaceTabButton) {
      const pr = selectedPr();
      if (!pr) {
        return;
      }
      const nextTab = workspaceTabButton.getAttribute("data-workspace-tab");
      state.activeWorkspaceTabByPr.set(detailsKey(pr.repoFullName, pr.number), nextTab);
      renderWorkspace();
      if (nextTab === "conversation") {
        ensurePullRequestActivity(pr.repoFullName, pr.number, { fresh: true }).catch(() => {});
      } else {
        ensurePullRequestFiles(pr.repoFullName, pr.number, { render: false }).catch(() => {});
      }
      return;
    }

    const fileButton = event.target.closest("[data-select-file]");
    if (fileButton) {
      const pr = selectedPr();
      if (!pr) {
        return;
      }
      const fileName = fileButton.getAttribute("data-file-name");
      state.activeFileByPr.set(detailsKey(pr.repoFullName, pr.number), fileName);
      syncActiveFileNav();
      const section = workspaceNode.querySelector(`[data-file-section][data-file-name="${CSS.escape(fileName)}"]`);
      section?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }

    const conversationButton = event.target.closest("[data-select-conversation]");
    if (conversationButton) {
      const pr = selectedPr();
      if (!pr) {
        return;
      }
      const conversationId = conversationButton.getAttribute("data-conversation-id");
      state.activeConversationByPr.set(detailsKey(pr.repoFullName, pr.number), conversationId);
      syncActiveConversationNav();
      const section = workspaceNode.querySelector(`[data-conversation-section][data-conversation-id="${CSS.escape(conversationId)}"]`);
      section?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }

    const fileHeaderToggle = event.target.closest("[data-toggle-file-header]");
    if (fileHeaderToggle) {
      const fileState = fileHeaderToggle.getAttribute("data-file-state-key");
      const fileName = fileHeaderToggle.getAttribute("data-file-name");
      const details = selectedDetails();
      if (!details || !fileState || !fileName) {
        return;
      }
      if (state.collapsedFiles.has(fileState)) {
        state.collapsedFiles.delete(fileState);
        state.expandedLargeFiles.add(fileState);
      } else {
        state.collapsedFiles.add(fileState);
      }
      renderWorkspace();
      requestAnimationFrame(() => {
        const section = workspaceNode.querySelector(`[data-file-section][data-file-name="${CSS.escape(fileName)}"]`);
        section?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
      return;
    }

    const cancelReview = event.target.closest("[data-cancel-review]");
    if (cancelReview) {
      const repo = cancelReview.getAttribute("data-repo-full-name");
      const number = Number(cancelReview.getAttribute("data-pr-number"));
      resetPendingReview(repo, number);
      renderWorkspace();
      return;
    }

    const inlineModeButton = event.target.closest("[data-inline-submit-mode]");
    if (inlineModeButton) {
      const form = inlineModeButton.closest("[data-inline-comment-form]");
      if (form) {
        form.dataset.inlineSubmitMode = inlineModeButton.getAttribute("data-inline-submit-mode") || "comment";
      }
      return;
    }

    const inlineToggle = event.target.closest("[data-inline-comment-trigger], [data-inline-comment-focus]");
    if (inlineToggle) {
      const patchLine = inlineToggle.closest("[data-patch-line]");
      const thread = patchLine?.querySelector(".patch-line-thread");
      const composer = patchLine?.querySelector("[data-inline-comment-composer]");
      const textarea = composer?.querySelector('textarea[name="body"]');
      if (composer) {
        composer.hidden = !composer.hidden;
      }
      if (thread) {
        const hasComments = Boolean(thread.querySelector(".inline-comment-thread"));
        thread.hidden = !hasComments && Boolean(composer?.hidden);
      }
      if (patchLine && thread) {
        patchLine.classList.toggle("has-inline-thread", !thread.hidden);
      }
      if (composer && !composer.hidden) {
        textarea?.focus();
      }
      return;
    }

    const inlineCancel = event.target.closest("[data-inline-comment-cancel]");
    if (inlineCancel) {
      const patchLine = inlineCancel.closest("[data-patch-line]");
      const thread = patchLine?.querySelector(".patch-line-thread");
      const composer = inlineCancel.closest("[data-inline-comment-composer]");
      const statusNode = composer?.querySelector("[data-inline-comment-status]");
      const textarea = composer?.querySelector('textarea[name="body"]');
      if (composer) {
        composer.hidden = true;
      }
      if (statusNode) {
        statusNode.textContent = "";
      }
      if (textarea) {
        textarea.value = "";
      }
      if (thread) {
        const hasComments = Boolean(thread.querySelector(".inline-comment-thread"));
        thread.hidden = !hasComments;
      }
      if (patchLine && thread) {
        patchLine.classList.toggle("has-inline-thread", !thread.hidden);
      }
    }
  });

  window.addEventListener("scroll", updateActiveNavigatorFromScroll, { passive: true });

  queueStripNode?.addEventListener("click", (event) => {
    const toggle = event.target.closest("[data-queue-toggle]");
    if (toggle && !event.target.closest("[data-filter-menu-toggle]")) {
      state.queueMode = state.queueMode === "expanded" ? "compact" : "expanded";
      renderAll();
      return;
    }

    const loadMore = event.target.closest("[data-queue-load-more]");
    if (loadMore) {
      state.queueVisibleCount += QUEUE_PAGE_SIZE;
      renderQueue();
      syncQueueModeUi();
    }
  });

  workspaceNode.addEventListener("click", (event) => {
    const button = event.target.closest("[data-review-action]");
    if (!button) {
      return;
    }

    const form = button.closest("[data-review-form]");
    if (form) {
      form.dataset.pendingAction = button.getAttribute("data-review-action") || "COMMENT";
    }
  });

  document.addEventListener("submit", async (event) => {
    const inlineForm = event.target.closest("[data-inline-comment-form]");
    if (inlineForm) {
      event.preventDefault();

      const payload = {
        repo: inlineForm.getAttribute("data-repo-full-name"),
        number: Number(inlineForm.getAttribute("data-pr-number")),
        commitId: inlineForm.getAttribute("data-commit-id"),
        path: inlineForm.getAttribute("data-path"),
        position: Number(inlineForm.getAttribute("data-position")),
        line: Number(inlineForm.getAttribute("data-line")),
        side: inlineForm.getAttribute("data-side"),
        body: inlineForm.querySelector('textarea[name="body"]')?.value || ""
      };
      const statusNode = inlineForm.querySelector("[data-inline-comment-status]");
      const pendingReview = getPendingReview(payload.repo, payload.number);
      const trimmedBody = String(payload.body || "").trim();
      const submitMode = inlineForm.dataset.inlineSubmitMode || (pendingReview.active ? "review" : "comment");

      if (!trimmedBody) {
        if (statusNode) {
          statusNode.textContent = "A comment is required.";
        }
        return;
      }
      payload.body = trimmedBody;

      if (submitMode === "review" || pendingReview.active) {
        const review = ensurePendingReview(payload.repo, payload.number);
        review.active = true;
        review.comments.push({
          path: payload.path,
          position: Number.isFinite(payload.position) && payload.position > 0 ? payload.position : null,
          line: Number.isFinite(payload.line) && payload.line > 0 ? payload.line : null,
          side: payload.side || null,
          body: payload.body,
          createdAt: new Date().toISOString(),
          author: "Pending",
          authorAvatarUrl: ""
        });
        renderWorkspace();
        return;
      }

      if (statusNode) {
        statusNode.textContent = "Submitting inline comment…";
      }

      try {
        const response = await fetch("/api/pull-request-inline-comment", {
          method: "POST",
          credentials: "same-origin",
          headers: csrfHeaders({
            "Content-Type": "application/json"
          }),
          body: JSON.stringify(payload)
        });
        const result = await readApiResponse(response);
        if (!response.ok) {
          throw new Error(result?.error || "Failed to submit inline comment.");
        }

        const details = state.detailsCache.get(detailsKey(payload.repo, payload.number));
        if (details) {
          details.inlineComments = details.inlineComments || [];
          details.inlineComments.push({
            id: result.comment.id,
            path: result.comment.path,
            position: result.comment.position,
            line: result.comment.line,
            side: result.comment.side,
            body: payload.body,
            createdAt: result.comment.createdAt,
            url: result.comment.htmlUrl,
            author: result.comment.author,
            authorAvatarUrl: result.comment.authorAvatarUrl
          });
        }

        await refreshSelectedPullRequestDetails({ fresh: true });
      } catch (error) {
        if (statusNode) {
          statusNode.textContent = error.message;
        }
      }
      return;
    }

    const form = event.target.closest("[data-review-form]");
    if (!form) {
      return;
    }

    event.preventDefault();

    const repo = form.getAttribute("data-repo-full-name");
    const number = Number(form.getAttribute("data-pr-number"));
    const action = form.dataset.pendingAction || "COMMENT";
    const body = form.querySelector('textarea[name="body"]')?.value || "";
    const statusNode = form.querySelector("[data-review-status]");
    const pendingReview = getPendingReview(repo, number);
    const trimmedBody = String(body || "").trim();

    if (statusNode) {
      statusNode.textContent = "Submitting review…";
    }

    try {
      const response = await fetch("/api/pull-request-review", {
        method: "POST",
        credentials: "same-origin",
        headers: csrfHeaders({
          "Content-Type": "application/json"
        }),
        body: JSON.stringify({
          repo,
          number,
          action,
          body: trimmedBody,
          comments: pendingReview.active ? pendingReview.comments : []
        })
      });

      const result = await readApiResponse(response);
      if (!response.ok) {
        throw new Error(result?.error || "Failed to submit review.");
      }

      const details = state.detailsCache.get(detailsKey(repo, number));
      if (details && pendingReview.active) {
        details.inlineComments = details.inlineComments || [];
        pendingReview.comments.forEach((comment, index) => {
          details.inlineComments.push({
            id: `pending-submitted-${index}-${Date.now()}`,
            path: comment.path,
            position: comment.position,
            line: comment.line,
            side: comment.side,
            body: comment.body,
            createdAt: new Date().toISOString(),
            author: "You",
            authorAvatarUrl: state.dashboard.viewer?.avatarUrl || ""
          });
        });
      }

      resetPendingReview(repo, number);
      await refreshSelectedPullRequestDetails({ fresh: true });

      const nextStatusNode = workspaceNode.querySelector("[data-review-status]");
      if (nextStatusNode) {
        nextStatusNode.textContent = `${action.replaceAll("_", " ").toLowerCase()} submitted`;
      }
    } catch (error) {
      if (statusNode) {
        statusNode.textContent = error.message;
      }
    }
  });

  searchNode?.addEventListener("input", () => {
    state.advancedFiltersError = "";
    state.filters.search = searchNode.value;
    renderAll();
  });

  filterMenuToggleNode?.addEventListener("click", () => {
    if (filterMenuNode?.hidden === false) {
      closeFilterMenu({ restoreFocus: true });
      return;
    }

    openFilterMenu();
  });

  document.addEventListener("click", (event) => {
    if (!filterMenuNode || !filterMenuToggleNode || filterMenuNode.hidden) {
      return;
    }

    if (event.target.closest("[data-filter-menu]") || event.target.closest("[data-filter-menu-toggle]")) {
      return;
    }

    closeFilterMenu();
  });

  refreshMenuToggleNode?.addEventListener("click", () => {
    if (refreshMenuNode?.hidden === false) {
      closeRefreshMenu({ restoreFocus: true });
      return;
    }

    openRefreshMenu();
  });

  document.addEventListener("click", (event) => {
    if (!refreshMenuNode || !refreshMenuToggleNode || refreshMenuNode.hidden) {
      return;
    }

    if (event.target.closest("[data-refresh-menu]") || event.target.closest("[data-refresh-menu-toggle]")) {
      return;
    }

    closeRefreshMenu();
  });

  document.addEventListener("focusin", (event) => {
    if (filterMenuNode && !filterMenuNode.hidden) {
      const insideFilterMenu = event.target.closest("[data-filter-menu]") || event.target.closest("[data-filter-menu-toggle]");
      if (!insideFilterMenu) {
        closeFilterMenu();
      }
    }

    if (refreshMenuNode && !refreshMenuNode.hidden) {
      const insideRefreshMenu = event.target.closest("[data-refresh-menu]") || event.target.closest("[data-refresh-menu-toggle]");
      if (!insideRefreshMenu) {
        closeRefreshMenu();
      }
    }
  });

  document.addEventListener("keydown", (event) => {
    const dialogNode = activeWorkspaceDialogNode();
    if (dialogNode) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeActiveWorkspaceDialog({ restoreFocus: true });
        return;
      }

      if (event.key === "Tab") {
        const focusable = focusableElements(dialogNode);
        if (!focusable.length) {
          event.preventDefault();
          dialogNode.focus();
          return;
        }

        if (!dialogNode.contains(document.activeElement)) {
          event.preventDefault();
          focusFirstElement(dialogNode);
          return;
        }

        const firstNode = focusable[0];
        const lastNode = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === firstNode) {
          event.preventDefault();
          focusLastElement(dialogNode);
          return;
        }

        if (!event.shiftKey && document.activeElement === lastNode) {
          event.preventDefault();
          focusFirstElement(dialogNode);
        }
      }
      return;
    }

    if (event.key === "Escape" && filterMenuNode && !filterMenuNode.hidden) {
      event.preventDefault();
      closeFilterMenu({ restoreFocus: true });
      return;
    }

    if (event.key === "Escape" && refreshMenuNode && !refreshMenuNode.hidden) {
      event.preventDefault();
      closeRefreshMenu({ restoreFocus: true });
    }
  });

  document.addEventListener("change", async (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) {
      return;
    }

    if (target.name === "filter-review") {
      state.filters.review = new Set(checkedFilterValues("filter-review"));
      renderAll();
      return;
    }

    if (target.name === "filter-checks") {
      state.filters.checks = new Set(checkedFilterValues("filter-checks"));
      renderAll();
      return;
    }

    if (target.name === "filter-assignment") {
      state.filters.assignedToMe = target.checked;
      renderAll();
      return;
    }

    if (target.name === "filter-sort") {
      state.advancedFiltersError = "";
      state.filters.sort = target.value;
      renderAll();
      return;
    }

    if (target.name === "filter-org") {
      state.advancedFiltersError = "";
      const selected = new Set(checkedFilterValues("filter-org"));
      if (!selected.size) {
        state.filters.orgs = new Set(state.dashboard.orgOptions || []);
        renderOrgFilterOptions(state.dashboard.orgOptions || [], state.filters.orgs);
        renderAll();
        return;
      }

      state.filters.orgs = selected;
      renderOrgFilterOptions(state.dashboard.orgOptions || [], state.filters.orgs);

      if (state.filters.orgs.size === 1) {
        const [org] = [...state.filters.orgs];
        await refreshDashboard(org);
        return;
      }

      if (state.filters.orgs.size === (state.dashboard.orgOptions || []).length) {
        await refreshDashboard("all");
        return;
      }

      renderAll();
    }
  });

  const savedRefreshState = readRefreshStorageValue();
  setAutoRefreshInterval(savedRefreshState);
  syncRefreshTelemetryUi();
  refreshTelemetryTimer = window.setInterval(syncRefreshTelemetryUi, 1000);

  refreshSelectNode?.addEventListener("change", () => {
    setAutoRefreshInterval(refreshSelectNode.value);
  });

  refreshNowNode?.addEventListener("click", () => {
    refreshDashboard("all");
    if (refreshMenuNode && refreshMenuToggleNode) {
      refreshMenuNode.hidden = true;
      refreshMenuToggleNode.setAttribute("aria-expanded", "false");
    }
  });

  if (includeAdvancedMetadataNode) {
    state.includeAdvancedMetadata = true;
    includeAdvancedMetadataNode.checked = true;
    includeAdvancedMetadataNode.disabled = true;
    includeAdvancedMetadataNode.addEventListener("change", () => {
      includeAdvancedMetadataNode.checked = true;
    });
  }

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      scheduleAdvancedMetadataLoad();
    }
  });

  renderOrgFilterOptions(state.dashboard.orgOptions || [], state.filters.orgs);
  renderAll();
  reportNavigationPerformanceMilestones();
})();
