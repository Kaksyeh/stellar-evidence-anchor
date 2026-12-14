import { test } from "node:test";
import assert from "node:assert/strict";
import { hashRecord } from "../src/record.js";
import { evaluateVerification } from "../src/verify.js";

const record = {
  title: "Official results published",
  source: "https://example.com/results",
  observedAt: "2026-12-14T16:05:00Z",
};
const recordHash = hashRecord(record);
const AGENT = "GAGENTACCOUNTXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX";
const ATTESTER = "GATTESTERACCOUNTXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX";

const goodInputs = {
  recordHash,
  anchorAccount: AGENT,
  attestAccount: ATTESTER,
  anchorEntry: recordHash,
  attestEntry: recordHash,
  anchorTx: { memoHashHex: recordHash, sourceAccount: AGENT, createdAt: "2026-12-14T16:06:00Z" },
  attestTx: { memoHashHex: recordHash, sourceAccount: ATTESTER, createdAt: "2026-12-14T16:07:00Z" },
};

test("matching anchor + attestation verifies", () => {
  const result = evaluateVerification(goodInputs);
  assert.equal(result.ok, true);
  assert.ok(result.checks.every((check) => check.ok));
});

test("tampered record fails against the original on-chain values", () => {
  const tamperedHash = hashRecord({ ...record, title: "Official results published (edited)" });
  const result = evaluateVerification({ ...goodInputs, recordHash: tamperedHash });
  assert.equal(result.ok, false);
  // Every proof check must fail, not just the summary.
  const proofChecks = result.checks.filter((check) => check.name.includes("entry") || check.name.includes("memo"));
  assert.ok(proofChecks.every((check) => !check.ok));
});

test("missing attestation fails even with a good anchor", () => {
  const result = evaluateVerification({
    recordHash,
    anchorAccount: AGENT,
    attestAccount: ATTESTER,
    anchorEntry: recordHash,
    attestEntry: null,
  });
  assert.equal(result.ok, false);
});

test("missing anchor fails even with a good attestation", () => {
  const result = evaluateVerification({
    recordHash,
    anchorAccount: AGENT,
    attestAccount: ATTESTER,
    anchorEntry: null,
    attestEntry: recordHash,
  });
  assert.equal(result.ok, false);
});

test("self-attestation is rejected", () => {
  const result = evaluateVerification({
    ...goodInputs,
    attestAccount: AGENT,
    attestTx: { ...goodInputs.attestTx, sourceAccount: AGENT },
  });
  assert.equal(result.ok, false);
  const independence = result.checks.find((check) => check.name === "independent attester");
  assert.equal(independence.ok, false);
});

test("unknown transactions fail", () => {
  const result = evaluateVerification({
    recordHash,
    anchorTx: null,
    attestTx: null,
  });
  assert.equal(result.ok, false);
});

test("transaction memos alone (no data entries) can verify", () => {
  const result = evaluateVerification({
    recordHash,
    anchorTx: goodInputs.anchorTx,
    attestTx: goodInputs.attestTx,
  });
  assert.equal(result.ok, true);
});
