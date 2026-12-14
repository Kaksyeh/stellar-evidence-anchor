// Stellar classic testnet access: anchoring, attesting, and reading back.
//
// An anchor (or attestation) is one transaction carrying the record hash
// twice:
//   - as the transaction memo (MEMO_HASH, exactly the 32 hash bytes), which
//     permanently timestamps it in the ledger, and
//   - as a manage-data entry on the signing account, which anyone can read
//     back later with a single Horizon account lookup.
//
// Data-entry layout (keys and values are capped at 64 bytes by the network):
//   anchor:  key "proofanchor:<first 16 hex of hash>",        value = full hex hash
//   attest:  key "proofanchor-attest:<first 16 hex of hash>", value = full hex hash
//
// Horizon is accessed with plain fetch; the Stellar SDK is used only for
// keypairs, transaction building, and signing.
import {
  Account,
  BASE_FEE,
  Keypair,
  Memo,
  Networks,
  Operation,
  TransactionBuilder,
} from "@stellar/stellar-sdk";

export const DEFAULT_HORIZON_URL = "https://horizon-testnet.stellar.org";
export const FRIENDBOT_URL = "https://friendbot.stellar.org";

export function createHorizonClient(url = process.env.HORIZON_URL || DEFAULT_HORIZON_URL) {
  return { baseUrl: url.replace(/\/$/, "") };
}

export function anchorDataKey(hashHex) {
  return `proofanchor:${hashHex.slice(0, 16)}`;
}

export function attestDataKey(hashHex) {
  return `proofanchor-attest:${hashHex.slice(0, 16)}`;
}

/** GET JSON from Horizon, retrying transient network errors. Null on 404. */
async function horizonGet(client, path) {
  let lastError;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(`${client.baseUrl}${path}`);
      if (response.status === 404) return null;
      if (!response.ok) {
        throw new Error(`Horizon GET ${path} failed: HTTP ${response.status}`);
      }
      return await response.json();
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
    }
  }
  throw lastError;
}

/** Fund a fresh testnet account via friendbot and wait until it exists. */
export async function fundTestnetAccount(client, publicKey) {
  const response = await fetch(`${FRIENDBOT_URL}/?addr=${encodeURIComponent(publicKey)}`);
  if (!response.ok) {
    throw new Error(`friendbot funding failed for ${publicKey}: HTTP ${response.status}`);
  }
  // Friendbot returns before the account is necessarily visible on Horizon.
  for (let attempt = 0; attempt < 30; attempt++) {
    const account = await horizonGet(client, `/accounts/${publicKey}`);
    if (account !== null) return account;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`account ${publicKey} did not appear on Horizon after friendbot funding`);
}

async function submitHashTransaction(client, keypair, dataKey, hashHex) {
  const accountJson = await horizonGet(client, `/accounts/${keypair.publicKey()}`);
  if (accountJson === null) {
    throw new Error(`account ${keypair.publicKey()} not found on testnet (fund it first)`);
  }
  const account = new Account(keypair.publicKey(), accountJson.sequence);
  const transaction = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(Operation.manageData({ name: dataKey, value: hashHex }))
    .addMemo(Memo.hash(Buffer.from(hashHex, "hex")))
    .setTimeout(120)
    .build();
  transaction.sign(keypair);

  const response = await fetch(`${client.baseUrl}/transactions`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ tx: transaction.toXDR() }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const codes = body.extras?.result_codes;
    const detail = codes
      ? `transaction=${codes.transaction}, operations=${(codes.operations ?? []).join(",")}`
      : (body.title ?? `HTTP ${response.status}`);
    throw new Error(`transaction submission failed: ${detail}`);
  }
  return { hash: body.hash, ledger: body.ledger, account: keypair.publicKey() };
}

/** Anchor a record hash from the agent's account. Returns tx details. */
export function anchorHash(client, keypair, hashHex) {
  return submitHashTransaction(client, keypair, anchorDataKey(hashHex), hashHex);
}

/** Attest a record hash from a second account. Returns tx details. */
export function attestHash(client, keypair, hashHex) {
  return submitHashTransaction(client, keypair, attestDataKey(hashHex), hashHex);
}

/**
 * Read one data entry from an account. Horizon returns values base64-encoded;
 * returns the decoded string, or null if the entry (or account) is absent.
 */
export async function readDataEntry(client, accountId, dataKey) {
  const account = await horizonGet(client, `/accounts/${accountId}`);
  const encoded = account?.data?.[dataKey];
  if (encoded === undefined) return null;
  return Buffer.from(encoded, "base64").toString("utf8");
}

/**
 * Fetch a transaction's memo hash, source account, and ledger close time.
 * Returns null if the transaction does not exist.
 */
export async function readTransactionMemo(client, txHash) {
  const tx = await horizonGet(client, `/transactions/${txHash}`);
  if (tx === null) return null;
  return {
    hash: tx.hash,
    sourceAccount: tx.source_account,
    createdAt: tx.created_at,
    memoType: tx.memo_type,
    // Horizon base64-encodes hash memos; normalize to hex for comparison.
    memoHashHex:
      tx.memo_type === "hash" && tx.memo
        ? Buffer.from(tx.memo, "base64").toString("hex")
        : null,
  };
}

export { Keypair };
