import test from "node:test";
import assert from "node:assert/strict";
import { TtlCache } from "../src/cache.js";

test("ttl cache evicts the least recently used entry when max size is reached", () => {
  const cache = new TtlCache(60_000, 2);

  cache.set("alpha", "A");
  cache.set("beta", "B");
  assert.equal(cache.get("alpha"), "A");

  cache.set("gamma", "C");

  assert.equal(cache.get("alpha"), "A");
  assert.equal(cache.get("beta"), null);
  assert.equal(cache.get("gamma"), "C");
});

test("ttl cache drops expired entries before enforcing the max size cap", async () => {
  const cache = new TtlCache(5, 2);

  cache.set("alpha", "A");
  await new Promise((resolve) => setTimeout(resolve, 10));

  cache.set("beta", "B");
  cache.set("gamma", "C");

  assert.equal(cache.get("alpha"), null);
  assert.equal(cache.get("beta"), "B");
  assert.equal(cache.get("gamma"), "C");
});
