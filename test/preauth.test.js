import test from "node:test";
import assert from "node:assert/strict";
import { getPreauthConfig, hasPreauthIdentity, isPreauthBypassPath, readPreauthIdentity } from "../src/preauth.js";

test("preauth defaults to disabled mode", () => {
  const config = getPreauthConfig({});
  assert.equal(config.mode, "disabled");
  assert.equal(config.enabled, false);
  assert.equal(config.identityHeader, "x-auth-request-user");
  assert.equal(config.emailHeader, "x-auth-request-email");
});

test("trusted-header mode reads configured identity headers", () => {
  const config = getPreauthConfig({
    PREAUTH_MODE: "trusted-header",
    PREAUTH_IDENTITY_HEADER: "X-Forwarded-User",
    PREAUTH_EMAIL_HEADER: "X-Forwarded-Email"
  });

  const identity = readPreauthIdentity({
    "x-forwarded-user": "alice",
    "x-forwarded-email": "alice@example.com"
  }, config);

  assert.deepEqual(identity, {
    principal: "alice",
    email: "alice@example.com"
  });
  assert.equal(hasPreauthIdentity({ "x-forwarded-user": "alice" }, config), true);
  assert.equal(hasPreauthIdentity({}, config), false);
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
