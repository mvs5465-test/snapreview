import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const stylesSource = readFileSync(join(repoRoot, "public/styles.source.css"), "utf8");
const clientApp = readFileSync(join(repoRoot, "public/app.js"), "utf8");
const serverSource = readFileSync(join(repoRoot, "src/server.js"), "utf8");

test("mobile styles keep inline comment triggers available", () => {
  const mobileBlockMatch = stylesSource.match(/@media \(max-width: 768px\) \{([\s\S]*)\n\}/);
  assert.ok(mobileBlockMatch, "expected mobile media block");

  const mobileBlock = mobileBlockMatch[1];
  assert.match(mobileBlock, /\.inline-comment-trigger,\s*\.inline-comment-trigger-spacer\s*\{\s*display: inline-flex;/);
  assert.doesNotMatch(mobileBlock, /\.inline-comment-trigger,\s*\.inline-comment-trigger-spacer\s*\{\s*display: none;/);
});

test("compact queue renders into the header slot and hides the body when available", () => {
  assert.match(serverSource, /data-queue-compact-slot hidden/);
  assert.match(clientApp, /const queueCompactSlotNode = document\.querySelector\("\[data-queue-compact-slot\]"\);/);
  assert.match(clientApp, /queueCompactSlotNode\.innerHTML = renderCompactQueue\(pullRequests\);/);
  assert.match(clientApp, /queueBodyNode\.hidden = compact && Boolean\(queueCompactSlotNode\);/);
  assert.match(clientApp, /queueCompactSlotNode\.hidden = !compact;/);
});
