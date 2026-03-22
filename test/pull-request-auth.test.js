import test from "node:test";
import assert from "node:assert/strict";
import { logger } from "../src/logger.js";
import {
  getActionAuthorization,
  hasAnyScope,
  mutationAuthorizationError,
  requiredWriteScopes
} from "../src/pull-request-auth.js";

function baseContext(overrides = {}) {
  return {
    repoPrivate: true,
    state: "open",
    merged: false,
    draft: false,
    mergeable: true,
    mergeableState: "clean",
    preferredMergeMethod: "squash",
    viewerPermissions: {
      pull: true,
      canWrite: true,
      admin: false
    },
    tokenScopes: ["repo"],
    ...overrides
  };
}

test("private repositories require repo scope for write actions", () => {
  assert.deepEqual(requiredWriteScopes(baseContext()), ["repo"]);
});

test("public repositories accept public_repo scope for write actions", () => {
  const error = mutationAuthorizationError(baseContext({
    repoPrivate: false,
    tokenScopes: ["public_repo"]
  }), "close");

  assert.equal(error, null);
});

test("merge denies non-admin users when GitHub reports an admin-only merge state", () => {
  const error = mutationAuthorizationError(baseContext({
    mergeableState: "behind"
  }), "merge");

  assert.deepEqual(error, {
    status: 403,
    message: "This pull request can only be merged by a repository admin right now."
  });
});

test("merge allows admins to proceed in admin-only merge states", () => {
  const error = mutationAuthorizationError(baseContext({
    mergeableState: "blocked",
    viewerPermissions: {
      pull: true,
      canWrite: true,
      admin: true
    }
  }), "merge");

  assert.equal(error, null);
});

test("merge denies pull requests GitHub has not marked as mergeable", () => {
  const error = mutationAuthorizationError(baseContext({
    mergeable: null,
    mergeableState: "unknown"
  }), "merge");

  assert.deepEqual(error, {
    status: 409,
    message: "GitHub has not marked this pull request as mergeable yet."
  });
});

test("merge denies non-clean merge states even when the viewer can write", () => {
  const error = mutationAuthorizationError(baseContext({
    mergeableState: "dirty"
  }), "merge");

  assert.deepEqual(error, {
    status: 409,
    message: "GitHub reports this pull request is not mergeable in its current state (dirty)."
  });
});

test("close still only requires write permission and valid scope", () => {
  const error = mutationAuthorizationError(baseContext({
    mergeable: false,
    mergeableState: "dirty"
  }), "close");

  assert.equal(error, null);
});

test("action authorization disables close when the viewer cannot write", () => {
  const authorization = getActionAuthorization(baseContext({
    viewerPermissions: {
      pull: true,
      canWrite: false,
      admin: false
    }
  }));

  assert.deepEqual(authorization.close, {
    visible: true,
    enabled: false
  });
});

test("action authorization disables merge and update when token scopes are missing", () => {
  const authorization = getActionAuthorization(baseContext({
    mergeableState: "behind",
    tokenScopes: undefined
  }));

  assert.deepEqual(authorization, {
    merge: {
      visible: true,
      enabled: false,
      adminOnly: false
    },
    close: {
      visible: true,
      enabled: false
    },
    update: {
      visible: true,
      enabled: false
    }
  });
});

test("update branch requires the pull request to be behind base", () => {
  const error = mutationAuthorizationError(baseContext({
    mergeableState: "clean"
  }), "update");

  assert.deepEqual(error, {
    status: 409,
    message: "This pull request is not behind the base branch."
  });
});

test("update branch allows writable pull requests that are behind base", () => {
  const error = mutationAuthorizationError(baseContext({
    mergeableState: "behind"
  }), "update");

  assert.equal(error, null);
});

test("known scope mismatches are rejected before write actions", () => {
  const error = mutationAuthorizationError(baseContext({
    repoPrivate: false,
    tokenScopes: ["read:org"]
  }), "merge");

  assert.deepEqual(error, {
    status: 403,
    message: "Token is missing one of the required scopes: public_repo, repo."
  });
});

test("missing token scopes fail closed and emit a warning", () => {
  const originalWarn = logger.warn;
  const warnings = [];
  logger.warn = (...args) => warnings.push(args);

  try {
    assert.equal(hasAnyScope(baseContext({
      tokenScopes: undefined
    }), ["repo"]), false);
  } finally {
    logger.warn = originalWarn;
  }

  assert.equal(warnings.length, 1);
  assert.match(String(warnings[0][1]), /denying write access/i);
});

test("write actions are rejected when GitHub omits token scopes", () => {
  const error = mutationAuthorizationError(baseContext({
    tokenScopes: undefined
  }), "merge");

  assert.deepEqual(error, {
    status: 403,
    message: "Token is missing one of the required scopes: repo."
  });
});
