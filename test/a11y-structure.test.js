import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const serverSource = readFileSync(join(repoRoot, "src/server.js"), "utf8");
const appSource = readFileSync(join(repoRoot, "public/app.js"), "utf8");

test("queue search input has a programmatic label", () => {
  assert.match(serverSource, /<label class="sr-only" for="queue-search-input">Search pull requests<\/label>/);
  assert.match(serverSource, /<input class="toolbar-input toolbar-search-inline" id="queue-search-input" type="search"/);
});

test("workspace view toggle follows tab and tabpanel semantics", () => {
  assert.match(appSource, /role="tablist" aria-label="Pull request views"/);
  assert.match(appSource, /role="tab" aria-selected="\$\{workspaceTab === "files" \? "true" : "false"\}" aria-controls="\$\{workspacePanelId\(pr\.repoFullName, pr\.number, "files"\)\}" tabindex="\$\{workspaceTab === "files" \? "0" : "-1"\}"/);
  assert.match(appSource, /role="tabpanel" aria-labelledby="\$\{workspaceTab === "files" \? filesTabId : conversationTabId\}"/);
});

test("workspace tab keyboard navigation handles arrow and home/end keys", () => {
  assert.match(appSource, /case "ArrowLeft":/);
  assert.match(appSource, /case "ArrowRight":/);
  assert.match(appSource, /case "Home":/);
  assert.match(appSource, /case "End":/);
  assert.match(appSource, /switchWorkspaceTab\(nextTab, \{ focusTab: true \}\);/);
});

test("diff lines are no longer rendered as tabbable buttons", () => {
  assert.doesNotMatch(appSource, /<button class="patch-line-code"/);
  assert.match(appSource, /<div class="patch-line-code\$\{line\.commentable \? " is-commentable" : ""\}"\$\{line\.commentable \? ' data-inline-comment-surface="true"' : ""\}>/);
  assert.match(appSource, /\[data-inline-comment-trigger], \[data-inline-comment-surface]/);
});
