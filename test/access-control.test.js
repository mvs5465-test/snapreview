import test from "node:test";
import assert from "node:assert/strict";
import {
  filterAllowedOrgs,
  filterDashboardData,
  hasConfiguredAllowedUsers,
  isOrgAllowed,
  isRepositoryAllowed,
  isViewerAllowed,
  parseAllowedGithubOrgs,
  parseAllowedGithubRepositories,
  parseAllowedGithubUsers
} from "../src/access-control.js";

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

test("allowed orgs fall back to configured orgs", () => {
  const orgs = parseAllowedGithubOrgs("", ["Engineering", "Platform"]);
  assert.equal(isOrgAllowed("engineering", orgs), true);
  assert.equal(isOrgAllowed("platform", orgs), true);
  assert.equal(isOrgAllowed("other", orgs), false);
});

test("available org options are filtered to allowed orgs before loading", () => {
  const orgs = parseAllowedGithubOrgs("Solutions-Center");
  assert.deepEqual(
    filterAllowedOrgs(["Solutions-Center", "R1S", "matt-control-plane-test-org"], orgs),
    ["Solutions-Center"]
  );
});

test("allowed repository checks require both org and repo match when repo allowlist is set", () => {
  const orgs = parseAllowedGithubOrgs("engineering");
  const repos = parseAllowedGithubRepositories("engineering/api,engineering/web");
  assert.equal(isRepositoryAllowed("engineering/api", orgs, repos), true);
  assert.equal(isRepositoryAllowed("engineering/other", orgs, repos), false);
  assert.equal(isRepositoryAllowed("other/api", orgs, repos), false);
});

test("dashboard data is filtered to allowed orgs and repositories", () => {
  const orgs = parseAllowedGithubOrgs("engineering,platform");
  const repos = parseAllowedGithubRepositories("engineering/api");
  const filtered = filterDashboardData({
    orgOptions: ["engineering", "platform", "other"],
    pullRequests: [
      { repoFullName: "engineering/api", number: 1 },
      { repoFullName: "engineering/web", number: 2 },
      { repoFullName: "other/api", number: 3 }
    ],
    repos: [
      { repoFullName: "engineering/api" },
      { repoFullName: "platform/wiki" }
    ]
  }, orgs, repos);

  assert.deepEqual(filtered.orgOptions, ["engineering", "platform"]);
  assert.deepEqual(filtered.pullRequests, [{ repoFullName: "engineering/api", number: 1 }]);
  assert.deepEqual(filtered.repos, [{ repoFullName: "engineering/api" }]);
});
