export function buildClientSessionState(req) {
  return {
    csrfToken: req.csrfToken || null,
    viewer: req.session?.githubAuth?.viewer || null,
    ...(req.session?.githubAuth?.testMode ? { testMode: true } : {})
  };
}

export function applyClientSessionState(data, req) {
  return {
    ...data,
    ...buildClientSessionState(req)
  };
}
