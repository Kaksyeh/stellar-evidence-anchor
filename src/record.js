// Evidence records: validation, canonicalization, and hashing.
//
// A record is a plain JSON object describing one dated piece of evidence.
// The hash that gets anchored on Stellar is SHA-256 over the record's
// canonical JSON form (object keys sorted recursively, no whitespace), so
// the same record always hashes identically regardless of key order or
// formatting in the file it was loaded from.
import { createHash } from "node:crypto";

const REQUIRED_FIELDS = ["title", "source", "observedAt"];

/**
 * Validate an evidence record. Throws with a readable message on problems.
 * Extra fields are allowed and are covered by the hash.
 */
export function validateRecord(record) {
  if (record === null || typeof record !== "object" || Array.isArray(record)) {
    throw new Error("evidence record must be a JSON object");
  }
  for (const field of REQUIRED_FIELDS) {
    if (typeof record[field] !== "string" || record[field].trim() === "") {
      throw new Error(`evidence record is missing required string field "${field}"`);
    }
  }
  if (Number.isNaN(Date.parse(record.observedAt))) {
    throw new Error(
      `evidence record field "observedAt" must be an ISO 8601 timestamp, got "${record.observedAt}"`
    );
  }
  return record;
}

/**
 * Canonical JSON: object keys sorted recursively, arrays kept in order,
 * no insignificant whitespace. Only JSON values are supported.
 */
export function canonicalize(value) {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalize).join(",")}]`;
  }
  const keys = Object.keys(value).sort();
  const parts = keys.map((key) => `${JSON.stringify(key)}:${canonicalize(value[key])}`);
  return `{${parts.join(",")}}`;
}

/** SHA-256 of the canonical record, as lowercase hex (64 chars / 32 bytes). */
export function hashRecord(record) {
  validateRecord(record);
  return createHash("sha256").update(canonicalize(record), "utf8").digest("hex");
}
