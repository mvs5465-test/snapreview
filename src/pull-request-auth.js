import { logger } from "./logger.js";

const ADMIN_ONLY_MERGEABLE_STATES = new Set(["blocked", "behind", "unstable", "has_hooks"]);

export function requiredWriteScopes(context) {
  if (!context.repoPrivate) {
    return ["public_repo", "repo"];
  }

  return ["repo"];
}

export function hasAnyScope(context, scopes, options = {}) {
  if (!Array.isArray(context.tokenScopes) || context.tokenScopes.length === 0) {
    if (!options.suppressWarning) {
      logger.warn({
        repoPrivate: Boolean(context.repoPrivate),
        requiredScopes: Array.isArray(scopes) ? scopes : []
      }, "github token scopes missing from X-OAuth-Scopes header; denying write access");
    }
    return false;
  }

  return scopes.some((scope) => context.tokenScopes.includes(scope));
}

export function getMergeAuthorization(context = {}) {
  const mergeableState = String(context.mergeableState || "unknown");
  const visible = context.state === "open" && !context.merged;
  const standardMergeEnabled = Boolean(
    visible &&
    !context.draft &&
    context.mergeable === true &&
    mergeableState === "clean"
  );
  const adminMergeEnabled = Boolean(
    context.viewerPermissions?.admin &&
    visible &&
    !context.draft &&
    context.mergeable === true &&
    ADMIN_ONLY_MERGEABLE_STATES.has(mergeableState)
  );

  return {
    visible,
    enabled: standardMergeEnabled || adminMergeEnabled,
    adminMergeEnabled,
    mergeableState,
    preferredMergeMethod: context.preferredMergeMethod || null
  };
}

export function mutationAuthorizationError(context, kind, options = {}) {
  if (context.state !== "open" || context.merged) {
    return {
      status: 409,
      message: "This pull request is no longer open."
    };
  }

  if (!hasAnyScope(context, requiredWriteScopes(context), options)) {
    return {
      status: 403,
      message: `Token is missing one of the required scopes: ${requiredWriteScopes(context).join(", ")}.`
    };
  }

  if (kind === "merge" || kind === "close" || kind === "update") {
    if (!context.viewerPermissions?.canWrite) {
      return {
        status: 403,
        message: "Your account does not have write access for this pull request."
      };
    }
  } else if (!context.viewerPermissions?.pull) {
    return {
      status: 403,
      message: "Your account does not have pull request access for this repository."
    };
  }

  if (kind === "update") {
    if (String(context.mergeableState || "unknown") !== "behind") {
      return {
        status: 409,
        message: "This pull request is not behind the base branch."
      };
    }

    return null;
  }

  if (kind !== "merge") {
    return null;
  }

  if (!context.preferredMergeMethod) {
    return {
      status: 409,
      message: "No supported merge methods are enabled for this repository."
    };
  }

  if (context.draft) {
    return {
      status: 409,
      message: "Draft pull requests cannot be merged."
    };
  }

  const mergeAuthorization = getMergeAuthorization(context);
  if (mergeAuthorization.enabled) {
    return null;
  }

  if (context.mergeable !== true) {
    return {
      status: 409,
      message: "GitHub has not marked this pull request as mergeable yet."
    };
  }

  if (ADMIN_ONLY_MERGEABLE_STATES.has(mergeAuthorization.mergeableState)) {
    return {
      status: 403,
      message: "This pull request can only be merged by a repository admin right now."
    };
  }

  return {
    status: 409,
    message: `GitHub reports this pull request is not mergeable in its current state (${mergeAuthorization.mergeableState}).`
  };
}

export function getActionAuthorization(context = {}) {
  const mergeAuthorization = getMergeAuthorization(context);
  const closeVisible = context.state === "open" && !context.merged;
  const updateVisible = closeVisible && String(context.mergeableState || "unknown") === "behind";
  const authOptions = { suppressWarning: true };

  return {
    merge: {
      visible: mergeAuthorization.visible,
      enabled: mergeAuthorization.visible && !mutationAuthorizationError(context, "merge", authOptions),
      adminOnly: mergeAuthorization.adminMergeEnabled
    },
    close: {
      visible: closeVisible,
      enabled: closeVisible && !mutationAuthorizationError(context, "close", authOptions)
    },
    update: {
      visible: updateVisible,
      enabled: updateVisible && !mutationAuthorizationError(context, "update", authOptions)
    }
  };
}
