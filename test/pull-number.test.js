import test from "node:test";
import assert from "node:assert/strict";
import { coercePullNumber, isValidPullNumber } from "../src/pull-number.js";

test("pull numbers must be positive safe integers", () => {
  assert.equal(isValidPullNumber(1), true);
  assert.equal(isValidPullNumber(Number.MAX_SAFE_INTEGER), true);

  assert.equal(isValidPullNumber(0), false);
  assert.equal(isValidPullNumber(-1), false);
  assert.equal(isValidPullNumber(1.5), false);
  assert.equal(isValidPullNumber(Number.MAX_SAFE_INTEGER + 1), false);
});

test("pull number coercion rejects malformed values", () => {
  assert.equal(coercePullNumber("42"), 42);
  assert.equal(coercePullNumber("1.5"), null);
  assert.equal(coercePullNumber("-1"), null);
  assert.equal(coercePullNumber("0"), null);
  assert.equal(coercePullNumber(String(Number.MAX_SAFE_INTEGER + 1)), null);
  assert.equal(coercePullNumber("abc"), null);
});
