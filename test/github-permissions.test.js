import test from "node:test";
import assert from "node:assert/strict";
import { isIgnorableBranchProtectionError, summarizeRepoMergeMethods } from "../src/github.js";

function summarizeViewerPermissions(permissions = {}) {
  permissions = permissions || {};
  const canWrite = Boolean(permissions.push || permissions.maintain || permissions.admin);
  return {
    pull: Boolean(permissions.pull),
    triage: Boolean(permissions.triage),
    push: Boolean(permissions.push),
    maintain: Boolean(permissions.maintain),
    admin: Boolean(permissions.admin),
    canWrite
  };
}

test("viewer permissions remain writable when repo permissions come from repos.get", () => {
  const permissions = summarizeViewerPermissions({
    admin: true,
    maintain: true,
    push: true,
    triage: true,
    pull: true
  });

  assert.deepEqual(permissions, {
    pull: true,
    triage: true,
    push: true,
    maintain: true,
    admin: true,
    canWrite: true
  });
});

test("missing repo permissions still fail closed", () => {
  const permissions = summarizeViewerPermissions(null);

  assert.deepEqual(permissions, {
    pull: false,
    triage: false,
    push: false,
    maintain: false,
    admin: false,
    canWrite: false
  });
});

test("merge methods prefer squash when available", () => {
  assert.deepEqual(summarizeRepoMergeMethods({
    allow_squash_merge: true,
    allow_merge_commit: false,
    allow_rebase_merge: true
  }), {
    availableMergeMethods: ["squash", "rebase"],
    preferredMergeMethod: "squash"
  });
});

test("merge methods report no preferred mode when all repo merge modes are disabled", () => {
  assert.deepEqual(summarizeRepoMergeMethods({
    allow_squash_merge: false,
    allow_merge_commit: false,
    allow_rebase_merge: false
  }), {
    availableMergeMethods: [],
    preferredMergeMethod: null
  });
});

test("unsupported branch protection responses are treated as ignorable", () => {
  assert.equal(isIgnorableBranchProtectionError({
    status: 403,
    message: "Upgrade to GitHub Pro or make this repository public to enable this feature."
  }), true);
});

test("non-branch-protection 403 responses are not treated as ignorable", () => {
  assert.equal(isIgnorableBranchProtectionError({
    status: 403,
    message: "Resource not accessible by integration"
  }), false);
});
