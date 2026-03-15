export function buildAuthorizationDiagnostics(context = {}) {
  return {
    repoPrivate: Boolean(context.repoPrivate),
    state: context.state || null,
    merged: Boolean(context.merged),
    draft: Boolean(context.draft),
    mergeable: context.mergeable == null ? null : Boolean(context.mergeable),
    mergeableState: context.mergeableState || null,
    preferredMergeMethod: context.preferredMergeMethod || null,
    availableMergeMethods: Array.isArray(context.availableMergeMethods)
      ? context.availableMergeMethods.map((method) => String(method))
      : [],
    viewerPermissions: {
      pull: Boolean(context.viewerPermissions?.pull),
      triage: Boolean(context.viewerPermissions?.triage),
      push: Boolean(context.viewerPermissions?.push),
      maintain: Boolean(context.viewerPermissions?.maintain),
      admin: Boolean(context.viewerPermissions?.admin),
      canWrite: Boolean(context.viewerPermissions?.canWrite)
    },
    tokenScopes: Array.isArray(context.tokenScopes)
      ? context.tokenScopes.map((scope) => String(scope))
      : []
  };
}
