import test from "node:test";
import assert from "node:assert/strict";
import { buildLoginUrl, resolveReturnToFromRequest, sanitizeReturnToPath } from "../src/return-to.js";

test("sanitizeReturnToPath keeps same-origin workspace paths and rejects api paths", () => {
  assert.equal(sanitizeReturnToPath("/pulls?tab=queue", { appBaseUrl: "https://snapreview.example.com" }), "/pulls?tab=queue");
  assert.equal(sanitizeReturnToPath("https://snapreview.example.com/api/dashboard", { appBaseUrl: "https://snapreview.example.com" }), "/");
});

test("sanitizeReturnToPath rejects cross-origin return targets", () => {
  assert.equal(sanitizeReturnToPath("https://evil.example.com/phish", { appBaseUrl: "https://snapreview.example.com" }), null);
});

test("resolveReturnToFromRequest uses same-origin referer for api requests", () => {
  const req = {
    path: "/api/dashboard",
    originalUrl: "/api/dashboard",
    headers: {
      referer: "https://snapreview.example.com/pulls?view=compact"
    },
    get(name) {
      return this.headers[name];
    }
  };

  assert.equal(resolveReturnToFromRequest(req, { appBaseUrl: "https://snapreview.example.com" }), "/pulls?view=compact");
});

test("buildLoginUrl encodes a preserved workspace return target", () => {
  assert.equal(buildLoginUrl("/pulls?view=compact"), "/login?returnTo=%2Fpulls%3Fview%3Dcompact");
  assert.equal(buildLoginUrl("/"), "/login");
});
