export function isMetricsRequestAuthorized(authorizationHeader, env = process.env) {
  const token = env.METRICS_TOKEN;

  if (!token) {
    return true;
  }

  return authorizationHeader === `Bearer ${token}`;
}
