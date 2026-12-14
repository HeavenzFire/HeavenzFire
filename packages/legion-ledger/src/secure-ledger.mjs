import { createHash, randomUUID, sign as cryptoSign, verify as cryptoVerify } from "node:crypto";
import { mkdir, open, readFile } from "node:fs/promises";
import path from "node:path";
import { buildEvent, verifyChain, canonicalize } from "./ledger.js";

export const LEDGER_PROTOCOL = "heavenzfire.event.v1";
export const CHECKPOINT_PROTOCOL = "heavenzfire.anchor.v1";
export const PQ_ALGORITHM = "ML-DSA-65";
const GENESIS = "GENESIS";

const sha256 = value => createHash("sha256").update(value).digest("hex");
const bytes = value => Buffer.from(value, "utf8");
const hex = value => /^[a-f0-9]{64}$/.test(value);

function requireText(value, name) {
  if (typeof value !== "string" || !value.trim()) throw new TypeError(name + " is required");
  return value.trim();
}

export function createNodeMlDsa65Provider({ keyId, privateKey, publicKey }) {
  requireText(keyId, "keyId");
  if (privateKey?.asymmetricKeyType !== "ml-dsa-65" || publicKey?.asymmetricKeyType !== "ml-dsa-65") {
    throw new Error("ML-DSA-65 KeyObjects required; unsupported runtimes fail closed");
  }
  return Object.freeze({
    algorithm: PQ_ALGORITHM,
    keyId,
    sign: async data => cryptoSign(null, Buffer.from(data), privateKey),
    verify: async (data, signature) => cryptoVerify(null, Buffer.from(data), publicKey, Buffer.from(signature))
  });
}

function checkpointBody(events, { createdAt = new Date().toISOString(), previousAnchorHash = null } = {}) {
  if (!Array.isArray(events) || events.length === 0) throw new TypeError("Cannot checkpoint an empty ledger");
  const last = events.at(-1);
  if (!last || !hex(last.hash)) throw new TypeError("Ledger head hash is invalid");
  if (previousAnchorHash !== null && !hex(previousAnchorHash)) throw new TypeError("previousAnchorHash must be SHA-256");
  if (!Number.isFinite(Date.parse(createdAt))) throw new TypeError("createdAt must be a valid timestamp");
  return {
    protocol: CHECKPOINT_PROTOCOL,
    ledger_id: last.ledger_id,
    sequence: last.clock.sequence,
    head_hash: last.hash,
    previous_anchor_hash: previousAnchorHash,
    created_at: new Date(createdAt).toISOString()
  };
}

export async function signCheckpoint(events, signer, options = {}) {
  if (signer?.algorithm !== PQ_ALGORITHM || typeof signer.sign !== "function") {
    throw new Error("A real ML-DSA-65 signing provider is required; no classical fallback");
  }
  const checkpoint = checkpointBody(events, options);
  const checkpointHash = sha256(canonicalize(checkpoint));
  const signature = await signer.sign(bytes(checkpointHash));
  if (!(signature instanceof Uint8Array) || signature.length === 0) throw new Error("Signer returned no signature bytes");
  return {
    algorithm: PQ_ALGORITHM,
    key_id: requireText(signer.keyId, "signer.keyId"),
    checkpoint,
    checkpoint_hash: checkpointHash,
    signature_base64: Buffer.from(signature).toString("base64")
  };
}

export async function verifySignedCheckpoint(record, verifier) {
  if (record?.algorithm !== PQ_ALGORITHM || verifier?.algorithm !== PQ_ALGORITHM ||
      typeof verifier.verify !== "function" || record.key_id !== verifier.keyId) {
    return { valid: false, reason: "signature_provider_or_key_mismatch" };
  }
  if (!record.checkpoint || record.checkpoint.protocol !== CHECKPOINT_PROTOCOL ||
      !hex(record.checkpoint_hash) || !/^[A-Za-z0-9+/]+={0,2}$/.test(record.signature_base64 ?? "")) {
    return { valid: false, reason: "checkpoint_envelope" };
  }
  const expected = sha256(canonicalize(record.checkpoint));
  if (expected !== record.checkpoint_hash) return { valid: false, reason: "checkpoint_hash" };
  let signature;
  try { signature = Buffer.from(record.signature_base64, "base64"); } catch { return { valid: false, reason: "signature_encoding" }; }
  const valid = await verifier.verify(bytes(expected), signature);
  return { valid: valid === true, reason: valid === true ? "ok" : "signature_invalid", checkpoint_hash: expected };
}

async function acquireLock(lockPath) {
  try { return await open(lockPath, "wx", 0o600); }
  catch (error) {
    if (error.code === "EEXIST") throw new Error("LEDGER_LOCKED: another writer owns the journal; inspect stale lock before recovery");
    throw error;
  }
}

export async function replayJournal(journalPath, { expectedLedgerId } = {}) {
  let raw;
  try { raw = await readFile(journalPath, "utf8"); }
  catch (error) { if (error.code === "ENOENT") return { events: [], verification: { valid: true, count: 0, head_hash: GENESIS } }; throw error; }
  if (raw && !raw.endsWith("\n")) throw new Error("JOURNAL_TRUNCATED: final record is not newline-terminated");
  const lines = raw.split("\n").filter(Boolean);
  const events = lines.map((line, index) => {
    try { return JSON.parse(line); } catch { throw new Error("JOURNAL_INVALID_JSON at line " + (index + 1)); }
  });
  const verification = await verifyChain(events, { expectedLedgerId });
  if (!verification.valid) throw new Error("JOURNAL_INTEGRITY_FAILURE: " + verification.reason + " at index " + verification.index);
  return { events, verification };
}

export async function appendJournal(journalPath, input, { writerId, lockPath = journalPath + ".lock" } = {}) {
  requireText(journalPath, "journalPath");
  requireText(writerId, "writerId");
  await mkdir(path.dirname(path.resolve(journalPath)), { recursive: true });
  const lock = await acquireLock(lockPath);
  try {
    const { events, verification } = await replayJournal(journalPath, { expectedLedgerId: input.ledger_id });
    const event = await buildEvent(input, {
      prevHash: verification.head_hash,
      sequence: verification.count + 1,
      lamport: events.length ? events.at(-1).clock.lamport + 1 : 1,
      writerId
    });
    const file = await open(journalPath, "a", 0o600);
    try { await file.writeFile(canonicalize(event) + "\n", "utf8"); await file.sync(); }
    finally { await file.close(); }
    return event;
  } finally {
    await lock.close();
    const { unlink } = await import("node:fs/promises");
    await unlink(lockPath).catch(() => {});
  }
}

export async function appendLocalAnchor(anchorPath, signedCheckpoint) {
  if (signedCheckpoint?.algorithm !== PQ_ALGORITHM || signedCheckpoint?.checkpoint?.protocol !== CHECKPOINT_PROTOCOL) {
    throw new TypeError("A signed ML-DSA-65 checkpoint is required");
  }
  await mkdir(path.dirname(path.resolve(anchorPath)), { recursive: true });
  const file = await open(anchorPath, "a", 0o600);
  try { await file.writeFile(canonicalize(signedCheckpoint) + "\n", "utf8"); await file.sync(); }
  finally { await file.close(); }
  return { stored: true, checkpoint_hash: signedCheckpoint.checkpoint_hash };
}

export async function publishOfflineAnchors(anchorPath, adapter, verifier) {
  if (!adapter || typeof adapter.publish !== "function") throw new TypeError("Anchor adapter.publish is required");
  const raw = await readFile(anchorPath, "utf8");
  if (raw && !raw.endsWith("\n")) throw new Error("ANCHOR_JOURNAL_TRUNCATED");
  const records = raw.split("\n").filter(Boolean).map(line => JSON.parse(line));
  const published = [];
  for (const record of records) {
    const check = await verifySignedCheckpoint(record, verifier);
    if (!check.valid) throw new Error("ANCHOR_SIGNATURE_INVALID: " + check.reason);
    const result = await adapter.publish(record);
    published.push({ checkpoint_hash: record.checkpoint_hash, result });
  }
  return { published: published.length, records: published };
}

export function compareAnchors(local, remote) {
  if (!local || !remote || local.protocol !== CHECKPOINT_PROTOCOL || remote.protocol !== CHECKPOINT_PROTOCOL) {
    return { status: "invalid", reason: "checkpoint_missing_or_invalid" };
  }
  if (local.ledger_id !== remote.ledger_id) return { status: "fork", reason: "ledger_id_mismatch" };
  if (local.sequence === remote.sequence && local.head_hash !== remote.head_hash) return { status: "fork", reason: "same_sequence_different_head" };
  if (remote.sequence > local.sequence) return { status: "rollback", reason: "remote_anchor_ahead_of_local" };
  if (local.sequence > remote.sequence) return { status: "local_ahead", reason: "local_events_not_yet_anchored" };
  return { status: "anchored", reason: "head_matches" };
}

export function checkpointDigest(checkpoint) {
  return sha256(canonicalize(checkpoint));
}
