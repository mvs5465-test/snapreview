export function buildPullRequestActionPayload(details, action) {
  return {
    repo: details.repoFullName,
    number: details.pullNumber,
    mergeMethod: action === "merge" ? details.preferredMergeMethod || null : undefined,
    expectedHeadSha: action === "update" ? details.commitId || null : undefined
  };
}
