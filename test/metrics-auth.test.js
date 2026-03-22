import test from "node:test";
import assert from "node:assert/strict";
import { isMetricsRequestAuthorized } from "../src/metrics-auth.js";

test("metrics endpoint stays open when METRICS_TOKEN is unset", () => {
  assert.equal(isMetricsRequestAuthorized(undefined, {}), true);
});

test("metrics endpoint accepts the configured bearer token", () => {
  assert.equal(isMetricsRequestAuthorized("Bearer secret-token", {
    METRICS_TOKEN: "secret-token"
  }), true);
});

test("metrics endpoint rejects missing or incorrect bearer tokens", () => {
  const env = { METRICS_TOKEN: "secret-token" };

  assert.equal(isMetricsRequestAuthorized(undefined, env), false);
  assert.equal(isMetricsRequestAuthorized("Bearer wrong-token", env), false);
  assert.equal(isMetricsRequestAuthorized("Basic abc123", env), false);
});
