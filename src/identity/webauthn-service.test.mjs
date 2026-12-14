import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  SovereignWebAuthnService,
} from "./webauthn-service.mjs";
import {
  IdentityKeyring,
  verifyLedgerEventAttestation,
} from "./index.cjs";
import { verifyLedger } from "../../UnifiedField/FieldCore/evidence-ledger.cjs";

function clientData(challenge, type) {
  return Buffer.from(JSON.stringify({
    type, challenge, origin: "https://identity.example.test", crossOrigin: false,
  })).toString("base64url");
}
function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hf-w57-webauthn-"));
  const now = Date.now() + 5000;
  const keyring = IdentityKeyring.create(
    path.join(dir, "signing.keyring.json"),
    "test-only passphrase with sufficient length",
    { identityId: "w5-7-test" },
  );
  const calls = [];
  const webauthn = {
    async generateRegistrationOptions(options) {
      calls.push(["generateRegistrationOptions", options]);
      return { challenge: "registration-challenge", rp: { id: options.rpID } };
    },
    async verifyRegistrationResponse(options) {
      calls.push(["verifyRegistrationResponse", options]);
      const data = JSON.parse(Buffer.from(
        options.response.response.clientDataJSON, "base64url",
      ).toString("utf8"));
      assert.equal(data.challenge, options.expectedChallenge);
      assert.equal(options.expectedOrigin, "https://identity.example.test");
      assert.equal(options.expectedRPID, "identity.example.test");
      return {
        verified: true,
        registrationInfo: {
          credential: {
            id: "passkey-credential-01",
            publicKey: new Uint8Array([1, 2, 3, 4]),
            counter: 0,
          },
          credentialDeviceType: "multiDevice",
          credentialBackedUp: true,
        },
      };
    },
    async generateAuthenticationOptions(options) {
      calls.push(["generateAuthenticationOptions", options]);
      return { challenge: "authentication-challenge", rpId: options.rpID };
    },
    async verifyAuthenticationResponse(options) {
      calls.push(["verifyAuthenticationResponse", options]);
      const data = JSON.parse(Buffer.from(
        options.response.response.clientDataJSON, "base64url",
      ).toString("utf8"));
      assert.equal(data.challenge, options.expectedChallenge);
      assert.equal(options.expectedOrigin, "https://identity.example.test");
      assert.equal(options.expectedRPID, "identity.example.test");
      assert.equal(options.requireUserVerification, true);
      assert.ok(options.credential.publicKey instanceof Uint8Array);
      return {
        verified: true,
        authenticationInfo: {
          newCounter: options.credential.counter + 1,
          credentialBackedUp: true,
        },
      };
    },
  };
  const service = new SovereignWebAuthnService({
    vaultPath: path.join(dir, "identity.vault.json"),
    vaultPassphrase: "vault-only test passphrase 2026",
    ledgerPath: path.join(dir, "identity-events.jsonl"),
    keyring,
    rpID: "identity.example.test",
    expectedOrigin: "https://identity.example.test",
    rpName: "HeavenzFire Test",
    webauthn,
    clock: () => now,
  });
  return { dir, now, keyring, service, calls };
}
function cleanup(f) {
  f.service.close();
  f.keyring.close();
  fs.rmSync(f.dir, { recursive: true, force: true });
}

test("registration options require UV and encrypted vault hides pending challenge and username", async () => {
  const f = fixture();
  try {
    const options = await f.service.beginRegistration({
      userId: "subject:test-01", userName: "test-user", displayName: "Test User",
    });
    assert.equal(options.challenge, "registration-challenge");
    const args = f.calls.find(([name]) => name === "generateRegistrationOptions")[1];
    assert.equal(args.authenticatorSelection.userVerification, "required");
    assert.equal(args.rpID, "identity.example.test");
    const envelope = JSON.parse(fs.readFileSync(path.join(f.dir, "identity.vault.json"), "utf8"));
    assert.equal(envelope.algorithm, "aes-256-gcm");
    assert.equal(envelope.schema, "heavenzfire.identity-vault.v1");
    assert.equal(JSON.stringify(envelope).includes("registration-challenge"), false);
    assert.equal(JSON.stringify(envelope).includes("test-user"), false);
  } finally { cleanup(f); }
});

test("registration verifies challenge/origin/RP ID and persists public credential material encrypted", async () => {
  const f = fixture();
  try {
    await f.service.beginRegistration({ userId: "subject:test-01", userName: "test-user" });
    const result = await f.service.finishRegistration({
      userId: "subject:test-01",
      response: {
        id: "passkey-credential-01",
        response: { clientDataJSON: clientData("registration-challenge", "webauthn.create"), transports: ["internal"] },
      },
    });
    assert.equal(result.verified, true);
    assert.equal(result.deviceType, "multiDevice");
    assert.equal(f.service.state.credentials["passkey-credential-01"].counter, 0);
    const disk = fs.readFileSync(path.join(f.dir, "identity.vault.json"), "utf8");
    assert.equal(disk.includes("passkey-credential-01"), false);
    assert.equal(disk.includes("subject:test-01"), false);
    assert.equal(disk.includes("BEGIN PRIVATE KEY"), false);
    assert.equal(verifyLedger(path.join(f.dir, "identity-events.jsonl")).count, 1);
  } finally { cleanup(f); }
});

test("registration challenge is consumed on failed verification and cannot be replayed", async () => {
  const f = fixture();
  try {
    await f.service.beginRegistration({ userId: "subject:test-01", userName: "test-user" });
    f.service.webauthn.verifyRegistrationResponse = async () => ({ verified: false });
    const response = {
      id: "failed-credential-0001",
      response: { clientDataJSON: clientData("registration-challenge", "webauthn.create") },
    };
    await assert.rejects(f.service.finishRegistration({ userId: "subject:test-01", response }), /not_verified/);
    await assert.rejects(f.service.finishRegistration({ userId: "subject:test-01", response }), /challenge_missing_or_expired/);
  } finally { cleanup(f); }
});

test("authentication verifies a registered passkey, advances counter, and rejects replay", async () => {
  const f = fixture();
  try {
    await f.service.beginRegistration({ userId: "subject:test-01", userName: "test-user" });
    await f.service.finishRegistration({
      userId: "subject:test-01",
      response: {
        id: "passkey-credential-01",
        response: { clientDataJSON: clientData("registration-challenge", "webauthn.create"), transports: ["internal"] },
      },
    });
    const options = await f.service.beginAuthentication({ userId: "subject:test-01" });
    assert.equal(options.challenge, "authentication-challenge");
    const response = {
      id: "passkey-credential-01",
      response: { clientDataJSON: clientData("authentication-challenge", "webauthn.get") },
    };
    const result = await f.service.finishAuthentication({ userId: "subject:test-01", response });
    assert.equal(result.verified, true);
    assert.equal(f.service.state.credentials["passkey-credential-01"].counter, 1);
    await assert.rejects(f.service.finishAuthentication({ userId: "subject:test-01", response }), /challenge_missing_or_expired/);
    assert.equal(verifyLedger(path.join(f.dir, "identity-events.jsonl")).count, 2);
  } finally { cleanup(f); }
});

test("signed identity events are hash-chained and verifiable by the keyring public manifest", async () => {
  const f = fixture();
  try {
    await f.service.beginRegistration({ userId: "subject:test-01", userName: "test-user" });
    await f.service.finishRegistration({
      userId: "subject:test-01",
      response: {
        id: "passkey-credential-01",
        response: { clientDataJSON: clientData("registration-challenge", "webauthn.create"), transports: [] },
      },
    });
    const file = path.join(f.dir, "identity-events.jsonl");
    const ledger = verifyLedger(file);
    assert.equal(ledger.ok, true);
    const entry = JSON.parse(fs.readFileSync(file, "utf8").trim());
    const signed = JSON.parse(entry.event.summary);
    assert.equal(signed.event.schema, "heavenzfire.event.v1");
    assert.equal(verifyLedgerEventAttestation(f.keyring.publicManifest(), signed.attestation).ok, true);
    assert.equal(entry.event.summary.includes("subject:test-01"), false);
  } finally { cleanup(f); }
});

test("encrypted vault reopens with correct passphrase and rejects wrong passphrase", async () => {
  const f = fixture();
  const vault = path.join(f.dir, "identity.vault.json");
  try {
    await f.service.beginRegistration({ userId: "subject:test-01", userName: "test-user" });
    f.service.close();
    const reopened = new SovereignWebAuthnService({
      vaultPath: vault,
      vaultPassphrase: "vault-only test passphrase 2026",
      ledgerPath: path.join(f.dir, "identity-events.jsonl"),
      keyring: f.keyring,
      rpID: "identity.example.test",
      expectedOrigin: "https://identity.example.test",
      rpName: "HeavenzFire Test",
      webauthn: f.service.webauthn,
      clock: () => f.now,
    });
    assert.equal(Object.keys(reopened.state.challenges).length, 1);
    reopened.close();
    assert.throws(() => new SovereignWebAuthnService({
      vaultPath: vault, vaultPassphrase: "wrong passphrase is long enough",
      ledgerPath: path.join(f.dir, "identity-events.jsonl"), keyring: f.keyring,
      rpID: "identity.example.test", expectedOrigin: "https://identity.example.test",
      rpName: "HeavenzFire Test", webauthn: f.service.webauthn,
    }), /authenticate|Unsupported state|unable to authenticate/i);
  } finally {
    if (!f.service.closed) f.service.close();
    f.keyring.close();
    fs.rmSync(f.dir, { recursive: true, force: true });
  }
});

test("rejects insecure origins and RP IDs outside the origin", () => {
  const f = fixture();
  try {
    assert.throws(() => new SovereignWebAuthnService({
      vaultPath: path.join(f.dir, "bad.vault"), vaultPassphrase: "long enough passphrase",
      ledgerPath: path.join(f.dir, "bad.jsonl"), keyring: f.keyring,
      rpID: "evil.test", expectedOrigin: "https://identity.example.test",
      rpName: "Test", webauthn: f.service.webauthn,
    }), /rp_id_outside_expected_origin/);
    assert.throws(() => new SovereignWebAuthnService({
      vaultPath: path.join(f.dir, "bad2.vault"), vaultPassphrase: "long enough passphrase",
      ledgerPath: path.join(f.dir, "bad2.jsonl"), keyring: f.keyring,
      rpID: "identity.example.test", expectedOrigin: "http://identity.example.test",
      rpName: "Test", webauthn: f.service.webauthn,
    }), /https/);
  } finally { cleanup(f); }
});

test("pinned SimpleWebAuthn package generates real registration options and rejects malformed attestation", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hf-w57-real-webauthn-"));
  const now = Date.now() + 5000;
  const keyring = IdentityKeyring.create(
    path.join(dir, "signing.keyring.json"),
    "test-only passphrase with sufficient length",
    { identityId: "w5-7-real-library-test" },
  );
  const service = new SovereignWebAuthnService({
    vaultPath: path.join(dir, "identity.vault.json"),
    vaultPassphrase: "vault-only test passphrase 2026",
    ledgerPath: path.join(dir, "identity-events.jsonl"),
    keyring,
    rpID: "identity.example.test",
    expectedOrigin: "https://identity.example.test",
    rpName: "HeavenzFire Test",
    clock: () => now,
  });
  try {
    const options = await service.beginRegistration({
      userId: "subject:real-library", userName: "real-library-test",
    });
    assert.match(options.challenge, /^[A-Za-z0-9_-]{32,}$/);
    assert.equal(options.rp.id, "identity.example.test");
    assert.equal(options.user.name, "real-library-test");
    assert.equal(options.authenticatorSelection.userVerification, "required");
    const response = {
      id: "real-library-credential-0001",
      response: {
        clientDataJSON: clientData(options.challenge, "webauthn.create"),
        attestationObject: "AA",
      },
      type: "public-key",
    };
    await assert.rejects(
      service.finishRegistration({ userId: "subject:real-library", response }),
    );
    await assert.rejects(
      service.finishRegistration({ userId: "subject:real-library", response }),
      /challenge_missing_or_expired/,
    );
  } finally {
    service.close();
    keyring.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
