import test from "node:test";
import assert from "node:assert/strict";
import { hasConfiguredAllowedUsers, isViewerAllowed, parseAllowedGithubUsers } from "../src/access-control.js";

test("allowed github users parse as a lowercase set", () => {
  const users = parseAllowedGithubUsers(" Alice,BOB, alice ,, carol ");
  assert.deepEqual([...users], ["alice", "bob", "carol"]);
});

test("allowlist is deny-by-default when unset", () => {
  const users = parseAllowedGithubUsers("");
  assert.equal(hasConfiguredAllowedUsers(users), false);
  assert.equal(isViewerAllowed("alice", users), false);
});

test("viewer allow checks are case-insensitive", () => {
  const users = parseAllowedGithubUsers("Alice,bob");
  assert.equal(isViewerAllowed("ALICE", users), true);
  assert.equal(isViewerAllowed("bob", users), true);
  assert.equal(isViewerAllowed("carol", users), false);
});
