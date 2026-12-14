import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { canonicalize, hashRecord, validateRecord } from "../src/record.js";

const record = {
  title: "Official results published",
  source: "https://example.com/results",
  observedAt: "2026-12-14T16:05:00Z",
  market: "Sample market?",
};

test("canonicalize sorts object keys recursively", () => {
  assert.equal(
    canonicalize({ b: 1, a: { d: 4, c: 3 } }),
    '{"a":{"c":3,"d":4},"b":1}'
  );
});

test("canonicalize keeps array order and handles primitives", () => {
  assert.equal(canonicalize([3, 1, "x", null, true]), '[3,1,"x",null,true]');
});

test("hash is independent of key order in the source object", () => {
  const reordered = {
    market: record.market,
    observedAt: record.observedAt,
    source: record.source,
    title: record.title,
  };
  assert.equal(hashRecord(reordered), hashRecord(record));
});

test("hash is SHA-256 of the canonical form", () => {
  const expected = createHash("sha256")
    .update(canonicalize(record), "utf8")
    .digest("hex");
  assert.equal(hashRecord(record), expected);
  assert.match(hashRecord(record), /^[0-9a-f]{64}$/);
});

test("tampering with any field changes the hash", () => {
  const original = hashRecord(record);
  for (const field of Object.keys(record)) {
    const value = field === "observedAt" ? "2026-12-14T16:06:00Z" : `${record[field]}!`;
    const tampered = { ...record, [field]: value };
    assert.notEqual(hashRecord(tampered), original, `field ${field}`);
  }
  const withExtraField = { ...record, note: "added later" };
  assert.notEqual(hashRecord(withExtraField), original);
});

test("validateRecord rejects missing or malformed fields", () => {
  assert.throws(() => validateRecord(null), /must be a JSON object/);
  assert.throws(() => validateRecord([1, 2]), /must be a JSON object/);
  assert.throws(
    () => validateRecord({ source: "s", observedAt: record.observedAt }),
    /missing required string field "title"/
  );
  assert.throws(
    () => validateRecord({ ...record, title: "  " }),
    /missing required string field "title"/
  );
  assert.throws(
    () => validateRecord({ ...record, observedAt: "last Tuesday" }),
    /ISO 8601/
  );
});

test("validateRecord allows extra fields", () => {
  assert.equal(validateRecord({ ...record, agent: "kaksyeh.ai" }).agent, "kaksyeh.ai");
});
