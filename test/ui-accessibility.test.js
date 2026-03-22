import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)));

test("dashboard flyout controls expose dialog semantics", async () => {
  const serverSource = await readFile(join(repoRoot, "src/server.js"), "utf8");

  assert.match(serverSource, /data-refresh-menu-toggle aria-expanded="false" aria-haspopup="dialog" aria-controls="refresh-settings-menu"/);
  assert.match(serverSource, /id="refresh-settings-menu" data-refresh-menu role="dialog" aria-modal="false"/);
  assert.match(serverSource, /data-filter-menu-toggle aria-expanded="false" aria-haspopup="dialog" aria-controls="filter-menu-panel"/);
  assert.match(serverSource, /id="filter-menu-panel" data-filter-menu role="dialog" aria-modal="false"/);
});

test("workspace overlays expose modal dialog semantics and keyboard support hooks", async () => {
  const appSource = await readFile(join(repoRoot, "public/app.js"), "utf8");

  assert.match(appSource, /id="review-dialog" role="dialog" aria-modal="true"/);
  assert.match(appSource, /id="close-confirm-dialog" role="dialog" aria-modal="true"/);
  assert.match(appSource, /id="admin-merge-confirm-dialog" role="dialog" aria-modal="true"/);
  assert.match(appSource, /data-dialog-initial-focus/);
  assert.match(appSource, /closeActiveWorkspaceDialog\(\{ restoreFocus: true \}\)/);
  assert.match(appSource, /if \(event\.key === "Tab"\)/);
  assert.match(appSource, /closeFilterMenu\(\{ restoreFocus: true \}\)/);
  assert.match(appSource, /closeRefreshMenu\(\{ restoreFocus: true \}\)/);
});
