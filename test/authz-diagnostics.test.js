import test from "node:test";
import assert from "node:assert/strict";
import { buildAuthorizationDiagnostics } from "../src/authz-diagnostics.js";

test("authorization diagnostics include only safe permission context", () => {
  const diagnostics = buildAuthorizationDiagnostics({
    repoPrivate: true,
    state: "open",
    merged: false,
    draft: false,
    mergeable: true,
    mergeableState: "clean",
    viewerPermissions: {
      pull: true,
      triage: false,
      push: false,
      maintain: false,
      admin: false,
      canWrite: false
    },
    tokenScopes: ["repo", "read:org"],
    accessToken: "gho_secret_token"
  });

  assert.deepEqual(diagnostics, {
    repoPrivate: true,
    state: "open",
    merged: false,
    draft: false,
    mergeable: true,
    mergeableState: "clean",
    preferredMergeMethod: null,
    availableMergeMethods: [],
    viewerPermissions: {
      pull: true,
      triage: false,
      push: false,
      maintain: false,
      admin: false,
      canWrite: false
    },
    tokenScopes: ["repo", "read:org"]
  });
  assert.equal(JSON.stringify(diagnostics).includes("gho_secret_token"), false);
});
