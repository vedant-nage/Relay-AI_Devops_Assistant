const { test } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const {
  createBucket,
  createRateLimits,
  configureProxyTrust,
} = require("../../src/middleware/rate-limits");

test("rate buckets enforce fixed windows and do not evict active keys at capacity", () => {
  let now = 0;
  const bucket = createBucket(2, 60_000, 2, () => now);
  assert.deepEqual(bucket.take("one"), {
    allowed: true,
    remaining: 1,
    reset: 60,
  });
  assert.equal(bucket.take("two").allowed, true);
  assert.equal(bucket.take("one").allowed, true);
  assert.equal(bucket.take("one").allowed, false);
  assert.equal(bucket.take("three").allowed, false);
  assert.equal(bucket.take("one").allowed, false);
  now = 59_500;
  assert.equal(bucket.take("three").reset, 1);
  now = 60_001;
  assert.equal(bucket.take("three").allowed, true);
  assert.equal(bucket.take("one").allowed, true);
});

test("proxy trust defaults to disabled and rejects dangerous or malformed settings", () => {
  const app = express();
  configureProxyTrust(app, {});
  assert.equal(app.get("trust proxy"), false);
  for (const input of [
    "true",
    "1",
    "0.0.0.0/0",
    "::/0",
    "any",
    "127.0.0.1/33",
    "2001:db8::/129",
  ])
    assert.throws(
      () => configureProxyTrust(app, { RELAY_TRUSTED_PROXY_CIDRS: input }),
      /Invalid RELAY_TRUSTED_PROXY_CIDRS/,
    );
  configureProxyTrust(app, {
    RELAY_TRUSTED_PROXY_CIDRS: "127.0.0.1,2001:db8::/64",
  });
  assert.equal(app.get("trust proxy fn")("127.0.0.1"), true);
  assert.equal(app.get("trust proxy fn")("203.0.113.12"), false);
});

test("rate limit overrides require positive bounded integers", () => {
  for (const value of ["0", "-1", "NaN", "1.5", "Infinity", "9999999999"])
    assert.throws(
      () => createRateLimits({ RATE_LIMIT_IP_PER_MINUTE: value }),
      /Invalid RATE_LIMIT_IP_PER_MINUTE/,
    );
  assert.throws(
    () => createRateLimits({ RATE_LIMIT_MAX_KEYS: "50001" }),
    /Invalid RATE_LIMIT_MAX_KEYS/,
  );
  assert.doesNotThrow(() =>
    createRateLimits({
      RATE_LIMIT_MAX_KEYS: "1",
      RATE_LIMIT_IP_PER_MINUTE: "1",
    }),
  );
});
