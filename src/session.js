import session from "express-session";
import { RedisStore } from "connect-redis";
import { createClient } from "redis";
import { logger } from "./logger.js";
import { buildLoginUrl, resolveReturnToFromRequest } from "./return-to.js";

function parseBoolean(value, fallback = false) {
  if (value == null || value === "") {
    return fallback;
  }

  return ["1", "true", "yes", "on"].includes(String(value).trim().toLowerCase());
}

function parseTrustProxy(value, fallback = false) {
  if (value == null || value === "") {
    return fallback;
  }

  const normalized = String(value).trim().toLowerCase();
  if (["true", "yes", "on"].includes(normalized)) {
    return true;
  }
  if (["false", "no", "off"].includes(normalized)) {
    return false;
  }
  if (/^\d+$/.test(normalized)) {
    return Number(normalized);
  }

  return value;
}

const isProduction = process.env.NODE_ENV === "production";
function resolveSessionStore() {
  const configured = String(process.env.SESSION_STORE || (isProduction ? "redis" : "memory")).toLowerCase();
  if (!["memory", "redis"].includes(configured)) {
    throw new Error(`Unsupported SESSION_STORE value: ${configured}`);
  }

  if (isProduction && configured !== "redis") {
    throw new Error("Production OAuth deployments must use SESSION_STORE=redis.");
  }

  return configured;
}

function parseDurationSeconds(value, fallback, envName) {
  const resolved = Number(value ?? fallback);
  if (!Number.isFinite(resolved) || resolved <= 0) {
    throw new Error(`${envName} must be a positive number.`);
  }
  return resolved;
}

function resolveCookieSecure(defaultValue) {
  const configured = process.env.SESSION_COOKIE_SECURE;
  if (configured == null || configured === "") {
    return defaultValue;
  }

  return parseBoolean(configured, defaultValue);
}

export async function configureSession(app, { authEnabled, authEnv }) {
  const trustProxy = parseTrustProxy(process.env.TRUST_PROXY, isProduction);
  app.set("trust proxy", trustProxy);

  if (!authEnabled) {
    throw new Error("OAuth must be configured. Set GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET, SESSION_SECRET, and APP_BASE_URL.");
  }

  const storeType = resolveSessionStore();
  const idleTimeoutSeconds = parseDurationSeconds(
    process.env.SESSION_IDLE_TIMEOUT_SECONDS,
    isProduction ? 4 * 60 * 60 : 12 * 60 * 60,
    "SESSION_IDLE_TIMEOUT_SECONDS"
  );
  const ttlSeconds = parseDurationSeconds(
    process.env.SESSION_TTL_SECONDS,
    12 * 60 * 60,
    "SESSION_TTL_SECONDS"
  );
  if (ttlSeconds < idleTimeoutSeconds) {
    throw new Error("SESSION_TTL_SECONDS must be greater than or equal to SESSION_IDLE_TIMEOUT_SECONDS.");
  }

  const sessionState = {
    authMode: "oauth",
    storeType,
    trustProxy,
    ttlSeconds,
    idleTimeoutSeconds,
    secureCookies: resolveCookieSecure(isProduction),
    isReady() {
      return true;
    }
  };

  let store;
  if (storeType === "redis") {
    if (!process.env.REDIS_URL) {
      throw new Error("REDIS_URL is required when SESSION_STORE=redis.");
    }

    const redisClient = createClient({
      url: process.env.REDIS_URL
    });
    redisClient.on("error", (error) => {
      logger.error({ err: error }, "redis session client error");
    });
    await redisClient.connect();

    store = new RedisStore({
      client: redisClient,
      prefix: process.env.SESSION_STORE_PREFIX || "snapreview:sess:",
      ttl: idleTimeoutSeconds
    });

    sessionState.redisClient = redisClient;
    sessionState.isReady = () => redisClient.isReady;
  }

  app.use(session({
    name: process.env.SESSION_COOKIE_NAME || "snapreview.sid",
    secret: authEnv.sessionSecret,
    store,
    resave: false,
    saveUninitialized: false,
    proxy: trustProxy !== false,
    rolling: true,
    unset: "destroy",
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure: sessionState.secureCookies,
      maxAge: idleTimeoutSeconds * 1000,
      domain: process.env.SESSION_COOKIE_DOMAIN || undefined
    }
  }));

  app.use((req, res, next) => {
    if (!req.session) {
      next();
      return;
    }

    const now = Date.now();
    if (!req.session.createdAt) {
      req.session.createdAt = now;
    }

    if ((now - Number(req.session.createdAt)) <= ttlSeconds * 1000) {
      next();
      return;
    }

    req.session.destroy(() => {
      const returnTo = resolveReturnToFromRequest(req);
      const loginUrl = buildLoginUrl(returnTo);

      res.clearCookie(process.env.SESSION_COOKIE_NAME || "snapreview.sid", {
        httpOnly: true,
        sameSite: "lax",
        secure: sessionState.secureCookies,
        domain: process.env.SESSION_COOKIE_DOMAIN || undefined,
        path: "/"
      });

      if (req.path.startsWith("/api/")) {
        res.status(401).json({
          error: "Session expired.",
          loginUrl
        });
        return;
      }

      res.redirect(loginUrl);
    });
  });

  return sessionState;
}

export function regenerateSession(req) {
  return new Promise((resolve, reject) => {
    req.session.regenerate((error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve();
    });
  });
}

export function saveSession(req) {
  return new Promise((resolve, reject) => {
    req.session.save((error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve();
    });
  });
}
