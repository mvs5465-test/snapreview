function detailsKey(repoFullName, number) {
  return `${repoFullName}#${number}`;
}

export function resolveSelectedKey(pullRequests, selectedKey) {
  if (!pullRequests.length) {
    return null;
  }

  if (!selectedKey) {
    return null;
  }

  const visibleKeys = new Set(pullRequests.map((pr) => detailsKey(pr.repoFullName, pr.number)));
  if (visibleKeys.has(selectedKey)) {
    return selectedKey;
  }

  return detailsKey(pullRequests[0].repoFullName, pullRequests[0].number);
}

export function resolveAuthRecoveryLocation(response, data = null) {
  const loginUrl = typeof data?.loginUrl === "string" ? data.loginUrl : "";
  if (response?.status === 401 && loginUrl) {
    return loginUrl;
  }

  if (response?.redirected && /\/login(?:[/?#]|$)/.test(String(response.url || ""))) {
    return response.url;
  }

  return null;
}
