(function () {
  const page = document.body.dataset.page;
  if (page !== "pull-requests") {
    return;
  }

  const initialDataNode = document.getElementById("initial-dashboard-data");
  const listNode = document.querySelector("[data-pr-list]");
  const workspaceNode = document.querySelector("[data-workspace]");
  const refreshSelectNode = document.querySelector("[data-refresh-select]");
  const searchNode = document.querySelector("[data-filter-search]");
  const filterMenuToggleNode = document.querySelector("[data-filter-menu-toggle]");
  const filterMenuNode = document.querySelector("[data-filter-menu]");
  const orgOptionsNode = document.querySelector("[data-filter-org-options]");
  const resultsMetaNode = document.querySelector("[data-results-meta]");

  if (!initialDataNode || !listNode || !workspaceNode) {
    return;
  }

  const iconSvg = {
    open: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13Zm0 1.5a5 5 0 1 1 0 10A5 5 0 0 1 8 3Z"></path><path d="M8 4.75a.75.75 0 0 1 .75.75v2.75h2.75a.75.75 0 0 1 0 1.5H8a.75.75 0 0 1-.75-.75V5.5A.75.75 0 0 1 8 4.75Z"></path></svg>',
    approved: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13.78 4.22a.75.75 0 0 1 0 1.06l-6.25 6.25a.75.75 0 0 1-1.06 0L2.22 7.28a.75.75 0 1 1 1.06-1.06L7 9.94l5.72-5.72a.75.75 0 0 1 1.06 0Z"></path></svg>',
    changes: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.72 3.72a.75.75 0 0 1 1.06 0L8 6.94l3.22-3.22a.75.75 0 1 1 1.06 1.06L9.06 8l3.22 3.22a.75.75 0 1 1-1.06 1.06L8 9.06l-3.22 3.22a.75.75 0 1 1-1.06-1.06L6.94 8 3.72 4.78a.75.75 0 0 1 0-1.06Z"></path></svg>',
    draft: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 1.75A1.75 1.75 0 0 1 4.25 0h7.5A1.75 1.75 0 0 1 13.5 1.75v12.5A1.75 1.75 0 0 1 11.75 16h-7.5A1.75 1.75 0 0 1 2.5 14.25V1.75Zm1.75-.25a.25.25 0 0 0-.25.25v12.5c0 .138.112.25.25.25h7.5a.25.25 0 0 0 .25-.25V1.75a.25.25 0 0 0-.25-.25h-7.5Z"></path><path d="M5.75 4.75a.75.75 0 0 1 .75-.75h3a.75.75 0 0 1 0 1.5h-3a.75.75 0 0 1-.75-.75Zm0 3.5A.75.75 0 0 1 6.5 7.5h3a.75.75 0 0 1 0 1.5h-3a.75.75 0 0 1-.75-.75Zm.75 2.75a.75.75 0 0 0 0 1.5h1.5a.75.75 0 0 0 0-1.5H6.5Z"></path></svg>',
    review: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.75 2A1.75 1.75 0 0 0 0 3.75v6.5C0 11.216.784 12 1.75 12H4.5v3.25a.75.75 0 0 0 1.238.57L9.8 12h4.45A1.75 1.75 0 0 0 16 10.25v-6.5A1.75 1.75 0 0 0 14.25 2H1.75Zm0 1.5h12.5a.25.25 0 0 1 .25.25v6.5a.25.25 0 0 1-.25.25H9.5a.75.75 0 0 0-.52.21L6 13.44V11.25a.75.75 0 0 0-.75-.75h-3.5a.25.25 0 0 1-.25-.25v-6.5a.25.25 0 0 1 .25-.25Z"></path></svg>',
    checks: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 0a5.5 5.5 0 0 0-5.236 7.178c.11.354.034.74-.166 1.05L1.13 10.64a1.75 1.75 0 0 0 1.48 2.69h1.741a.75.75 0 0 1 .62.328l1.246 1.869A1.75 1.75 0 0 0 9.136 15h1.364A5.5 5.5 0 0 0 8 0Zm3.28 6.28-3.25 3.25a.75.75 0 0 1-1.06 0L5.22 7.78a.75.75 0 0 1 1.06-1.06L7.5 7.94l2.72-2.72a.75.75 0 0 1 1.06 1.06Z"></path></svg>',
    comment: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.75 2A1.75 1.75 0 0 0 0 3.75v6.5C0 11.216.784 12 1.75 12H4.5v3.25a.75.75 0 0 0 1.238.57L9.8 12h4.45A1.75 1.75 0 0 0 16 10.25v-6.5A1.75 1.75 0 0 0 14.25 2H1.75Z"></path></svg>',
    clock: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM3 8a5 5 0 1 1 5 5 5 5 0 0 1-5-5Zm5.75-2.5a.75.75 0 0 0-1.5 0v2.69l-1.72 1.72a.75.75 0 1 0 1.06 1.06l1.94-1.94a.75.75 0 0 0 .22-.53V5.5Z"></path></svg>',
    code: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M9.78 3.22a.75.75 0 0 1 1.06 0l4.25 4.25a.75.75 0 0 1 0 1.06l-4.25 4.25a.75.75 0 1 1-1.06-1.06L13.47 8 9.78 4.28a.75.75 0 0 1 0-1.06Zm-3.56 0a.75.75 0 0 1 0 1.06L2.53 8l3.69 3.72a.75.75 0 1 1-1.06 1.06L.91 8.53a.75.75 0 0 1 0-1.06l4.25-4.25a.75.75 0 0 1 1.06 0Z"></path></svg>'
  };

  const state = {
    dashboard: JSON.parse(initialDataNode.textContent),
    selectedKey: null,
    detailsCache: new Map(),
    activeFileByPr: new Map(),
    pendingReviews: new Map(),
    refreshInFlight: false,
    filters: {
      search: "",
      orgs: new Set(),
      review: new Set(["approved", "needs review", "changes requested", "draft"]),
      checks: new Set(["passing", "pending", "failing", "missing"]),
      sort: "last-activity"
    }
  };

  state.filters.orgs = new Set(state.dashboard.orgOptions || []);

  const REFRESH_STORAGE_KEY = "octo-pane-auto-refresh-seconds";
  const MIN_REFRESH_SECONDS = 30;
  let refreshTimer = null;

  function escapeHtml(value) {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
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
      case "draft":
      case "pending":
        return "badge pending";
      case "missing":
        return "badge missing";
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
      case "pending":
        return iconSvg.review;
      case "draft":
        return iconSvg.draft;
      default:
        return iconSvg.open;
    }
  }

  function formatRelativeDays(days) {
    if (days === 0) return "today";
    if (days === 1) return "1 day ago";
    return `${days} days ago`;
  }

  function formatLastActivity(isoString, days) {
    return `${formatRelativeDays(days)} · ${new Date(isoString).toLocaleDateString()}`;
  }

  function detailsKey(repoFullName, number) {
    return `${repoFullName}#${number}`;
  }

  function selectedPr() {
    const pullRequests = filteredPullRequests();
    return pullRequests.find((pr) => detailsKey(pr.repoFullName, pr.number) === state.selectedKey) || null;
  }

  function selectedDetails() {
    return state.selectedKey ? state.detailsCache.get(state.selectedKey) || null : null;
  }

  function checkedFilterValues(name) {
    return [...document.querySelectorAll(`input[name="${name}"]:checked`)].map((input) => input.value);
  }

  function renderOrgFilterOptions(orgOptions, selectedOrgs) {
    if (!orgOptionsNode) {
      return;
    }

    orgOptionsNode.innerHTML = orgOptions.map((orgName) => `
      <label class="filter-option">
        <input type="checkbox" name="filter-org" value="${escapeHtml(orgName)}"${selectedOrgs.has(orgName) ? " checked" : ""} />
        <span>${escapeHtml(orgName)}</span>
      </label>
    `).join("");
  }

  function updateFilterSummary() {
    if (!filterMenuToggleNode) {
      return;
    }

    const activeBits = [];
    if (state.filters.orgs.size !== (state.dashboard.orgOptions || []).length) activeBits.push(`${state.filters.orgs.size} orgs`);
    if (state.filters.review.size !== 4) activeBits.push(`${state.filters.review.size} review`);
    if (state.filters.checks.size !== 4) activeBits.push(`${state.filters.checks.size} checks`);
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

    const filtered = state.dashboard.pullRequests.filter((pr) => {
      const orgName = pr.repoFullName.split("/")[0];
      if (state.filters.orgs.size && !state.filters.orgs.has(orgName)) {
        return false;
      }
      if (state.filters.review.size && !state.filters.review.has(pr.reviewState)) {
        return false;
      }
      if (state.filters.checks.size && !state.filters.checks.has(pr.checksState)) {
        return false;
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

  function ensureSelectedPullRequest() {
    const pullRequests = filteredPullRequests();
    if (!pullRequests.length) {
      state.selectedKey = null;
      return;
    }

    if (!state.selectedKey || !pullRequests.some((pr) => detailsKey(pr.repoFullName, pr.number) === state.selectedKey)) {
      state.selectedKey = detailsKey(pullRequests[0].repoFullName, pullRequests[0].number);
    }
  }

  function renderQueueItem(pr) {
    const key = detailsKey(pr.repoFullName, pr.number);
    const selected = key === state.selectedKey;
    const orgName = pr.repoFullName.split("/")[0];

    return `<button class="queue-item${selected ? " selected" : ""}" type="button" data-select-pr data-repo-full-name="${escapeHtml(pr.repoFullName)}" data-pr-number="${pr.number}" aria-pressed="${selected ? "true" : "false"}">
      <div class="queue-item-top">
        <span class="queue-item-repo">${escapeHtml(pr.repo)}</span>
        <span class="queue-item-number">#${pr.number}</span>
      </div>
      <div class="queue-item-title">${escapeHtml(pr.title)}</div>
      <div class="queue-item-meta">
        <span class="${badgeClass(pr.reviewState)}"><span class="octicon">${badgeIcon(pr.reviewState)}</span>${escapeHtml(humanizeStatus(pr.reviewState))}</span>
        <span class="${badgeClass(pr.checksState)}"><span class="octicon">${badgeIcon(pr.checksState)}</span>${escapeHtml(humanizeStatus(pr.checksState))}</span>
      </div>
      <div class="queue-item-subtle">
        <span>${escapeHtml(orgName)}</span>
        <span>${escapeHtml(pr.author)}</span>
        <span>${escapeHtml(formatLastActivity(pr.updatedAt, pr.idleDays))}</span>
      </div>
    </button>`;
  }

  function renderQueue() {
    const pullRequests = filteredPullRequests();

    if (!pullRequests.length) {
      listNode.innerHTML = '<div class="empty-state"><h3>No pull requests match these filters.</h3><p>Try widening the queue filters or picking another org.</p></div>';
      return;
    }

    listNode.innerHTML = pullRequests.map(renderQueueItem).join("");
  }

  function renderMarkdown(text) {
    const source = String(text || "").replace(/\r\n/g, "\n");
    if (!source.trim()) {
      return "";
    }

    function renderInline(value) {
      return escapeHtml(value)
        .replace(/`([^`]+)`/g, "<code>$1</code>")
        .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
        .replace(/\*([^*]+)\*/g, "<em>$1</em>")
        .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>');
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
        const fence = [];
        index += 1;
        while (index < lines.length && !lines[index].startsWith("```")) {
          fence.push(lines[index]);
          index += 1;
        }
        if (index < lines.length) {
          index += 1;
        }
        blocks.push(`<pre class="markdown-code-block"><code>${escapeHtml(fence.join("\n"))}</code></pre>`);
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
      blocks.push(`<p>${paragraph.map(renderInline).join("<br />")}</p>`);
    }

    return blocks.join("");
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
          ${comment.authorAvatarUrl ? `<img class="inline-comment-avatar" src="${escapeHtml(comment.authorAvatarUrl)}" alt="" />` : ""}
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

      return `<div class="patch-line patch-${line.kind}" data-patch-line>
        <div class="patch-line-gutter">
          <span class="patch-line-number">${line.leftNumber || ""}</span>
          <span class="patch-line-number">${line.rightNumber || ""}</span>
        </div>
        <button class="patch-line-code" type="button"${line.commentable ? ' data-inline-comment-focus' : " disabled"}>
          <span class="patch-line-text">${escapeHtml(line.text || " ")}</span>
        </button>
        ${line.commentable ? '<button class="inline-comment-trigger" type="button" data-inline-comment-trigger aria-label="Add comment">+</button>' : '<span class="inline-comment-trigger-spacer"></span>'}
        <div class="patch-line-thread">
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

  function renderReviewSidebar(pr, details) {
    const pendingReview = getPendingReview(details.repoFullName, details.pullNumber);
    const isOwnPullRequest = Boolean(state.dashboard.viewer?.login && details.author === state.dashboard.viewer.login);
    const reviewPlaceholder = pendingReview.active ? "Wrap up your review" : "Leave a summary comment";

    return `<aside class="review-sidebar">
      <div class="review-sidebar-sticky">
        <section class="workspace-card">
          <div class="workspace-card-header">
            <h3>Review</h3>
            <p>${pendingReview.comments.length} pending inline ${pendingReview.comments.length === 1 ? "comment" : "comments"}</p>
          </div>
          <div class="review-sidebar-stack">
            ${renderPendingReviewSummary(details)}
            <form class="review-form" data-review-form data-repo-full-name="${escapeHtml(details.repoFullName)}" data-pr-number="${details.pullNumber}">
              <textarea class="review-textarea" name="body" rows="6" placeholder="${reviewPlaceholder}"></textarea>
              <div class="review-actions">
                <button class="review-button review-comment" type="submit" data-review-action="COMMENT">Comment</button>
                <button class="review-button review-approve" type="submit" data-review-action="APPROVE"${isOwnPullRequest ? " disabled" : ""}>Approve</button>
                <button class="review-button review-request-changes" type="submit" data-review-action="REQUEST_CHANGES"${isOwnPullRequest ? " disabled" : ""}>Request changes</button>
              </div>
              <p class="review-status" data-review-status></p>
            </form>
            ${pendingReview.active ? `<button class="pending-review-cancel" type="button" data-cancel-review data-repo-full-name="${escapeHtml(details.repoFullName)}" data-pr-number="${details.pullNumber}">Cancel pending review</button>` : ""}
          </div>
        </section>
        <section class="workspace-card">
          <div class="workspace-card-header">
            <h3>Context</h3>
            <p>${escapeHtml(pr.repoFullName)}</p>
          </div>
          <dl class="pr-context-grid">
            <div><dt>Author</dt><dd>${escapeHtml(pr.author)}</dd></div>
            <div><dt>Branches</dt><dd>${escapeHtml(pr.headBranch)} -> ${escapeHtml(pr.baseBranch)}</dd></div>
            <div><dt>Changed files</dt><dd>${details.changedFiles}</dd></div>
            <div><dt>Diff size</dt><dd><span class="file-stats-add">+${details.additions}</span> <span class="file-stats-remove">-${details.deletions}</span></dd></div>
          </dl>
          <details class="description-disclosure"${details.body ? "" : " disabled"}>
            <summary>Description</summary>
            <div class="details-markdown">${details.body ? renderMarkdown(details.body) : '<p class="review-sidebar-empty">No description provided.</p>'}</div>
          </details>
        </section>
      </div>
    </aside>`;
  }

  function renderWorkspaceBody(pr, details) {
    const activeFileName = state.activeFileByPr.get(detailsKey(pr.repoFullName, pr.number)) || details.files[0]?.filename || "";
    const activeFile = details.files.find((file) => file.filename === activeFileName) || details.files[0] || null;

    if (activeFile && !state.activeFileByPr.has(detailsKey(pr.repoFullName, pr.number))) {
      state.activeFileByPr.set(detailsKey(pr.repoFullName, pr.number), activeFile.filename);
    }

    return `<div class="workspace-body">
      <div class="workspace-main">
        <section class="workspace-card workspace-header-card">
          <div class="workspace-header-top">
            <div>
              <p class="eyebrow">Focused Review</p>
              <h2><a href="${escapeHtml(pr.url)}" target="_blank" rel="noreferrer">${escapeHtml(pr.title)}</a></h2>
            </div>
            <a class="toolbar-chip external-link" href="${escapeHtml(pr.url)}" target="_blank" rel="noreferrer">Open on GitHub</a>
          </div>
          <div class="workspace-header-meta">
            <span class="${badgeClass(pr.reviewState)}"><span class="octicon">${badgeIcon(pr.reviewState)}</span>${escapeHtml(humanizeStatus(pr.reviewState))}</span>
            <span class="${badgeClass(pr.checksState)}"><span class="octicon">${badgeIcon(pr.checksState)}</span>${escapeHtml(humanizeStatus(pr.checksState))}</span>
            <span class="meta-pill"><span class="octicon">${iconSvg.comment}</span>${pr.commentCount} ${pr.commentCount === 1 ? "comment" : "comments"}</span>
            <span class="meta-pill"><span class="octicon">${iconSvg.clock}</span>${escapeHtml(formatLastActivity(pr.updatedAt, pr.idleDays))}</span>
          </div>
        </section>
        <div class="diff-layout">
          <section class="workspace-card file-nav-card">
            <div class="workspace-card-header">
              <h3>Files</h3>
              <p>${details.files.length}${details.truncatedFiles ? " of 25 shown" : ""}</p>
            </div>
            <div class="file-nav-list">${renderFileList(details, activeFile?.filename || "")}</div>
          </section>
          <section class="workspace-card diff-card">
            ${activeFile ? `
              <div class="workspace-card-header">
                <h3>${escapeHtml(activeFile.filename)}</h3>
                <p><span class="file-stats-add">+${activeFile.additions}</span> <span class="file-stats-remove">-${activeFile.deletions}</span></p>
              </div>
              ${renderPatch(details, activeFile)}
            ` : '<div class="empty-state"><h3>No previewable files.</h3><p>Select a pull request with changed files to start reviewing.</p></div>'}
          </section>
        </div>
      </div>
      ${renderReviewSidebar(pr, details)}
    </div>`;
  }

  function renderWorkspace() {
    const pr = selectedPr();
    if (!pr) {
      workspaceNode.innerHTML = '<div class="empty-state workspace-empty"><h2>No pull requests selected.</h2><p>The review workspace will appear here when the queue has results.</p></div>';
      return;
    }

    const details = selectedDetails();
    if (!details) {
      workspaceNode.innerHTML = `<div class="empty-state workspace-empty">
        <h2>${escapeHtml(pr.title)}</h2>
        <p>Loading files and review context…</p>
      </div>`;
      return;
    }

    workspaceNode.innerHTML = renderWorkspaceBody(pr, details);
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
      const response = await fetch(`/api/pull-request-details?repo=${encodeURIComponent(pr.repoFullName)}&number=${pr.number}`);
      const details = await response.json();
      if (!response.ok) {
        throw new Error(details.error || "Failed to load details.");
      }
      state.detailsCache.set(key, details);
      if (!state.activeFileByPr.has(key) && details.files[0]) {
        state.activeFileByPr.set(key, details.files[0].filename);
      }
      renderWorkspace();
    } catch (error) {
      workspaceNode.innerHTML = `<div class="empty-state workspace-empty"><h2>${escapeHtml(pr.title)}</h2><p>${escapeHtml(error.message)}</p></div>`;
    }
  }

  function renderAll() {
    ensureSelectedPullRequest();
    renderQueue();
    renderWorkspace();
    updateFilterSummary();

    const pullRequests = filteredPullRequests();
    if (resultsMetaNode) {
      const totalOrgs = (state.dashboard.orgOptions || []).length;
      const scopedLabel = state.filters.orgs.size === totalOrgs ? "across all orgs" : `in ${state.filters.orgs.size} orgs`;
      resultsMetaNode.textContent = `${pullRequests.length} pull requests ${scopedLabel}`;
    }

    if (state.selectedKey && !state.detailsCache.has(state.selectedKey)) {
      loadSelectedDetails();
    }
  }

  async function refreshDashboard(org = "all") {
    if (document.visibilityState !== "visible" || state.refreshInFlight) {
      return;
    }

    state.refreshInFlight = true;

    try {
      const suffix = org === "all" ? "" : `?org=${encodeURIComponent(org)}`;
      const response = await fetch(`/api/dashboard${suffix}`);
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Refresh failed.");
      }

      state.dashboard = data;
      if (data.orgOptions) {
        if (!state.filters.orgs.size) {
          state.filters.orgs = new Set(data.orgOptions);
        }
        renderOrgFilterOptions(data.orgOptions, state.filters.orgs);
      }
      renderAll();
    } catch (error) {
      console.error(error);
    } finally {
      state.refreshInFlight = false;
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
    renderAll();
  });

  workspaceNode.addEventListener("click", (event) => {
    const fileButton = event.target.closest("[data-select-file]");
    if (fileButton) {
      const pr = selectedPr();
      if (!pr) {
        return;
      }
      state.activeFileByPr.set(detailsKey(pr.repoFullName, pr.number), fileButton.getAttribute("data-file-name"));
      renderWorkspace();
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
      const composer = patchLine?.querySelector("[data-inline-comment-composer]");
      const textarea = composer?.querySelector('textarea[name="body"]');
      if (composer) {
        composer.hidden = false;
      }
      textarea?.focus();
      return;
    }

    const inlineCancel = event.target.closest("[data-inline-comment-cancel]");
    if (inlineCancel) {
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
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify(payload)
        });
        const result = await response.json();
        if (!response.ok) {
          throw new Error(result.error || "Failed to submit inline comment.");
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

        renderWorkspace();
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
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          repo,
          number,
          action,
          body: trimmedBody,
          comments: pendingReview.active ? pendingReview.comments : []
        })
      });

      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || "Failed to submit review.");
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
      renderWorkspace();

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
    state.filters.search = searchNode.value;
    renderAll();
  });

  filterMenuToggleNode?.addEventListener("click", () => {
    const nextExpanded = filterMenuToggleNode.getAttribute("aria-expanded") !== "true";
    filterMenuToggleNode.setAttribute("aria-expanded", nextExpanded ? "true" : "false");
    if (filterMenuNode) {
      filterMenuNode.hidden = !nextExpanded;
    }
  });

  document.addEventListener("click", (event) => {
    if (!filterMenuNode || !filterMenuToggleNode || filterMenuNode.hidden) {
      return;
    }

    if (event.target.closest("[data-filter-menu]") || event.target.closest("[data-filter-menu-toggle]")) {
      return;
    }

    filterMenuNode.hidden = true;
    filterMenuToggleNode.setAttribute("aria-expanded", "false");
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

    if (target.name === "filter-sort") {
      state.filters.sort = target.value;
      renderAll();
      return;
    }

    if (target.name === "filter-org") {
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

  const savedRefreshState = localStorage.getItem(REFRESH_STORAGE_KEY) || "off";
  setAutoRefreshInterval(savedRefreshState);

  refreshSelectNode?.addEventListener("change", () => {
    setAutoRefreshInterval(refreshSelectNode.value);
  });

  renderOrgFilterOptions(state.dashboard.orgOptions || [], state.filters.orgs);
  renderAll();
})();
