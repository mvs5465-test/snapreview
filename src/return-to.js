function safeBaseUrl(appBaseUrl) {
  try {
    return new URL(appBaseUrl || "http://localhost");
  } catch {
    return new URL("http://localhost");
  }
}

export function sanitizeReturnToPath(value, { appBaseUrl = process.env.APP_BASE_URL } = {}) {
  if (!value) {
    return null;
  }

  const baseUrl = safeBaseUrl(appBaseUrl);

  let resolved;
  try {
    resolved = new URL(String(value), baseUrl);
  } catch {
    return null;
  }

  if (!["http:", "https:"].includes(resolved.protocol)) {
    return null;
  }

  if (resolved.origin !== baseUrl.origin) {
    return null;
  }

  const path = `${resolved.pathname || "/"}${resolved.search}${resolved.hash}`;
  if (!path.startsWith("/")) {
    return null;
  }

  if (path.startsWith("/api/") || path === "/auth/login" || path.startsWith("/auth/callback")) {
    return "/";
  }

  return path;
}

export function resolveReturnToFromRequest(req, { appBaseUrl = process.env.APP_BASE_URL } = {}) {
  const candidate = req.path.startsWith("/api/")
    ? (req.get?.("referer") || req.headers?.referer || "/")
    : req.originalUrl;

  return sanitizeReturnToPath(candidate, { appBaseUrl }) || "/";
}

export function buildLoginUrl(returnTo = "/") {
  const safeReturnTo = typeof returnTo === "string" && returnTo.startsWith("/") ? returnTo : "/";
  const params = new URLSearchParams();
  if (safeReturnTo !== "/") {
    params.set("returnTo", safeReturnTo);
  }
  return params.size ? `/login?${params.toString()}` : "/login";
}
