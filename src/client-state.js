export function buildClientSessionState(req) {
  return {
    csrfToken: req.csrfToken || null,
    viewer: req.session?.githubAuth?.viewer || null
  };
}

export function applyClientSessionState(data, req) {
  return {
    ...data,
    ...buildClientSessionState(req)
  };
}
