function normalizeHeaderName(value, fallback) {
  const normalized = String(value || fallback).trim().toLowerCase();
  return normalized || fallback;
}

export function getPreauthConfig(env = process.env) {
  const mode = String(env.PREAUTH_MODE || "disabled").trim().toLowerCase();
  if (!["disabled", "trusted-header"].includes(mode)) {
    throw new Error(`Unsupported PREAUTH_MODE value: ${mode}`);
  }

  const identityHeader = normalizeHeaderName(env.PREAUTH_IDENTITY_HEADER, "x-auth-request-user");
  const emailHeader = normalizeHeaderName(env.PREAUTH_EMAIL_HEADER, "x-auth-request-email");

  return {
    mode,
    enabled: mode !== "disabled",
    identityHeader,
    emailHeader,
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

export function readPreauthIdentity(headers, config = getPreauthConfig()) {
  return {
    principal: readHeader(headers, config.identityHeader),
    email: readHeader(headers, config.emailHeader)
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
