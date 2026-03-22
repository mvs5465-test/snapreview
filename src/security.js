import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import helmet from "helmet";
import rateLimit from "express-rate-limit";

const CSRF_COOKIE_NAME = process.env.CSRF_COOKIE_NAME || "snapreview.csrf";
const isProduction = process.env.NODE_ENV === "production";

function parseBoolean(value, fallback = false) {
  if (value == null || value === "") {
    return fallback;
  }

  return ["1", "true", "yes", "on"].includes(String(value).trim().toLowerCase());
}

function parseCookies(cookieHeader) {
  const cookies = {};
  for (const entry of String(cookieHeader || "").split(";")) {
    const trimmed = entry.trim();
    if (!trimmed) {
      continue;
    }
    const separatorIndex = trimmed.indexOf("=");
    if (separatorIndex === -1) {
      continue;
    }
    const key = trimmed.slice(0, separatorIndex).trim();
    const value = trimmed.slice(separatorIndex + 1).trim();
    cookies[key] = decodeURIComponent(value);
  }
  return cookies;
}

function csrfSecret() {
  const secret = process.env.CSRF_SECRET || process.env.SESSION_SECRET;
  if (!secret) {
    throw new Error("CSRF_SECRET or SESSION_SECRET must be set.");
  }

  return secret;
}

function signNonce(nonce) {
  return createHmac("sha256", csrfSecret()).update(nonce).digest("base64url");
}

function buildToken(nonce = randomBytes(24).toString("base64url")) {
  return `${nonce}.${signNonce(nonce)}`;
}

function validateToken(token) {
  if (!token || !token.includes(".")) {
    return false;
  }

  const [nonce, signature] = token.split(".", 2);
  if (!nonce || !signature) {
    return false;
  }

  const expected = signNonce(nonce);
  return safeEquals(signature, expected);
}

function safeEquals(left, right) {
  const leftBuffer = Buffer.from(String(left));
  const rightBuffer = Buffer.from(String(right));
  if (leftBuffer.length !== rightBuffer.length) {
    return false;
  }

  return timingSafeEqual(leftBuffer, rightBuffer);
}

function serializeCookie(name, value, options = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`];

  if (options.maxAge != null) {
    parts.push(`Max-Age=${Math.floor(options.maxAge)}`);
  }
  parts.push(`Path=${options.path || "/"}`);

  if (options.domain) {
    parts.push(`Domain=${options.domain}`);
  }

  if (options.httpOnly) {
    parts.push("HttpOnly");
  }

  if (options.secure) {
    parts.push("Secure");
  }

  if (options.sameSite) {
    parts.push(`SameSite=${options.sameSite}`);
  }

  return parts.join("; ");
}

function trustedOrigins() {
  const configuredOrigins = String(process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  const appBaseOrigin = process.env.APP_BASE_URL
    ? new URL(process.env.APP_BASE_URL).origin
    : null;

  return new Set([
    ...configuredOrigins,
    ...(appBaseOrigin ? [appBaseOrigin] : [])
  ]);
}

function denyTrustedOrigin(res, message = "Origin validation is not configured.") {
  res.status(403).json({ error: message });
}

function rateLimitHandler(req, res) {
  const payload = { error: "Rate limit exceeded." };
  if (req.path.startsWith("/api/")) {
    res.status(429).json(payload);
    return;
  }

  res.status(429).send(payload.error);
}

export const helmetMiddleware = helmet({
  contentSecurityPolicy: {
    useDefaults: true,
    directives: {
      "default-src": ["'self'"],
      "script-src": ["'self'"],
      "style-src": ["'self'"],
      "img-src": ["'self'", "https:", "data:"],
      "connect-src": ["'self'"],
      "object-src": ["'none'"],
      "base-uri": ["'self'"],
      "form-action": ["'self'"],
      "frame-ancestors": ["'none'"],
      "upgrade-insecure-requests": isProduction ? [] : null
    }
  },
  crossOriginEmbedderPolicy: false,
  strictTransportSecurity: isProduction
    ? undefined
    : false
});

export const loginRateLimiter = rateLimit({
  windowMs: Number(process.env.LOGIN_RATE_LIMIT_WINDOW_MS || 10 * 60 * 1000),
  max: Number(process.env.LOGIN_RATE_LIMIT_MAX || 20),
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler
});

export const writeRateLimiter = rateLimit({
  windowMs: Number(process.env.WRITE_RATE_LIMIT_WINDOW_MS || 60 * 1000),
  max: Number(process.env.WRITE_RATE_LIMIT_MAX || 60),
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler
});

export const telemetryRateLimiter = rateLimit({
  windowMs: Number(process.env.TELEMETRY_RATE_LIMIT_WINDOW_MS || 60 * 1000),
  max: Number(process.env.TELEMETRY_RATE_LIMIT_MAX || 240),
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler
});

export function attachCsrfToken(req, res, next) {
  if (!["GET", "HEAD"].includes(req.method)) {
    next();
    return;
  }

  if (["/metrics", "/livez", "/readyz", "/healthz"].includes(req.path)) {
    next();
    return;
  }

  const cookies = parseCookies(req.headers.cookie);
  const existingToken = cookies[CSRF_COOKIE_NAME];
  const csrfToken = validateToken(existingToken) ? existingToken : buildToken();
  const maxAge = Number(process.env.CSRF_TOKEN_TTL_SECONDS || process.env.SESSION_TTL_SECONDS || 12 * 60 * 60);

  req.csrfToken = csrfToken;

  if (existingToken !== csrfToken) {
    res.append("Set-Cookie", serializeCookie(CSRF_COOKIE_NAME, csrfToken, {
      httpOnly: true,
      sameSite: "Lax",
      secure: parseBoolean(process.env.SESSION_COOKIE_SECURE, isProduction),
      maxAge,
      path: "/"
    }));
  }

  next();
}

export function requireTrustedOrigin(req, res, next) {
  const allowedOrigins = trustedOrigins();
  if (!allowedOrigins.size) {
    denyTrustedOrigin(res);
    return;
  }

  const origin = req.get("origin");
  if (origin) {
    if (allowedOrigins.has(origin)) {
      next();
      return;
    }

    res.status(403).json({ error: "Origin not allowed." });
    return;
  }

  const referer = req.get("referer");
  if (referer) {
    try {
      const refererOrigin = new URL(referer).origin;
      if (allowedOrigins.has(refererOrigin)) {
        next();
        return;
      }
    } catch {
      // Fall through to rejection below.
    }

    res.status(403).json({ error: "Referer not allowed." });
    return;
  }

  denyTrustedOrigin(res, "Origin or referer header is required.");
}

export function requireCsrf(req, res, next) {
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[CSRF_COOKIE_NAME];
  const headerToken = req.get("x-csrf-token");

  if (!cookieToken || !headerToken || !validateToken(cookieToken) || !safeEquals(cookieToken, headerToken)) {
    res.status(403).json({ error: "CSRF validation failed." });
    return;
  }

  next();
}
