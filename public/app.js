(function () {
  const page = document.body.dataset.page;
  if (page !== "pull-requests") {
    return;
  }

  const initialDataNode = document.getElementById("initial-dashboard-data");
  const listNode = document.querySelector("[data-pr-list]");
  const refreshSelectNode = document.querySelector("[data-refresh-select]");
  const searchNode = document.querySelector("[data-filter-search]");
  const filterMenuToggleNode = document.querySelector("[data-filter-menu-toggle]");
  const filterMenuNode = document.querySelector("[data-filter-menu]");
  const orgOptionsNode = document.querySelector("[data-filter-org-options]");
  const resultsMetaNode = document.querySelector("[data-results-meta]");
  if (!initialDataNode || !listNode) {
    return;
  }

  const state = {
    dashboard: JSON.parse(initialDataNode.textContent),
    expandedKeys: new Set(),
    detailsCache: new Map(),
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

  const iconSvg = {
    open: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13Zm0 1.5a5 5 0 1 1 0 10A5 5 0 0 1 8 3Z"></path><path d="M8 4.75a.75.75 0 0 1 .75.75v2.75h2.75a.75.75 0 0 1 0 1.5H8a.75.75 0 0 1-.75-.75V5.5A.75.75 0 0 1 8 4.75Z"></path></svg>',
    approved: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13.78 4.22a.75.75 0 0 1 0 1.06l-6.25 6.25a.75.75 0 0 1-1.06 0L2.22 7.28a.75.75 0 1 1 1.06-1.06L7 9.94l5.72-5.72a.75.75 0 0 1 1.06 0Z"></path></svg>',
    changes: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.72 3.72a.75.75 0 0 1 1.06 0L8 6.94l3.22-3.22a.75.75 0 1 1 1.06 1.06L9.06 8l3.22 3.22a.75.75 0 1 1-1.06 1.06L8 9.06l-3.22 3.22a.75.75 0 1 1-1.06-1.06L6.94 8 3.72 4.78a.75.75 0 0 1 0-1.06Z"></path></svg>',
    draft: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 1.75A1.75 1.75 0 0 1 4.25 0h7.5A1.75 1.75 0 0 1 13.5 1.75v12.5A1.75 1.75 0 0 1 11.75 16h-7.5A1.75 1.75 0 0 1 2.5 14.25V1.75Zm1.75-.25a.25.25 0 0 0-.25.25v12.5c0 .138.112.25.25.25h7.5a.25.25 0 0 0 .25-.25V1.75a.25.25 0 0 0-.25-.25h-7.5Z"></path><path d="M5.75 4.75a.75.75 0 0 1 .75-.75h3a.75.75 0 0 1 0 1.5h-3a.75.75 0 0 1-.75-.75Zm0 3.5A.75.75 0 0 1 6.5 7.5h3a.75.75 0 0 1 0 1.5h-3a.75.75 0 0 1-.75-.75Zm.75 2.75a.75.75 0 0 0 0 1.5h1.5a.75.75 0 0 0 0-1.5H6.5Z"></path></svg>',
    review: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.75 2A1.75 1.75 0 0 0 0 3.75v6.5C0 11.216.784 12 1.75 12H4.5v3.25a.75.75 0 0 0 1.238.57L9.8 12h4.45A1.75 1.75 0 0 0 16 10.25v-6.5A1.75 1.75 0 0 0 14.25 2H1.75Zm0 1.5h12.5a.25.25 0 0 1 .25.25v6.5a.25.25 0 0 1-.25.25H9.5a.75.75 0 0 0-.52.21L6 13.44V11.25a.75.75 0 0 0-.75-.75h-3.5a.25.25 0 0 1-.25-.25v-6.5a.25.25 0 0 1 .25-.25Z"></path></svg>',
    checks: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 0a5.5 5.5 0 0 0-5.236 7.178c.11.354.034.74-.166 1.05L1.13 10.64a1.75 1.75 0 0 0 1.48 2.69h1.741a.75.75 0 0 1 .62.328l1.246 1.869A1.75 1.75 0 0 0 9.136 15h1.364A5.5 5.5 0 0 0 8 0Zm3.28 6.28-3.25 3.25a.75.75 0 0 1-1.06 0L5.22 7.78a.75.75 0 0 1 1.06-1.06L7.5 7.94l2.72-2.72a.75.75 0 0 1 1.06 1.06Z"></path></svg>',
    comment: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.75 2A1.75 1.75 0 0 0 0 3.75v6.5C0 11.216.784 12 1.75 12H4.5v3.25a.75.75 0 0 0 1.238.57L9.8 12h4.45A1.75 1.75 0 0 0 16 10.25v-6.5A1.75 1.75 0 0 0 14.25 2H1.75Z"></path></svg>',
    clock: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM3 8a5 5 0 1 1 5 5 5 5 0 0 1-5-5Zm5.75-2.5a.75.75 0 0 0-1.5 0v2.69l-1.72 1.72a.75.75 0 1 0 1.06 1.06l1.94-1.94a.75.75 0 0 0 .22-.53V5.5Z"></path></svg>'
  };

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

  function rerenderDetails(repoFullName, number) {
    const key = detailsKey(repoFullName, number);
    const details = state.detailsCache.get(key);
    const detailsNode = document.querySelector(`[data-pr-card][data-repo-full-name="${CSS.escape(repoFullName)}"][data-pr-number="${number}"] [data-details]`);
    if (!details || !detailsNode) {
      return;
    }

    detailsNode.innerHTML = renderDetails(
      details,
      key.replaceAll("/", "-").replaceAll("#", "-")
    );
    detailsNode.hidden = false;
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

  function renderDetails(details, detailsIdPrefix) {
    const pendingReview = getPendingReview(details.repoFullName, details.pullNumber);
    const isOwnPullRequest = Boolean(state.dashboard.viewer?.login && details.author === state.dashboard.viewer.login);
    const reviewPlaceholder = pendingReview.active ? "Leave a review summary" : "Add a review comment";
    const reviewMeta = pendingReview.active
      ? `<div class="pending-review-inline">
          <span>${pendingReview.comments.length} pending inline ${pendingReview.comments.length === 1 ? "comment" : "comments"}</span>
          <button class="pending-review-cancel" type="button" data-cancel-review data-repo-full-name="${escapeHtml(details.repoFullName)}" data-pr-number="${details.pullNumber}">Cancel review</button>
        </div>`
      : "";

    const body = details.body
      ? `<div class="details-pane details-description-pane"><div class="details-markdown"><p>${renderMarkdown(details.body)}</p></div></div>`
      : `<div class="details-pane details-description-pane"><p class="details-empty">No description provided.</p></div>`;

    const files = details.files
      .map((file, index) => {
        const patchId = `${detailsIdPrefix}-patch-${index}`;
        return `
        <article class="file-row" data-file-path="${escapeHtml(file.filename)}" data-commit-id="${escapeHtml(details.commitId)}">
          <div class="file-row-main">
            <div class="file-row-title">
              <strong>${escapeHtml(file.filename)}</strong>
              <span class="file-status">${escapeHtml(file.status)}</span>
            </div>
            <div class="file-row-actions">
              <div class="file-stats"><span class="file-stats-add">+${file.additions}</span><span class="file-stats-divider">|</span><span class="file-stats-remove">-${file.deletions}</span></div>
              <button class="patch-toggle" type="button" data-patch-toggle aria-expanded="false" aria-controls="${patchId}">
                Show preview
              </button>
            </div>
          </div>
          <div id="${patchId}" class="patch-container" data-patch="${escapeHtml(file.patch || "")}" hidden>
            ${renderPatch(file.patch, file.filename, details)}
          </div>
        </article>`;
      })
      .join("");

    return `
      <div class="details-summary">
        <span>${details.changedFiles} changed files</span>
        <span class="details-summary-delta"><span class="file-stats-add">+${details.additions}</span><span class="file-stats-divider">|</span><span class="file-stats-remove">-${details.deletions}</span></span>
      </div>
      ${body}
      <div class="details-pane">
        <div class="file-list">${files}</div>
        ${details.truncatedFiles ? '<p class="details-empty">Showing the first 25 files.</p>' : ""}
      </div>
      <div class="details-pane">
        <div class="details-pane-header review-pane-header">
          ${reviewMeta}
        </div>
        <form class="review-form" data-review-form data-repo-full-name="${escapeHtml(details.repoFullName)}" data-pr-number="${details.pullNumber}">
          <textarea class="review-textarea" name="body" rows="4" placeholder="${reviewPlaceholder}"></textarea>
          <div class="review-actions">
            <button class="review-button review-comment" type="submit" data-review-action="COMMENT">Comment</button>
            <button class="review-button review-approve" type="submit" data-review-action="APPROVE"${isOwnPullRequest ? " disabled" : ""}>Approve</button>
            <button class="review-button review-request-changes" type="submit" data-review-action="REQUEST_CHANGES"${isOwnPullRequest ? " disabled" : ""}>Request changes</button>
          </div>
          <p class="review-status" data-review-status></p>
        </form>
      </div>`;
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

  function renderInlineComposer(meta) {
    const pendingReview = getPendingReview(meta.repoFullName, meta.pullNumber);
    const details = state.detailsCache.get(detailsKey(meta.repoFullName, meta.pullNumber));
    const isOwnPullRequest = Boolean(state.dashboard.viewer?.login && details?.author === state.dashboard.viewer.login);
    const primaryLabel = pendingReview.active ? "Add review comment" : "Add single comment";
    return `<div class="inline-comment-composer" hidden data-inline-comment-composer>
      <form
        class="inline-comment-form"
        data-inline-comment-form
        data-repo-full-name="${escapeHtml(meta.repoFullName)}"
        data-pr-number="${meta.pullNumber}"
        data-commit-id="${escapeHtml(meta.commitId)}"
        data-path="${escapeHtml(meta.path)}"
        data-position="${meta.position}"
        data-line="${meta.line}"
        data-side="${meta.side}"
      >
        <textarea
          class="inline-comment-textarea"
          name="body"
          rows="3"
          placeholder="Leave an inline comment"
        ></textarea>
        <div class="inline-comment-actions">
          <button class="inline-comment-submit" type="submit" data-inline-submit-mode="comment">${primaryLabel}</button>
          ${pendingReview.active ? "" : `<button class="inline-comment-secondary" type="submit" data-inline-submit-mode="review"${isOwnPullRequest ? " disabled" : ""}>Start review</button>`}
          <button class="inline-comment-cancel" type="button" data-inline-comment-cancel>Cancel</button>
        </div>
        <p class="review-status" data-inline-comment-status></p>
      </form>
    </div>`;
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

  function renderInlineComments(details, path, line) {
    const comments = commentsForLine(details, path, line);
    if (!comments.length) {
      return "";
    }

    return `<div class="inline-comment-thread">${comments.map(renderInlineComment).join("")}</div>`;
  }

  function renderPatch(patch, path, details) {
    if (!patch) {
      return '<div class="patch-empty">Binary file or patch preview unavailable.</div>';
    }

    const lines = parsePatchLines(patch)
      .map((line, index) => {
        const className = `patch-line patch-${line.kind}`;
        const commentButton = line.commentable
          ? `<button
              class="inline-comment-trigger"
              type="button"
              data-inline-comment-trigger
              data-repo-full-name="${escapeHtml(details.repoFullName)}"
              data-pr-number="${details.pullNumber}"
              data-commit-id="${escapeHtml(details.commitId)}"
              data-path="${escapeHtml(path)}"
              data-position="${line.position}"
              data-line="${line.targetLine}"
              data-side="${line.targetSide}"
              aria-label="Comment on this line"
            >+</button>`
          : '<span class="inline-comment-trigger-spacer"></span>';

        const composer = line.commentable
          ? renderInlineComposer({
              repoFullName: details.repoFullName,
              pullNumber: details.pullNumber,
              commitId: details.commitId,
              path,
              position: line.position,
              line: line.targetLine,
              side: line.targetSide
            })
          : "";
        const thread = line.commentable ? renderInlineComments(details, path, line) : "";

        return `<div class="${className}" data-patch-line data-line-index="${index}">
          <div class="patch-line-main">
            ${commentButton}
            <span class="patch-line-number">${line.leftNumber || ""}</span>
            <span class="patch-line-number">${line.rightNumber || ""}</span>
            <button class="patch-line-code" type="button" ${line.commentable ? "data-inline-comment-focus" : "disabled"}>
              <code>${escapeHtml(line.text || " ")}</code>
            </button>
            <span class="inline-comment-trigger-spacer"></span>
          </div>
          ${thread}
          ${composer}
        </div>`;
      })
      .join("");

    return `<div class="patch-preview">${lines}</div>`;
  }

  function renderCard(pr) {
    return `<article class="pr-card" data-pr-card data-repo-full-name="${escapeHtml(pr.repoFullName)}" data-pr-number="${pr.number}">
      <div class="pr-card-top">
        <div class="pr-badges">
          <span class="badge open"><span class="octicon">${iconSvg.open}</span>Open</span>
          <span class="${badgeClass(pr.reviewState)}"><span class="octicon">${badgeIcon(pr.reviewState)}</span>${escapeHtml(humanizeStatus(pr.reviewState))}</span>
          <span class="${badgeClass(pr.checksState)}"><span class="octicon">${badgeIcon(pr.checksState)}</span>${escapeHtml(humanizeStatus(pr.checksState))}</span>
        </div>
        <span class="pr-number">#${pr.number}</span>
      </div>
      <div class="pr-card-body">
        <div class="pr-main">
          <h2><a href="${escapeHtml(pr.url)}" target="_blank" rel="noreferrer">${escapeHtml(pr.title)}</a></h2>
          <div class="pr-meta-row">
            <img class="avatar" src="${escapeHtml(pr.authorAvatarUrl)}" alt="" />
            <p><strong>${escapeHtml(pr.author)}</strong> wants to merge <strong>${escapeHtml(pr.headBranch)}</strong> into <strong>${escapeHtml(pr.baseBranch)}</strong></p>
          </div>
        </div>
        <div class="pr-meta-pills">
          <span><span class="octicon">${iconSvg.comment}</span>${pr.commentCount} ${pr.commentCount === 1 ? "comment" : "comments"}</span>
          <span><span class="octicon">${iconSvg.checks}</span>${escapeHtml(humanizeStatus(pr.checksState))}</span>
          <span><span class="octicon">${iconSvg.clock}</span>${escapeHtml(formatLastActivity(pr.updatedAt, pr.idleDays))}</span>
          <button class="details-toggle" type="button" data-details-toggle aria-expanded="false">Show details</button>
        </div>
      </div>
      <section class="pr-details" data-details hidden></section>
    </article>`;
  }

  function filteredPullRequests() {
    const { search, sort } = state.filters;
    const normalizedSearch = search.trim().toLowerCase();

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
      if (sort === "newest") {
        return new Date(right.createdAt) - new Date(left.createdAt);
      }
      if (sort === "repo") {
        return left.repo.localeCompare(right.repo) || new Date(right.updatedAt) - new Date(left.updatedAt);
      }
      return new Date(right.updatedAt) - new Date(left.updatedAt);
    });

    return filtered;
  }

  function attachHandlers() {
    document.querySelectorAll("[data-details-toggle]").forEach((button) => {
      button.addEventListener("click", async () => {
        const card = button.closest("[data-pr-card]");
        if (!card) return;
        const repoFullName = card.dataset.repoFullName;
        const number = Number(card.dataset.prNumber);
        const key = detailsKey(repoFullName, number);
        const detailsNode = card.querySelector("[data-details]");
        const expanded = button.getAttribute("aria-expanded") === "true";

        if (expanded) {
          button.setAttribute("aria-expanded", "false");
          button.textContent = "Show details";
          detailsNode.hidden = true;
          state.expandedKeys.delete(key);
          return;
        }

        state.expandedKeys.add(key);
        button.setAttribute("aria-expanded", "true");
        button.textContent = "Hide details";
        detailsNode.hidden = false;

        if (state.detailsCache.has(key)) {
          detailsNode.innerHTML = renderDetails(state.detailsCache.get(key), key.replaceAll("/", "-").replaceAll("#", "-"));
          return;
        }

        detailsNode.innerHTML = '<p class="details-empty">Loading details…</p>';
        try {
          const response = await fetch(`/api/pull-request-details?repo=${encodeURIComponent(repoFullName)}&number=${number}`);
          const details = await response.json();
          if (!response.ok) {
            throw new Error(details.error || "Failed to load details.");
          }
          state.detailsCache.set(key, details);
          detailsNode.innerHTML = renderDetails(details, key.replaceAll("/", "-").replaceAll("#", "-"));
        } catch (error) {
          detailsNode.innerHTML = `<p class="details-empty">${escapeHtml(error.message)}</p>`;
        }
      });
    });

  }

  document.addEventListener("click", (event) => {
    const inlineModeButton = event.target.closest("[data-inline-submit-mode]");
    if (inlineModeButton) {
      const form = inlineModeButton.closest("[data-inline-comment-form]");
      if (form) {
        form.dataset.inlineSubmitMode = inlineModeButton.getAttribute("data-inline-submit-mode") || "comment";
      }
    }

    const cancelReview = event.target.closest("[data-cancel-review]");
    if (cancelReview) {
      const repo = cancelReview.getAttribute("data-repo-full-name");
      const number = Number(cancelReview.getAttribute("data-pr-number"));
      resetPendingReview(repo, number);
      rerenderDetails(repo, number);
      return;
    }

    const inlineFocus = event.target.closest("[data-inline-comment-focus]");
    if (inlineFocus) {
      const patchLine = inlineFocus.closest("[data-patch-line]");
      const composer = patchLine?.querySelector("[data-inline-comment-composer]");
      const textarea = composer?.querySelector('textarea[name="body"]');
      if (composer) {
        composer.hidden = false;
      }
      textarea?.focus();
      return;
    }

    const button = event.target.closest("[data-patch-toggle]");
    if (!button) {
      const inlineToggle = event.target.closest("[data-inline-comment-trigger]");
      if (inlineToggle) {
        const patchLine = inlineToggle.closest("[data-patch-line]");
        const composer = patchLine?.querySelector("[data-inline-comment-composer]");
        const textarea = composer?.querySelector('textarea[name="body"]');
        if (composer) {
          composer.hidden = !composer.hidden;
          if (!composer.hidden) {
            textarea?.focus();
          }
        }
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
        return;
      }

      return;
    }

    const expanded = button.getAttribute("aria-expanded") === "true";
    const containerId = button.getAttribute("aria-controls");
    const container = containerId ? document.getElementById(containerId) : null;
    if (!container) {
      return;
    }

    button.setAttribute("aria-expanded", expanded ? "false" : "true");
    button.textContent = expanded ? "Show preview" : "Hide preview";
    container.hidden = expanded;
  });

  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-review-action]");
    if (!button) {
      return;
    }

    const form = button.closest("[data-review-form]");
    if (!form) {
      return;
    }

    form.dataset.pendingAction = button.getAttribute("data-review-action") || "COMMENT";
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
          position: payload.position,
          line: payload.line,
          side: payload.side,
          body: payload.body,
          createdAt: new Date().toISOString(),
          author: "Pending",
          authorAvatarUrl: ""
        });
        rerenderDetails(payload.repo, payload.number);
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

        const key = detailsKey(payload.repo, payload.number);
        const details = state.detailsCache.get(key);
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

        if (statusNode) {
          statusNode.textContent = "Inline comment submitted";
        }

        const textarea = inlineForm.querySelector('textarea[name="body"]');
        if (textarea) {
          textarea.value = "";
        }

        const patchContainer = inlineForm.closest(".patch-container");
        if (patchContainer && details) {
          const fileRow = patchContainer.closest(".file-row");
          const path = fileRow?.getAttribute("data-file-path") || "";
          patchContainer.innerHTML = renderPatch(
            patchContainer.dataset.patch || "",
            path,
            details
          );
        }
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

      if (statusNode) {
        statusNode.textContent = `${action.replaceAll("_", " ").toLowerCase()} submitted`;
      }

      const textarea = form.querySelector('textarea[name="body"]');
      if (textarea) {
        textarea.value = "";
      }
      if (pendingReview.active) {
        const details = state.detailsCache.get(detailsKey(repo, number));
        if (details) {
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
        rerenderDetails(repo, number);
      }
    } catch (error) {
      if (statusNode) {
        statusNode.textContent = error.message;
      }
    }
  });

  function hydrateExpandedCards() {
    for (const key of state.expandedKeys) {
      const [repoFullName, numberText] = key.split("#");
      const card = document.querySelector(`[data-pr-card][data-repo-full-name="${CSS.escape(repoFullName)}"][data-pr-number="${numberText}"]`);
      const button = card?.querySelector("[data-details-toggle]");
      if (button) {
        button.click();
      }
    }
  }

  function renderList() {
    const pullRequests = filteredPullRequests();
    listNode.innerHTML = pullRequests.map(renderCard).join("");
    updateFilterSummary();
    if (resultsMetaNode) {
      const totalOrgs = (state.dashboard.orgOptions || []).length;
      const scopedLabel = state.filters.orgs.size === totalOrgs ? "across all orgs" : `in ${state.filters.orgs.size} orgs`;
      resultsMetaNode.textContent = `${pullRequests.length} pull requests ${scopedLabel}`;
    }
    attachHandlers();
    hydrateExpandedCards();
  }

  async function refreshDashboard() {
    if (document.visibilityState !== "visible" || state.refreshInFlight) {
      return;
    }

    state.refreshInFlight = true;

    try {
      const response = await fetch("/api/dashboard");
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Refresh failed.");
      }
      state.dashboard = data;
      if (data.orgOptions) {
        renderOrgFilterOptions(data.orgOptions, state.filters.orgs.size ? state.filters.orgs : new Set(data.orgOptions));
      }
      renderList();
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
      refreshTimer = window.setInterval(refreshDashboard, Number(normalizedValue) * 1000);
    }
  }

  state.filters.orgs = new Set(checkedFilterValues("filter-org"));
  renderList();

  searchNode?.addEventListener("input", () => {
    state.filters.search = searchNode.value;
    renderList();
  });

  filterMenuToggleNode?.addEventListener("click", () => {
    const nextExpanded = filterMenuToggleNode.getAttribute("aria-expanded") !== "true";
    filterMenuToggleNode.setAttribute("aria-expanded", nextExpanded ? "true" : "false");
    if (filterMenuNode) {
      filterMenuNode.hidden = !nextExpanded;
    }
  });

  document.addEventListener("click", (event) => {
    if (!filterMenuNode || !filterMenuToggleNode) {
      return;
    }

    if (filterMenuNode.hidden) {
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
      renderList();
      return;
    }

    if (target.name === "filter-checks") {
      state.filters.checks = new Set(checkedFilterValues("filter-checks"));
      renderList();
      return;
    }

    if (target.name === "filter-sort") {
      state.filters.sort = target.value;
      renderList();
      return;
    }

    if (target.name === "filter-org") {
      const selected = new Set(checkedFilterValues("filter-org"));
      if (!selected.size) {
        state.filters.orgs = new Set(state.dashboard.orgOptions || []);
        renderOrgFilterOptions(state.dashboard.orgOptions || [], state.filters.orgs);
        return;
      }

      state.filters.orgs = selected;
      renderOrgFilterOptions(state.dashboard.orgOptions || [], state.filters.orgs);
      renderList();
      if (state.filters.orgs.size === 1) {
        const [org] = [...state.filters.orgs];
        try {
          const response = await fetch(`/api/dashboard?org=${encodeURIComponent(org)}`);
          const data = await response.json();
          if (!response.ok) {
            throw new Error(data.error || "Failed to load org data.");
          }
          state.dashboard = data;
          renderOrgFilterOptions(data.orgOptions || [], state.filters.orgs);
          renderList();
        } catch (error) {
          console.error(error);
        }
      } else if (state.filters.orgs.size === (state.dashboard.orgOptions || []).length) {
        try {
          const response = await fetch("/api/dashboard?org=all");
          const data = await response.json();
          if (!response.ok) {
            throw new Error(data.error || "Failed to load org data.");
          }
          state.dashboard = data;
          renderOrgFilterOptions(data.orgOptions || [], state.filters.orgs);
          renderList();
        } catch (error) {
          console.error(error);
        }
      }
    }
  });

  const savedRefreshState = localStorage.getItem(REFRESH_STORAGE_KEY) || "off";
  setAutoRefreshInterval(savedRefreshState);

  refreshSelectNode?.addEventListener("change", () => {
    setAutoRefreshInterval(refreshSelectNode.value);
  });
})();
