import test from "node:test";
import assert from "node:assert/strict";
import { createWebAuthnRouter } from "./webauthn-routes.mjs";

function request(path, body = {}, method = "POST", headers = {}) {
  return new Request("https://identity.example.test" + path, {
    method,
    headers: { "content-type": "application/json", origin: "https://identity.example.test", ...headers },
    body: method === "GET" ? undefined : JSON.stringify(body),
  });
}
function harness(overrides = {}) {
  const calls = [];
  const service = {
    async beginRegistration(value) { calls.push(["beginRegistration", value]); return { challenge: "reg" }; },
    async finishRegistration(value) { calls.push(["finishRegistration", value]); return { verified: true }; },
    async beginAuthentication(value) { calls.push(["beginAuthentication", value]); return { challenge: "auth" }; },
    async finishAuthentication(value) { calls.push(["finishAuthentication", value]); return { verified: true }; },
    async revokeCredential(value) { calls.push(["revokeCredential", value]); return true; },
  };
  const handle = createWebAuthnRouter({
    service,
    getAuthenticatedPrincipal: async () => ({ subjectRef: "subject:session-01", userName: "member", displayName: "Member" }),
    resolveLoginPrincipal: async (_request, body) => ({ subjectRef: body.loginRef }),
    verifyCsrfToken: async () => true,
    expectedOrigin: "https://identity.example.test",
    ...overrides,
  });
  return { handle, calls };
}

test("registration routes derive subject from authenticated server session", async () => {
  const h = harness();
  const response = await h.handle(request("/identity/passkeys/registration/options", {
    userId: "attacker-controlled",
  }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { challenge: "reg" });
  assert.deepEqual(h.calls[0], ["beginRegistration", {
    userId: "subject:session-01", userName: "member", displayName: "Member",
  }]);
});

test("authentication routes use server-side login principal resolver", async () => {
  const h = harness();
  const response = await h.handle(request("/identity/passkeys/authentication/options", {
    loginRef: "subject:lookup-01",
  }));
  assert.equal(response.status, 200);
  assert.deepEqual(h.calls[0], ["beginAuthentication", { userId: "subject:lookup-01" }]);
});

test("registration verification and revocation require authenticated session", async () => {
  const h = harness();
  const verify = await h.handle(request("/identity/passkeys/registration/verify", {
    response: { id: "public-credential" },
  }));
  assert.equal(verify.status, 200);
  assert.deepEqual(h.calls[0], ["finishRegistration", {
    userId: "subject:session-01", response: { id: "public-credential" },
  }]);
  const revoke = await h.handle(request("/identity/passkeys/public-credential-01/revoke"));
  assert.equal(revoke.status, 200);
  assert.deepEqual(h.calls[1], ["revokeCredential", {
    userId: "subject:session-01", credentialId: "public-credential-01",
  }]);
});

test("missing session is rejected and never invokes privileged service methods", async () => {
  const h = harness({ getAuthenticatedPrincipal: async () => null });
  const response = await h.handle(request("/identity/passkeys/registration/options"));
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "authentication_required" });
  assert.equal(h.calls.length, 0);
});

test("rejects unsupported methods, content types, oversized bodies and unknown routes", async () => {
  const h = harness();
  assert.equal((await h.handle(request("/identity/passkeys/registration/options", {}, "GET"))).status, 405);
  assert.equal((await h.handle(h.request || new Request("https://identity.example.test/identity/passkeys/registration/options", {
    method: "POST", headers: { "content-type": "text/plain", origin: "https://identity.example.test" }, body: "{}",
  }))).status, 415);
  const tooLarge = await h.handle(new Request("https://identity.example.test/identity/passkeys/registration/options", {
    method: "POST", headers: { "content-type": "application/json", origin: "https://identity.example.test" },
    body: JSON.stringify({ pad: "x".repeat(70 * 1024) }),
  }));
  assert.equal(tooLarge.status, 413);
  assert.equal((await h.handle(request("/unknown"))).status, 404);
});

test("rejects missing or invalid Origin and failed CSRF validation", async () => {
  const h = harness({ verifyCsrfToken: async () => false });
  const response = await h.handle(request("/identity/passkeys/registration/options"));
  assert.equal(response.status, 403);
  assert.equal(h.calls.length, 0);
  const wrongOrigin = await h.handle(new Request(
    "https://identity.example.test/identity/passkeys/registration/options",
    { method: "POST", headers: {
      "content-type": "application/json", origin: "https://attacker.example.test",
    }, body: "{}" },
  ));
  assert.equal(wrongOrigin.status, 403);
});
