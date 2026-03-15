import { timingSafeEqual } from "node:crypto";

function normalizeHeaderName(value, fallback) {
  const normalized = String(value || fallback).trim().toLowerCase();
  return normalized || fallback;
}

function parseAllowedGroups(value) {
  return new Set(
    String(value || "")
      .split(",")
      .map((entry) => String(entry).trim().toLowerCase())
      .filter(Boolean)
  );
}

function parseGroups(value) {
  return String(value || "")
    .split(/[,\s;]+/)
    .map((entry) => String(entry).trim().toLowerCase())
    .filter(Boolean);
}

function warnOnPermissiveTrustedHeaderConfig(mode, allowedGroups) {
  if (mode !== "trusted-header" || allowedGroups.size > 0) {
    return;
  }

  console.warn(
    "snapreview: PREAUTH_ALLOWED_GROUPS is empty; all authenticated workforce identities will pass the trusted-header group gate"
  );
}

export function getPreauthConfig(env = process.env) {
  const mode = String(env.PREAUTH_MODE || "disabled").trim().toLowerCase();
  if (!["disabled", "trusted-header"].includes(mode)) {
    throw new Error(`Unsupported PREAUTH_MODE value: ${mode}`);
  }

  const identityHeader = normalizeHeaderName(env.PREAUTH_IDENTITY_HEADER, "x-auth-request-user");
  const emailHeader = normalizeHeaderName(env.PREAUTH_EMAIL_HEADER, "x-auth-request-email");
  const groupsHeader = normalizeHeaderName(env.PREAUTH_GROUPS_HEADER, "x-auth-request-groups");
  const sharedSecretHeader = normalizeHeaderName(env.PREAUTH_SHARED_SECRET_HEADER, "x-ingress-shared-secret");
  const sharedSecret = String(env.INGRESS_SHARED_SECRET || "").trim();
  const allowedGroups = parseAllowedGroups(env.PREAUTH_ALLOWED_GROUPS);
  warnOnPermissiveTrustedHeaderConfig(mode, allowedGroups);

  if (mode === "trusted-header" && !sharedSecret) {
    throw new Error("INGRESS_SHARED_SECRET is required when PREAUTH_MODE=trusted-header");
  }

  return {
    mode,
    enabled: mode !== "disabled",
    identityHeader,
    emailHeader,
    groupsHeader,
    sharedSecretHeader,
    sharedSecret,
    allowedGroups,
    isTrustedHeaderMode: mode === "trusted-header"
  };
}

export function isPreauthBypassPath(path) {
  return ["/metrics", "/livez", "/readyz", "/healthz"].includes(String(path || ""));
}

function readHeader(headers, name) {
  const value = headers?.[name];
  if (Array.isArray(value)) {
    return String(value[0] || "").trim();
  }

  return String(value || "").trim();
}

function secureEquals(left, right) {
  const leftBuffer = Buffer.from(String(left || ""), "utf8");
  const rightBuffer = Buffer.from(String(right || ""), "utf8");

  if (leftBuffer.length !== rightBuffer.length) {
    return false;
  }

  return timingSafeEqual(leftBuffer, rightBuffer);
}

export function readPreauthIdentity(headers, config = getPreauthConfig()) {
  return {
    principal: readHeader(headers, config.identityHeader),
    email: readHeader(headers, config.emailHeader),
    groups: parseGroups(readHeader(headers, config.groupsHeader))
  };
}

export function hasPreauthIdentity(headers, config = getPreauthConfig()) {
  if (!config.enabled) {
    return true;
  }

  if (!config.isTrustedHeaderMode) {
    return false;
  }

  const identity = readPreauthIdentity(headers, config);
  return Boolean(identity.principal || identity.email);
}

export function hasTrustedProxyProof(headers, config = getPreauthConfig()) {
  if (!config.enabled) {
    return true;
  }

  if (!config.isTrustedHeaderMode) {
    return false;
  }

  return secureEquals(readHeader(headers, config.sharedSecretHeader), config.sharedSecret);
}

export function isPreauthGroupAllowed(headers, config = getPreauthConfig()) {
  if (!config.enabled || !config.isTrustedHeaderMode) {
    return false;
  }

  if (!config.allowedGroups.size) {
    return true;
  }

  const identity = readPreauthIdentity(headers, config);
  return identity.groups.some((group) => config.allowedGroups.has(group));
}
