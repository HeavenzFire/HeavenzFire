import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from "@simplewebauthn/server";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { appendEvidence, verifyLedger } from "../../UnifiedField/FieldCore/evidence-ledger.cjs";

const VAULT_SCHEMA = "heavenzfire.identity-vault.v1";
const EVENT_SCHEMA = "heavenzfire.event.v1";
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const USER_ID_RE = /^[A-Za-z0-9._:-]{1,128}$/;

function sha256(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}
function deriveKey(passphrase, salt) {
  if (typeof passphrase !== "string" || passphrase.length < 12) {
    throw new TypeError("vault_passphrase_must_be_at_least_12_characters");
  }
  return crypto.scryptSync(passphrase, salt, 32, {
    N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024,
  });
}
function encryptState(state, key) {
  const nonce = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(Buffer.from(VAULT_SCHEMA));
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(state), "utf8"),
    cipher.final(),
  ]);
  return {
    schema: VAULT_SCHEMA,
    version: 1,
    kdf: "scrypt-N32768-r8-p1",
    salt: state.__salt,
    algorithm: "aes-256-gcm",
    nonce: nonce.toString("base64"),
    ciphertext: ciphertext.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
  };
}
function decryptState(envelope, key) {
  if (!envelope || envelope.schema !== VAULT_SCHEMA || envelope.version !== 1 ||
      envelope.algorithm !== "aes-256-gcm" || envelope.kdf !== "scrypt-N32768-r8-p1") {
    throw new Error("identity_vault_envelope_invalid");
  }
  const nonce = Buffer.from(envelope.nonce || "", "base64");
  const ciphertext = Buffer.from(envelope.ciphertext || "", "base64");
  const tag = Buffer.from(envelope.tag || "", "base64");
  if (nonce.length !== 12 || tag.length !== 16 || !ciphertext.length) {
    throw new Error("identity_vault_ciphertext_invalid");
  }
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, nonce);
  decipher.setAAD(Buffer.from(VAULT_SCHEMA));
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  const state = JSON.parse(plain);
  if (!state || state.schema !== VAULT_SCHEMA || state.version !== 1 ||
      !state.users || !state.credentials || !state.challenges) {
    throw new Error("identity_vault_state_invalid");
  }
  state.users = Object.assign(Object.create(null), state.users);
  state.credentials = Object.assign(Object.create(null), state.credentials);
  state.challenges = Object.assign(Object.create(null), state.challenges);
  return state;
}
function persistAtomic(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temp = filePath + "." + crypto.randomUUID() + ".tmp";
  const fd = fs.openSync(temp, "wx", 0o600);
  try {
    fs.writeFileSync(fd, JSON.stringify(value) + "\n", "utf8");
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  try {
    fs.renameSync(temp, filePath);
    try { fs.chmodSync(filePath, 0o600); } catch {}
    try {
      const dir = fs.openSync(path.dirname(filePath), "r");
      try { fs.fsyncSync(dir); } finally { fs.closeSync(dir); }
    } catch {}
  } catch (error) {
    try { fs.unlinkSync(temp); } catch {}
    throw error;
  }
}
function validateConfig({ rpID, expectedOrigin, rpName }) {
  if (typeof rpID !== "string" || !/^[a-z0-9.-]{1,253}$/i.test(rpID) ||
      rpID.startsWith(".") || rpID.endsWith(".")) throw new TypeError("rp_id_invalid");
  const origin = new URL(expectedOrigin);
  if (origin.protocol !== "https:" && origin.hostname !== "localhost") {
    throw new TypeError("webauthn_origin_must_use_https");
  }
  if (origin.username || origin.password || origin.origin !== expectedOrigin) {
    throw new TypeError("webauthn_origin_must_be_canonical");
  }
  if (origin.hostname !== rpID && !origin.hostname.endsWith("." + rpID)) {
    throw new TypeError("rp_id_outside_expected_origin");
  }
  if (typeof rpName !== "string" || !rpName.trim() || rpName.length > 64) {
    throw new TypeError("rp_name_invalid");
  }
}
function challengeFromResponse(response) {
  const encoded = response?.response?.clientDataJSON;
  if (typeof encoded !== "string" || encoded.length > 16384) {
    throw new TypeError("webauthn_client_data_missing_or_oversized");
  }
  let data;
  try { data = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")); }
  catch { throw new TypeError("webauthn_client_data_invalid"); }
  if (!data || typeof data.challenge !== "string" || !/^[A-Za-z0-9_-]{16,512}$/.test(data.challenge)) {
    throw new TypeError("webauthn_challenge_invalid");
  }
  return data.challenge;
}
function safeUserId(userId) {
  if (typeof userId !== "string" || !USER_ID_RE.test(userId) || ["__proto__", "constructor", "prototype"].includes(userId)) {
    throw new TypeError("subject_reference_invalid");
  }
  return userId;
}

/**
 * Relying-party adapter. The WebAuthn cryptographic ceremonies are delegated to
 * the pinned @simplewebauthn/server implementation. The vault encrypts all
 * credential metadata and pending challenges at rest. Authenticator private
 * keys never enter this service.
 */
export class SovereignWebAuthnService {
  constructor({
    vaultPath, vaultPassphrase, ledgerPath, keyring,
    rpID, expectedOrigin, rpName = "HeavenzFire",
    webauthn = {
      generateRegistrationOptions,
      verifyRegistrationResponse,
      generateAuthenticationOptions,
      verifyAuthenticationResponse,
    },
    clock = () => Date.now(),
  }) {
    if (!vaultPath || !ledgerPath || !keyring) throw new TypeError("vault_ledger_and_keyring_required");
    validateConfig({ rpID, expectedOrigin, rpName });
    this.vaultPath = path.resolve(vaultPath);
    this.ledgerPath = path.resolve(ledgerPath);
    this.keyring = keyring;
    this.rpID = rpID;
    this.expectedOrigin = expectedOrigin;
    this.rpName = rpName;
    this.webauthn = webauthn;
    this.clock = clock;
    this.closed = false;
    this.queue = Promise.resolve();

    if (fs.existsSync(this.vaultPath)) {
      const envelope = JSON.parse(fs.readFileSync(this.vaultPath, "utf8"));
      const salt = Buffer.from(envelope.salt || "", "base64");
      if (salt.length !== 16) throw new Error("identity_vault_salt_invalid");
      this.key = deriveKey(vaultPassphrase, salt);
      try { this.state = decryptState(envelope, this.key); }
      catch (error) { this.key.fill(0); this.key = null; throw error; }
    } else {
      const salt = crypto.randomBytes(16);
      this.key = deriveKey(vaultPassphrase, salt);
      this.state = {
        schema: VAULT_SCHEMA, version: 1,
        users: Object.create(null),
        credentials: Object.create(null),
        challenges: Object.create(null),
        __salt: salt.toString("base64"),
      };
      this.persist();
    }
  }

  exclusive(fn) {
    if (this.closed) return Promise.reject(new Error("identity_service_closed"));
    const next = this.queue.then(fn);
    this.queue = next.catch(() => {});
    return next;
  }
  persist() {
    if (this.closed || !this.key) throw new Error("identity_service_closed");
    const salt = this.state.__salt;
    const envelope = encryptState(this.state, this.key);
    envelope.salt = salt;
    persistAtomic(this.vaultPath, envelope);
  }
  async record(type, subjectRef, credentialId) {
    const payload = {
      schema: EVENT_SCHEMA,
      eventId: crypto.randomUUID(),
      type,
      occurredAt: new Date(this.clock()).toISOString(),
      subjectRef: sha256(subjectRef).slice(0, 32),
      credentialRef: credentialId ? sha256(credentialId) : null,
      outcome: "success",
      policyVersion: "heavenzfire.authn.v1",
    };
    const attestation = this.keyring.sign(payload, { purpose: "identity.authn.event", now: this.clock() });
    const signed = { event: payload, attestation };
    const serialized = JSON.stringify(signed);
    appendEvidence(this.ledgerPath, {
      taskId: payload.eventId,
      kind: type,
      summary: serialized,
      actor: "heavenzfire.identity",
      observedAt: payload.occurredAt,
      artifactSha256: sha256(serialized),
    });
  }
  async beginRegistration({ userId, userName, displayName }) {
    return this.exclusive(async () => {
      const subject = safeUserId(userId);
      for (const [id, item] of Object.entries(this.state.challenges)) {
        if (item.expiresAt <= this.clock()) delete this.state.challenges[id];
      }
      if (typeof userName !== "string" || !userName.trim() || userName.length > 128) {
        throw new TypeError("username_invalid");
      }
      const shown = typeof displayName === "string" && displayName.trim()
        ? displayName.trim().slice(0, 128) : userName.trim();
      const user = this.state.users[subject] || {
        userHandle: crypto.randomBytes(32).toString("base64url"),
      };
      this.state.users[subject] = user;
      const existing = Object.values(this.state.credentials)
        .filter((c) => c.userId === subject && c.status === "active");
      const options = await this.webauthn.generateRegistrationOptions({
        rpName: this.rpName,
        rpID: this.rpID,
        userName: userName.trim(),
        userDisplayName: shown,
        userID: new Uint8Array(Buffer.from(user.userHandle, "base64url")),
        attestationType: "none",
        authenticatorSelection: {
          residentKey: "preferred",
          userVerification: "required",
        },
        excludeCredentials: existing.map((c) => ({
          id: c.id, transports: c.transports,
        })),
      });
      this.state.challenges[options.challenge] = {
        kind: "registration", userId: subject,
        challenge: options.challenge,
        expiresAt: this.clock() + CHALLENGE_TTL_MS,
      };
      this.persist();
      return options;
    });
  }
  async finishRegistration({ userId, response }) {
    return this.exclusive(async () => {
      const subject = safeUserId(userId);
      if (!response || typeof response.id !== "string" || !/^[A-Za-z0-9_-]{16,1024}$/.test(response.id)) throw new TypeError("registration_response_invalid");
      const challenge = challengeFromResponse(response);
      const pending = this.state.challenges[challenge];
      if (pending && (pending.kind !== "registration" || pending.userId !== subject)) {
        throw new Error("registration_challenge_context_mismatch");
      }
      if (!pending || pending.expiresAt <= this.clock()) throw new Error("registration_challenge_missing_or_expired");
      delete this.state.challenges[pending.challenge];
      this.persist(); // Consume before verification: failures cannot replay a challenge.
      const verification = await this.webauthn.verifyRegistrationResponse({
        response,
        expectedChallenge: pending.challenge,
        expectedOrigin: this.expectedOrigin,
        expectedRPID: this.rpID,
        requireUserVerification: true,
      });
      if (!verification.verified || !verification.registrationInfo?.credential) {
        throw new Error("webauthn_registration_not_verified");
      }
      const c = verification.registrationInfo.credential;
      const id = c.id;
      if (typeof id !== "string" || !/^[A-Za-z0-9_-]{16,1024}$/.test(id) || id !== response.id || !c.publicKey) throw new Error("webauthn_registration_credential_invalid");
      if (this.state.credentials[id]?.status === "active") throw new Error("webauthn_credential_already_registered");
      this.state.credentials[id] = {
        id, userId: subject,
        publicKey: Buffer.from(c.publicKey).toString("base64url"),
        counter: c.counter,
        transports: response.response?.transports || [],
        deviceType: verification.registrationInfo.credentialDeviceType || "unknown",
        backedUp: verification.registrationInfo.credentialBackedUp === true,
        status: "active",
        createdAt: this.clock(),
      };
      this.persist();
      await this.record("identity.passkey.registered", subject, id);
      return { verified: true, credentialRef: sha256(id), deviceType: this.state.credentials[id].deviceType };
    });
  }
  async beginAuthentication({ userId }) {
    return this.exclusive(async () => {
      const subject = safeUserId(userId);
      for (const [id, item] of Object.entries(this.state.challenges)) {
        if (item.expiresAt <= this.clock()) delete this.state.challenges[id];
      }
      const credentials = Object.values(this.state.credentials)
        .filter((c) => c.userId === subject && c.status === "active");
      if (!credentials.length) throw new Error("no_active_passkeys_for_subject");
      const options = await this.webauthn.generateAuthenticationOptions({
        rpID: this.rpID,
        allowCredentials: credentials.map((c) => ({
          id: c.id, transports: c.transports,
        })),
        userVerification: "required",
      });
      this.state.challenges[options.challenge] = {
        kind: "authentication", userId: subject,
        challenge: options.challenge,
        expiresAt: this.clock() + CHALLENGE_TTL_MS,
      };
      this.persist();
      return options;
    });
  }
  async finishAuthentication({ userId, response }) {
    return this.exclusive(async () => {
      const subject = safeUserId(userId);
      if (!response || typeof response.id !== "string" || !/^[A-Za-z0-9_-]{16,1024}$/.test(response.id)) throw new TypeError("authentication_response_invalid");
      const challenge = challengeFromResponse(response);
      const pending = this.state.challenges[challenge];
      if (pending && (pending.kind !== "authentication" || pending.userId !== subject)) {
        throw new Error("authentication_challenge_context_mismatch");
      }
      if (!pending || pending.expiresAt <= this.clock()) throw new Error("authentication_challenge_missing_or_expired");
      delete this.state.challenges[pending.challenge];
      this.persist(); // One-shot even if verification rejects.
      const credential = this.state.credentials[response.id];
      if (!credential || credential.userId !== subject || credential.status !== "active") {
        throw new Error("webauthn_credential_not_found_or_revoked");
      }
      const verification = await this.webauthn.verifyAuthenticationResponse({
        response,
        expectedChallenge: pending.challenge,
        expectedOrigin: this.expectedOrigin,
        expectedRPID: this.rpID,
        requireUserVerification: true,
        credential: {
          id: credential.id,
          publicKey: new Uint8Array(Buffer.from(credential.publicKey, "base64url")),
          counter: credential.counter,
          transports: credential.transports,
        },
      });
      if (!verification.verified) throw new Error("webauthn_authentication_not_verified");
      credential.counter = verification.authenticationInfo.newCounter;
      credential.backedUp = verification.authenticationInfo.credentialBackedUp === true;
      credential.lastUsedAt = this.clock();
      this.persist();
      await this.record("identity.passkey.authenticated", subject, credential.id);
      return { verified: true, subjectRef: sha256(subject).slice(0, 32) };
    });
  }
  async revokeCredential({ userId, credentialId }) {
    return this.exclusive(async () => {
      const subject = safeUserId(userId);
      const credential = this.state.credentials[credentialId];
      if (!credential || credential.userId !== subject || credential.status !== "active") return false;
      credential.status = "revoked";
      credential.revokedAt = this.clock();
      this.persist();
      await this.record("identity.passkey.revoked", subject, credentialId);
      return true;
    });
  }
  verifyLedger() {
    return verifyLedger(this.ledgerPath);
  }
  close() {
    if (this.key) this.key.fill(0);
    this.key = null;
    this.closed = true;
  }
}
