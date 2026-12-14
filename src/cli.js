#!/usr/bin/env node
// ProofAnchor CLI.
//
//   proofanchor hash    <record.json>
//   proofanchor anchor  <record.json>            (signs with $PROOFANCHOR_SECRET)
//   proofanchor attest  <record.json>            (signs with $PROOFANCHOR_SECRET)
//   proofanchor verify  <record.json> --anchor-account G... --attest-account G...
//                                     [--anchor-tx HASH] [--attest-tx HASH]
//
// Secrets are read from the environment only, never from argv, so they do
// not leak into shell history or process listings. Testnet only.
import { readFile } from "node:fs/promises";
import { hashRecord } from "./record.js";
import { Keypair, anchorHash, attestHash, createHorizonClient } from "./stellar.js";
import { verifyOnChain } from "./verify.js";

const USAGE = `Usage:
  proofanchor hash    <record.json>
  proofanchor anchor  <record.json>
  proofanchor attest  <record.json>
  proofanchor verify  <record.json> --anchor-account G... --attest-account G...
                                    [--anchor-tx HASH] [--attest-tx HASH]

Environment:
  PROOFANCHOR_SECRET   testnet secret key for anchor/attest signing
  HORIZON_URL          Horizon endpoint (default: Stellar testnet)`;

async function loadRecord(path) {
  return JSON.parse(await readFile(path, "utf8"));
}

function signingKeypair() {
  const secret = process.env.PROOFANCHOR_SECRET;
  if (!secret) {
    throw new Error("set PROOFANCHOR_SECRET to a Stellar testnet secret key (S...)");
  }
  return Keypair.fromSecret(secret);
}

function parseFlags(args) {
  const flags = {};
  for (let i = 0; i < args.length; i += 2) {
    const name = args[i];
    if (!name.startsWith("--") || args[i + 1] === undefined) {
      throw new Error(`expected --flag value pairs, got "${args.slice(i).join(" ")}"`);
    }
    flags[name.slice(2)] = args[i + 1];
  }
  return flags;
}

async function main(argv) {
  const [command, recordPath, ...rest] = argv;
  if (!command || !recordPath) {
    console.error(USAGE);
    return 2;
  }
  const record = await loadRecord(recordPath);
  const recordHash = hashRecord(record);

  if (command === "hash") {
    console.log(recordHash);
    return 0;
  }

  const client = createHorizonClient();

  if (command === "anchor" || command === "attest") {
    const keypair = signingKeypair();
    const submit = command === "anchor" ? anchorHash : attestHash;
    const result = await submit(client, keypair, recordHash);
    console.log(`${command === "anchor" ? "Anchored" : "Attested"} record hash ${recordHash}`);
    console.log(`  account: ${result.account}`);
    console.log(`  tx:      ${result.hash} (ledger ${result.ledger})`);
    console.log(`  explorer: https://stellar.expert/explorer/testnet/tx/${result.hash}`);
    return 0;
  }

  if (command === "verify") {
    const flags = parseFlags(rest);
    const result = await verifyOnChain(client, record, {
      anchorAccount: flags["anchor-account"] ?? null,
      attestAccount: flags["attest-account"] ?? null,
      anchorTxHash: flags["anchor-tx"] ?? null,
      attestTxHash: flags["attest-tx"] ?? null,
    });
    console.log(`Record hash: ${result.recordHash}`);
    for (const check of result.checks) {
      console.log(`  ${check.ok ? "PASS" : "FAIL"}  ${check.name} — ${check.detail}`);
    }
    if (result.ok) {
      console.log("VERIFIED: record matches its on-chain anchor and attestation.");
      return 0;
    }
    console.error("VERIFICATION FAILED: record does not match the on-chain evidence.");
    return 1;
  }

  console.error(`Unknown command "${command}"\n\n${USAGE}`);
  return 2;
}

main(process.argv.slice(2))
  .then((code) => process.exit(code))
  .catch((error) => {
    console.error(`Error: ${error.message}`);
    process.exit(1);
  });
