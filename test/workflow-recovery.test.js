import test from "node:test";
import assert from "node:assert/strict";
import { resolveAuthRecoveryLocation, resolveSelectedKey } from "../public/workflow-recovery.js";

test("resolveSelectedKey preserves the active selection when it stays visible", () => {
  const pullRequests = [
    { repoFullName: "acme/api", number: 1 },
    { repoFullName: "acme/web", number: 2 }
  ];

  assert.equal(resolveSelectedKey(pullRequests, "acme/web#2"), "acme/web#2");
});

test("resolveSelectedKey falls forward to the first visible pull request", () => {
  const pullRequests = [
    { repoFullName: "acme/api", number: 1 },
    { repoFullName: "acme/web", number: 2 }
  ];

  assert.equal(resolveSelectedKey(pullRequests, "acme/ops#9"), "acme/api#1");
  assert.equal(resolveSelectedKey(pullRequests, null), null);
});

test("resolveAuthRecoveryLocation prefers the explicit loginUrl on 401 responses", () => {
  assert.equal(
    resolveAuthRecoveryLocation({ status: 401, redirected: false, url: "" }, { loginUrl: "/login?returnTo=%2Fpulls" }),
    "/login?returnTo=%2Fpulls"
  );
});

test("resolveAuthRecoveryLocation detects a redirected login page fallback", () => {
  assert.equal(
    resolveAuthRecoveryLocation({ status: 200, redirected: true, url: "https://snapreview.example.com/login?returnTo=%2Fpulls" }),
    "https://snapreview.example.com/login?returnTo=%2Fpulls"
  );
});
