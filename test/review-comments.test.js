import test from "node:test";
import assert from "node:assert/strict";
import { normalizeReviewDraftComments, serializeReviewDraftComment } from "../src/github.js";

test("normalizeReviewDraftComments keeps valid line-based review comments", () => {
  assert.deepEqual(
    normalizeReviewDraftComments([
      {
        path: "src/server.js",
        line: 1084,
        side: "right",
        body: "needs a server-side fallback"
      }
    ]),
    [
      {
        path: "src/server.js",
        line: 1084,
        side: "RIGHT",
        body: "needs a server-side fallback"
      }
    ]
  );
});

test("normalizeReviewDraftComments drops invalid review comments", () => {
  assert.deepEqual(
    normalizeReviewDraftComments([
      {
        path: "src/server.js",
        line: 0,
        side: "RIGHT",
        body: "bad line"
      },
      {
        path: "src/server.js",
        side: "RIGHT",
        body: "missing line"
      },
      {
        path: "src/server.js",
        line: 1084,
        side: "MIDDLE",
        body: "bad side"
      }
    ]),
    []
  );
});

test("serializeReviewDraftComment preserves line-based GitHub review payloads", () => {
  assert.deepEqual(
    serializeReviewDraftComment({
      path: "src/server.js",
      line: 1084,
      side: "RIGHT",
      body: "needs a server-side fallback"
    }),
    {
      path: "src/server.js",
      line: 1084,
      side: "RIGHT",
      body: "needs a server-side fallback"
    }
  );
});

test("serializeReviewDraftComment preserves position-based GitHub review payloads", () => {
  assert.deepEqual(
    serializeReviewDraftComment({
      path: "src/server.js",
      position: 14,
      body: "still support diff positions"
    }),
    {
      path: "src/server.js",
      position: 14,
      body: "still support diff positions"
    }
  );
});
