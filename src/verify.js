// Verification: does the chain agree with this record file?
//
// The pure evaluator below takes already-fetched on-chain values so it can
// be unit-tested offline; `verifyOnChain` is the thin network wrapper.
import { hashRecord } from "./record.js";
import {
  anchorDataKey,
  attestDataKey,
  readDataEntry,
  readTransactionMemo,
} from "./stellar.js";

/**
 * Evaluate fetched on-chain evidence against a record hash.
 *
 * Inputs (all optional except recordHash; absent inputs are skipped, but at
 * least one anchor proof and one attestation proof must be present to pass):
 *   anchorAccount / attestAccount  account IDs the entries were read from
 *   anchorEntry / attestEntry      data-entry values (hex) or null
 *   anchorTx / attestTx            { memoHashHex, sourceAccount, createdAt } or null
 *
 * Returns { ok, checks: [{ name, ok, detail }] }.
 */
export function evaluateVerification({
  recordHash,
  anchorAccount = null,
  attestAccount = null,
  anchorEntry = undefined,
  attestEntry = undefined,
  anchorTx = undefined,
  attestTx = undefined,
}) {
  const checks = [];
  const add = (name, ok, detail) => checks.push({ name, ok, detail });

  let anchorProofs = 0;
  let attestProofs = 0;

  if (anchorEntry !== undefined) {
    const ok = anchorEntry === recordHash;
    if (ok) anchorProofs++;
    add(
      "anchor data entry",
      ok,
      anchorEntry === null
        ? `no "${anchorDataKey(recordHash)}" entry on ${anchorAccount}`
        : ok
          ? `${anchorAccount} holds the record hash`
          : `entry value ${anchorEntry} != record hash ${recordHash}`
    );
  }
  if (attestEntry !== undefined) {
    const ok = attestEntry === recordHash;
    if (ok) attestProofs++;
    add(
      "attestation data entry",
      ok,
      attestEntry === null
        ? `no "${attestDataKey(recordHash)}" entry on ${attestAccount}`
        : ok
          ? `${attestAccount} holds the record hash`
          : `entry value ${attestEntry} != record hash ${recordHash}`
    );
  }
  if (anchorTx !== undefined) {
    const ok = anchorTx !== null && anchorTx.memoHashHex === recordHash;
    if (ok) anchorProofs++;
    add(
      "anchor transaction memo",
      ok,
      anchorTx === null
        ? "anchor transaction not found on Horizon"
        : ok
          ? `memo hash matches, ledger time ${anchorTx.createdAt}, source ${anchorTx.sourceAccount}`
          : `memo hash ${anchorTx.memoHashHex} != record hash ${recordHash}`
    );
  }
  if (attestTx !== undefined) {
    const ok = attestTx !== null && attestTx.memoHashHex === recordHash;
    if (ok) attestProofs++;
    add(
      "attestation transaction memo",
      ok,
      attestTx === null
        ? "attestation transaction not found on Horizon"
        : ok
          ? `memo hash matches, ledger time ${attestTx.createdAt}, source ${attestTx.sourceAccount}`
          : `memo hash ${attestTx.memoHashHex} != record hash ${recordHash}`
    );
  }

  // Self-attestation proves nothing: the attester must be a different
  // account from the anchor, whichever identifiers we were given.
  const anchorId = anchorAccount ?? anchorTx?.sourceAccount ?? null;
  const attestId = attestAccount ?? attestTx?.sourceAccount ?? null;
  if (anchorId !== null && attestId !== null) {
    add(
      "independent attester",
      anchorId !== attestId,
      anchorId !== attestId
        ? "anchor and attestation come from different accounts"
        : "anchor and attestation come from the SAME account"
    );
  }

  add("anchor present", anchorProofs > 0, anchorProofs > 0 ? "yes" : "no matching anchor proof");
  add(
    "attestation present",
    attestProofs > 0,
    attestProofs > 0 ? "yes" : "no matching attestation proof"
  );

  return { ok: checks.every((check) => check.ok), checks };
}

/**
 * Fetch on-chain state from Horizon and evaluate it against a record.
 * Provide account IDs, transaction hashes, or both.
 */
export async function verifyOnChain(
  client,
  record,
  { anchorAccount = null, attestAccount = null, anchorTxHash = null, attestTxHash = null } = {}
) {
  const recordHash = hashRecord(record);
  const [anchorEntry, attestEntry, anchorTx, attestTx] = await Promise.all([
    anchorAccount ? readDataEntry(client, anchorAccount, anchorDataKey(recordHash)) : undefined,
    attestAccount ? readDataEntry(client, attestAccount, attestDataKey(recordHash)) : undefined,
    anchorTxHash ? readTransactionMemo(client, anchorTxHash) : undefined,
    attestTxHash ? readTransactionMemo(client, attestTxHash) : undefined,
  ]);
  const result = evaluateVerification({
    recordHash,
    anchorAccount,
    attestAccount,
    anchorEntry,
    attestEntry,
    anchorTx,
    attestTx,
  });
  return { recordHash, ...result };
}
