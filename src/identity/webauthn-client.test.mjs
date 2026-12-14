import test from "node:test";
import assert from "node:assert/strict";
import { createWebAuthnClient } from "./webauthn-client.mjs";

function harness() {
  const requests = [];
  const ceremonies = [];
  const fetchImpl = async (url, init) => {
    requests.push({ url: String(url), init });
    const route = new URL(url).pathname;
    if (route.endsWith("/options")) {
      return { ok: true, status: 200, async json() { return { challenge: "server-challenge" }; } };
    }
    return { ok: true, status: 200, async json() { return { verified: true }; } };
  };
  const browser = {
    async startRegistration(options) {
      ceremonies.push(["registration", options]);
      return { id: "browser-registration-response" };
    },
    async startAuthentication(options) {
      ceremonies.push(["authentication", options]);
      return { id: "browser-authentication-response" };
    },
  };
  return {
    requests, ceremonies,
    client: createWebAuthnClient({
      origin: "https://identity.example.test",
      baseUrl: "https://identity.example.test",
      csrfToken: "csrf-token-that-is-long-enough",
      fetchImpl, browser,
    }),
  };
}

test("browser registration executes options -> navigator ceremony adapter -> server verification", async () => {
  const h = harness();
  const result = await h.client.registerPasskey();
  assert.deepEqual(result, { verified: true });
  assert.deepEqual(h.ceremonies[0], ["registration", {
    optionsJSON: { challenge: "server-challenge" },
  }]);
  assert.equal(new URL(h.requests[0].url).pathname, "/identity/passkeys/registration/options");
  assert.equal(new URL(h.requests[1].url).pathname, "/identity/passkeys/registration/verify");
  assert.equal(JSON.parse(h.requests[1].init.body).response.id, "browser-registration-response");
});

test("browser authentication is scoped to resolved login reference and supports optional autofill", async () => {
  const h = harness();
  const result = await h.client.authenticatePasskey({
    loginRef: "member:lookup", useBrowserAutofill: true,
  });
  assert.deepEqual(result, { verified: true });
  assert.deepEqual(h.ceremonies[0], ["authentication", {
    optionsJSON: { challenge: "server-challenge" }, useBrowserAutofill: true,
  }]);
  assert.equal(JSON.parse(h.requests[0].init.body).loginRef, "member:lookup");
  assert.equal(JSON.parse(h.requests[1].init.body).loginRef, "member:lookup");
});

test("all browser API calls are same-origin, no-store and CSRF-protected", async () => {
  const h = harness();
  await h.client.registerPasskey();
  for (const request of h.requests) {
    assert.equal(request.init.credentials, "same-origin");
    assert.equal(request.init.cache, "no-store");
    assert.equal(request.init.redirect, "error");
    assert.equal(request.init.headers["x-csrf-token"], "csrf-token-that-is-long-enough");
  }
});

test("rejects missing CSRF, cross-origin and insecure API origins", () => {
  assert.throws(() => createWebAuthnClient({
    origin: "https://identity.example.test", csrfToken: "too-short",
  }), /csrf_token_required/);
  assert.throws(() => createWebAuthnClient({
    origin: "https://identity.example.test", baseUrl: "https://other.example.test",
    csrfToken: "csrf-token-that-is-long-enough",
  }), /same_origin/);
  assert.throws(() => createWebAuthnClient({
    origin: "http://identity.example.test", csrfToken: "csrf-token-that-is-long-enough",
  }), /secure_context/);
});

test("requires login reference and validates credential ID before revoke", async () => {
  const h = harness();
  await assert.rejects(h.client.authenticatePasskey({ loginRef: "" }), /login_reference_required/);
  await assert.rejects(h.client.revokePasskey("__proto__"), /credential_id_invalid/);
  const result = await h.client.revokePasskey("public-credential-0001");
  assert.deepEqual(result, { verified: true });
  assert.equal(new URL(h.requests[0].url).pathname,
    "/identity/passkeys/public-credential-0001/revoke");
});

test("surfaces server rejection without silently accepting it", async () => {
  const client = createWebAuthnClient({
    origin: "https://identity.example.test",
    csrfToken: "csrf-token-that-is-long-enough",
    fetchImpl: async () => ({
      ok: false, status: 401, async json() { return { error: "authentication_required" }; },
    }),
    browser: { startRegistration: async () => { throw new Error("should not run"); } },
  });
  await assert.rejects(client.registerPasskey(), (error) => error.status === 401);
});
