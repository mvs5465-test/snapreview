import test from "node:test";
import assert from "node:assert/strict";
import { buildPullRequestActionPayload } from "../public/pull-request-action-payload.js";

const details = {
  repoFullName: "mvs5465-test/snapreview",
  pullNumber: 42,
  preferredMergeMethod: "squash",
  commitId: "0123456789abcdef0123456789abcdef01234567"
};

test("update branch payload includes the optimistic concurrency head sha", () => {
  assert.deepEqual(buildPullRequestActionPayload(details, "update"), {
    repo: "mvs5465-test/snapreview",
    number: 42,
    mergeMethod: undefined,
    expectedHeadSha: "0123456789abcdef0123456789abcdef01234567"
  });
});

test("merge payload keeps merge method and omits the update sha guard", () => {
  assert.deepEqual(buildPullRequestActionPayload(details, "merge"), {
    repo: "mvs5465-test/snapreview",
    number: 42,
    mergeMethod: "squash",
    expectedHeadSha: undefined
  });
});
