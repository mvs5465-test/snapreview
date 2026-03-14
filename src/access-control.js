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
