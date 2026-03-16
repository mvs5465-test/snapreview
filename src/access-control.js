export function parseAllowedGithubUsers(value = process.env.ALLOWED_GITHUB_USERS || "") {
  return new Set(
    String(value)
      .split(",")
      .map((entry) => entry.trim().toLowerCase())
      .filter(Boolean)
  );
}

export function isViewerAllowed(login, allowedUsers = parseAllowedGithubUsers()) {
  if (!login) {
    return false;
  }

  return allowedUsers.has(String(login).trim().toLowerCase());
}

export function hasConfiguredAllowedUsers(allowedUsers = parseAllowedGithubUsers()) {
  return allowedUsers.size > 0;
}

export function parseAllowedGithubOrgs(value, fallback = []) {
  const raw = value == null || value === ""
    ? fallback
    : String(value).split(",");

  return new Set(
    raw
      .map((entry) => String(entry).trim().toLowerCase())
      .filter(Boolean)
  );
}

export function parseAllowedGithubRepositories(value = process.env.ALLOWED_GITHUB_REPOSITORIES || "") {
  return new Set(
    String(value)
      .split(",")
      .map((entry) => String(entry).trim().toLowerCase())
      .filter(Boolean)
  );
}

export function isOrgAllowed(org, allowedOrgs) {
  if (!org) {
    return false;
  }

  return allowedOrgs.has(String(org).trim().toLowerCase());
}

export function filterAllowedOrgs(orgs = [], allowedOrgs) {
  return (orgs || []).filter((org) => isOrgAllowed(org, allowedOrgs));
}

export function isRepositoryAllowed(repoFullName, allowedOrgs, allowedRepositories) {
  if (!repoFullName) {
    return false;
  }

  const normalized = String(repoFullName).trim().toLowerCase();
  const [owner] = normalized.split("/", 2);
  if (!owner || !isOrgAllowed(owner, allowedOrgs)) {
    return false;
  }

  if (!allowedRepositories.size) {
    return true;
  }

  return allowedRepositories.has(normalized);
}

export function filterDashboardData(data, allowedOrgs, allowedRepositories) {
  const pullRequests = (data.pullRequests || []).filter((pr) =>
    isRepositoryAllowed(pr.repoFullName, allowedOrgs, allowedRepositories)
  );
  const repos = (data.repos || []).filter((repo) =>
    isRepositoryAllowed(repo.repoFullName, allowedOrgs, allowedRepositories)
  );
  const orgOptions = (data.orgOptions || []).filter((org) => isOrgAllowed(org, allowedOrgs));

  return {
    ...data,
    orgOptions,
    pullRequests,
    repos
  };
}
