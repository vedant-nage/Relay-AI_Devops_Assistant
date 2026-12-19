const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createSecretFilter } = require("../../src/security/secrets");
const { redact } = require("../../src/diagnostics/analyze");
const { transport } = require("../../src/providers/http-transport");
const { inventoryPages } = require("../../src/providers/aws");
const { handleError } = require("../../src/middleware/errors");

test("unknown credential formats are redacted without changing ordinary connector identifiers", () => {
  const secrets = [
    "xsmtpsib-" + "a".repeat(45),
    "xkeysib-" + "b".repeat(45),
    "ASIA" + "C".repeat(16),
    "postgres://alice:synthetic-value@db.test",
    "eyJabc.def.ghi",
  ];
  const ordinary = "a".repeat(48);
  const filter = createSecretFilter();
  for (const secret of secrets) {
    assert.ok(!filter.text(secret).includes(secret));
    assert.ok(!redact(secret).includes(secret));
  }
  assert.equal(filter.text(ordinary), ordinary);
  assert.doesNotMatch(filter.text(secrets[3]), /alice|synthetic-value/);
});

test("provider transport rejects noncanonical origins and path traversal before connecting", () => {
  for (const path of [
    "/../secret",
    "/%2e%2e/secret",
    "/%252e%252e/secret",
    "/a%2fb",
    "/a%5cb",
    "//other.example",
    "@other.example/",
    "/a#secret",
    "/a\\b",
  ]) {
    assert.throws(
      () => transport({ endpoint: "https://relay.example" }, path, "GET"),
      /Invalid provider request path/,
    );
  }
  assert.throws(
    () =>
      transport(
        { endpoint: "https://alice:secret@relay.example" },
        "/api",
        "GET",
      ),
    /Invalid provider request path/,
  );
});

test("AWS inventory rejects repeated pages and respects cancellation between pages", async () => {
  const active = new AbortController();
  let count = 0;
  await assert.rejects(
    inventoryPages(async () => {
      count++;
      return { NextToken: "repeat" };
    }, active.signal),
    /Inventory page limit/,
  );
  assert.equal(count, 2);
  const aborted = new AbortController();
  aborted.abort();
  await assert.rejects(
    inventoryPages(async () => assert.fail("must not fetch"), aborted.signal),
    /abort/i,
  );
  const result = await inventoryPages(
    async () => ({
      Reservations: [
        {
          Instances: [
            {
              InstanceId: "i-fixture",
              State: { Name: "running" },
              InstanceType: "fixture",
            },
          ],
        },
      ],
    }),
    active.signal,
  );
  assert.equal(result[0].id, "i-fixture");
});

test("timeout errors return a sanitized 504 with no credentials or automatic retry", () => {
  for (const name of [
    "AbortError",
    "TimeoutError",
    "MongoOperationTimeoutError",
  ]) {
    const error = Object.assign(new Error("synthetic-secret"), { name });
    const res = {
      status(code) {
        this.code = code;
        return this;
      },
      json(body) {
        this.body = body;
        return this;
      },
    };
    handleError(error, {}, res);
    assert.equal(res.code, 504);
    assert.match(res.body.error, /Refresh state/);
    assert.doesNotMatch(res.body.error, /synthetic-secret/);
  }
});
