import test from "node:test";
import assert from "node:assert/strict";
import {
  getPreauthConfig,
  hasPreauthIdentity,
  isPreauthBypassPath,
  isPreauthGroupAllowed,
  readPreauthIdentity
} from "../src/preauth.js";

test("preauth defaults to disabled mode", () => {
  const config = getPreauthConfig({});
  assert.equal(config.mode, "disabled");
  assert.equal(config.enabled, false);
  assert.equal(config.identityHeader, "x-auth-request-user");
  assert.equal(config.emailHeader, "x-auth-request-email");
  assert.equal(config.groupsHeader, "x-auth-request-groups");
  assert.equal(config.allowedGroups.size, 0);
});

test("trusted-header mode reads configured identity headers", () => {
  const config = getPreauthConfig({
    PREAUTH_MODE: "trusted-header",
    PREAUTH_IDENTITY_HEADER: "X-Forwarded-User",
    PREAUTH_EMAIL_HEADER: "X-Forwarded-Email",
    PREAUTH_GROUPS_HEADER: "X-Forwarded-Groups",
    PREAUTH_ALLOWED_GROUPS: "platform-admins,security-review"
  });

  const identity = readPreauthIdentity({
    "x-forwarded-user": "alice",
    "x-forwarded-email": "alice@example.com",
    "x-forwarded-groups": "developers; security-review"
  }, config);

  assert.deepEqual(identity, {
    principal: "alice",
    email: "alice@example.com",
    groups: ["developers", "security-review"]
  });
  assert.equal(hasPreauthIdentity({ "x-forwarded-user": "alice" }, config), true);
  assert.equal(hasPreauthIdentity({}, config), false);
  assert.equal(isPreauthGroupAllowed({ "x-forwarded-groups": "developers,security-review" }, config), true);
  assert.equal(isPreauthGroupAllowed({ "x-forwarded-groups": "developers" }, config), false);
});

test("group allowlist is optional in trusted-header mode", () => {
  const originalWarn = console.warn;
  const warnings = [];
  console.warn = (message) => warnings.push(message);

  try {
    const config = getPreauthConfig({
      PREAUTH_MODE: "trusted-header"
    });

    assert.equal(isPreauthGroupAllowed({}, config), true);
    assert.deepEqual(warnings, [
      "snapreview: PREAUTH_ALLOWED_GROUPS is empty; all authenticated workforce identities will pass the trusted-header group gate"
    ]);
  } finally {
    console.warn = originalWarn;
  }
});

test("trusted-header mode with allowed groups does not warn", () => {
  const originalWarn = console.warn;
  const warnings = [];
  console.warn = (message) => warnings.push(message);

  try {
    getPreauthConfig({
      PREAUTH_MODE: "trusted-header",
      PREAUTH_ALLOWED_GROUPS: "platform-admins"
    });

    assert.deepEqual(warnings, []);
  } finally {
    console.warn = originalWarn;
  }
});

test("invalid preauth mode is rejected", () => {
  assert.throws(() => getPreauthConfig({ PREAUTH_MODE: "keycloak" }), /Unsupported PREAUTH_MODE/);
});

test("preauth bypass paths stay unauthenticated", () => {
  assert.equal(isPreauthBypassPath("/livez"), true);
  assert.equal(isPreauthBypassPath("/readyz"), true);
  assert.equal(isPreauthBypassPath("/healthz"), true);
  assert.equal(isPreauthBypassPath("/metrics"), true);
  assert.equal(isPreauthBypassPath("/"), false);
});
