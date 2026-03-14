import session from "express-session";
import { RedisStore } from "connect-redis";
import { createClient } from "redis";
import { logger } from "./logger.js";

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

function sharedTokenAllowedInProduction() {
  return parseBoolean(process.env.ALLOW_SHARED_TOKEN_IN_PRODUCTION, false);
}

function resolveSessionStore(authEnabled) {
  if (!authEnabled) {
    return "none";
  }

  const configured = String(process.env.SESSION_STORE || (isProduction ? "redis" : "memory")).toLowerCase();
  if (!["memory", "redis"].includes(configured)) {
    throw new Error(`Unsupported SESSION_STORE value: ${configured}`);
  }

  if (isProduction && configured !== "redis") {
    throw new Error("Production OAuth deployments must use SESSION_STORE=redis.");
  }

  return configured;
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

  if (isProduction && !authEnabled && !sharedTokenAllowedInProduction()) {
    throw new Error("Production deployments must use OAuth unless ALLOW_SHARED_TOKEN_IN_PRODUCTION=true is set explicitly.");
  }

  const storeType = resolveSessionStore(authEnabled);
  const ttlSeconds = Number(process.env.SESSION_TTL_SECONDS || 12 * 60 * 60);
  if (!Number.isFinite(ttlSeconds) || ttlSeconds <= 0) {
    throw new Error("SESSION_TTL_SECONDS must be a positive number.");
  }

  const sessionState = {
    authMode: authEnabled ? "oauth" : "shared-token",
    storeType,
    trustProxy,
    ttlSeconds,
    secureCookies: resolveCookieSecure(isProduction),
    isReady() {
      return true;
    }
  };

  if (!authEnabled) {
    return sessionState;
  }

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
      ttl: ttlSeconds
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
    rolling: false,
    unset: "destroy",
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure: sessionState.secureCookies,
      maxAge: ttlSeconds * 1000,
      domain: process.env.SESSION_COOKIE_DOMAIN || undefined
    }
  }));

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
