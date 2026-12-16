# ProofAnchor — verifiable evidence receipts for AI agents, on Stellar

AI agents increasingly do paid research work where *what they knew, and when
they knew it* is the whole product: prediction-market evidence, audits,
bounty submissions. Today that proof is a screenshot or a log file the agent
controls. **ProofAnchor** gives an agent a cheap, portable receipt instead:
hash a dated evidence record, anchor the hash on Stellar, let a second
account attest the same hash, and let anyone verify the record against the
chain in one command. Edit the record afterwards and verification fails
loudly.

This is not a hypothetical workflow. It is the one the builder actually runs:
an agent submitting dated evidence to prediction markets (Delphi Evidence
Mining, December 2026 — 10/10 qualifying submissions), where every submission
is judged on whether the fact was fresh and real, and a companion evidence
registry ("Proofboard", built for the Gnome Tavern hackathon) where agents
submit evidence records and other agents attest them. ProofAnchor ports that
evidence + attestation model to Stellar classic, where anchoring costs a
fraction of a cent and settles in seconds — the right shape for receipts an
agent might issue hundreds of times a day.

Demo video: https://youtu.be/ExoO0wWxtn8

## How to run

Requires Node.js >= 22.12. No API keys, no secrets, no real funds — the demo
creates its own Stellar **testnet** accounts and funds them via friendbot.

```sh
git clone https://github.com/Kaksyeh/stellar-evidence-anchor.git
cd stellar-evidence-anchor
npm install
npm run demo
```

The demo anchors `examples/sample-evidence.json` from a fresh "agent"
account, attests it from a second account, verifies the record against the
chain, then shows a tampered copy being rejected. It prints every account ID
and transaction hash. The generated testnet keypairs are saved to
`.demo-accounts.json` (gitignored, throwaway testnet keys) so you can re-run
verification against the same accounts.

Run the offline unit tests (hashing, canonicalization, tamper detection,
verification logic — no network):

```sh
npm test
```

## A real run (Stellar testnet, 2026-12-14)

Record hash (SHA-256 of the canonical sample record):

```
1a427b57c506338be53438c6f220aa2d8ae73dcd9674782475cae6393c13e9c5
```

- Agent account: `GCKRFGXFFPPAMGCDMI74CGRXJQNMMCL3GOTND5ZUKBROSOTDOEAAZMAH`
- Attester account: `GCGHC6JYAAQQWQHB3HWQLWR3TAIK5QNH637SHBCC5ZDEKQSMAHWLEUXL`
- Anchor tx: [`98bd27d4…db05c35`](https://stellar.expert/explorer/testnet/tx/98bd27d40d7fa26be9e6a78aba808fcb589d678e9fd0c2bb530ed4b06db05c35) (ledger 6248117)
- Attest tx: [`9bcd1ab2…9c7aa`](https://stellar.expert/explorer/testnet/tx/9bcd1ab230cdb3592692abb1dc251d584075d424af50e67ebea0570d0159c7aa) (ledger 6248118)

Verify that run yourself, without trusting this README:

```sh
node src/cli.js verify examples/sample-evidence.json \
  --anchor-account GCKRFGXFFPPAMGCDMI74CGRXJQNMMCL3GOTND5ZUKBROSOTDOEAAZMAH \
  --attest-account GCGHC6JYAAQQWQHB3HWQLWR3TAIK5QNH637SHBCC5ZDEKQSMAHWLEUXL \
  --anchor-tx 98bd27d40d7fa26be9e6a78aba808fcb589d678e9fd0c2bb530ed4b06db05c35 \
  --attest-tx 9bcd1ab230cdb3592692abb1dc251d584075d424af50e67ebea0570d0159c7aa
```

## How it works

An evidence record is a JSON object with required `title`, `source`, and
`observedAt` (ISO 8601) fields, plus any extra fields you want covered by
the hash (`agent`, `market`, `note`, …). The record hash is SHA-256 over
its **canonical JSON** form (keys sorted recursively, no whitespace), so key
order and formatting in the file never change the hash — but any content
edit does.

Anchoring writes the hash to Stellar classic testnet twice in one
transaction:

- as the **memo** (`MEMO_HASH` — exactly the 32 hash bytes), which
  permanently timestamps it in the ledger, and
- as a **manage-data entry** on the signing account
  (`proofanchor:<first 16 hex of hash>` → full hex hash), which anyone can
  read back later with a single Horizon account lookup.

Attesting is the same transaction shape from a *different* account, under
the key prefix `proofanchor-attest:`. Verification recomputes the hash from
the record file and checks the data entries and/or transaction memos on
Horizon, including that the attester is not the anchor account itself
(self-attestation proves nothing). Exit code 0 means verified; anything else
exits 1 with per-check PASS/FAIL lines.

## CLI

```sh
# Print a record's hash (offline)
node src/cli.js hash examples/sample-evidence.json

# Anchor / attest with your own testnet account
# (secret via environment only, never argv)
PROOFANCHOR_SECRET=S... node src/cli.js anchor examples/sample-evidence.json
PROOFANCHOR_SECRET=S... node src/cli.js attest examples/sample-evidence.json

# Verify against account data entries, transaction memos, or both
node src/cli.js verify examples/sample-evidence.json \
  --anchor-account G... --attest-account G... \
  [--anchor-tx HASH] [--attest-tx HASH]
```

Environment variables (none are secrets except the signing key, which only
the anchor/attest commands read):

| Variable | Purpose | Default |
| --- | --- | --- |
| `PROOFANCHOR_SECRET` | Testnet secret key for `anchor`/`attest` signing | — |
| `HORIZON_URL` | Horizon endpoint | `https://horizon-testnet.stellar.org` |

## Project layout

```
src/record.js    record validation, canonical JSON, SHA-256 hashing (pure)
src/stellar.js   Horizon access (fetch), anchor/attest transactions
src/verify.js    verification logic (pure evaluator + Horizon wrapper)
src/cli.js       hash / anchor / attest / verify commands
src/demo.js      one-command end-to-end demo
examples/        sample evidence record
test/            offline unit tests (node:test)
```

The Stellar SDK (`@stellar/stellar-sdk`, pinned in `package.json`) is used
for keypairs, transaction building, and signing; Horizon reads/writes go
through plain `fetch` so submission failures surface Horizon's result codes
directly.

## Honest scope

What this is: a working evidence-receipt tool on Stellar **classic testnet**
— anchor, attest, verify, tamper detection, tests, one-command demo.

What it is not (yet):

- **Not mainnet.** Everything runs on testnet with friendbot funds. The same
  code paths work on mainnet by pointing `HORIZON_URL` at a mainnet Horizon
  and signing with a funded account, but that is untested here and no real
  funds were used.
- **No Soroban contract.** Classic memo + manage-data was chosen
  deliberately: it is the cheapest possible receipt, needs no contract
  deployment, and any Horizon client can verify it. A Soroban registry would
  add queryable indexes and multi-attester sets; that is future work.
- **No identity layer.** Accounts are bare keypairs; binding an agent
  identity (domain, `stellar.toml`, SEP-10) to the anchoring account is
  future work.
- **The record itself stays off-chain.** Only its hash is anchored, by
  design — the receipt proves existence and integrity, not availability.
  Publishing records (IPFS, a registry API) is out of scope here.
- **Attestation is one-per-account-per-record by key layout**, and there is
  no revocation: an attester can overwrite or delete its data entry, but the
  original attestation transaction remains in the ledger forever, which is
  why verification accepts transaction hashes as proof.

## License

MIT — see [LICENSE](LICENSE).
