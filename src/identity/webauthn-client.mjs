import {
  startRegistration,
  startAuthentication,
} from "@simplewebauthn/browser";

const SECURE_LOCALHOST = new Set(["localhost", "127.0.0.1", "[::1]"]);

function secureSameOrigin(baseUrl, origin) {
  if (typeof origin !== "string" || !origin) throw new TypeError("browser_origin_unavailable");
  const base = new URL(baseUrl || origin, origin);
  const current = new URL(origin);
  if (base.origin !== current.origin) throw new TypeError("identity_api_must_be_same_origin");
  if (base.protocol !== "https:" && !SECURE_LOCALHOST.has(base.hostname)) {
    throw new TypeError("identity_api_requires_secure_context");
  }
  return base;
}

/**
 * Browser ceremony client. The host must supply a CSRF token from its own
 * authenticated session. All API calls remain same-origin and cookie-scoped.
 */
export function createWebAuthnClient({
  baseUrl,
  csrfToken,
  fetchImpl = globalThis.fetch,
  browser = { startRegistration, startAuthentication },
  origin = globalThis.location?.origin,
}) {
  const base = secureSameOrigin(baseUrl, origin);
  if (typeof csrfToken !== "string" || csrfToken.length < 16) {
    throw new TypeError("csrf_token_required");
  }
  if (typeof fetchImpl !== "function") throw new TypeError("fetch_implementation_required");

  async function post(route, body = {}) {
    const url = new URL(route, base);
    if (url.origin !== base.origin) throw new Error("cross_origin_request_blocked");
    const response = await fetchImpl(url, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      headers: {
        "content-type": "application/json",
        "x-csrf-token": csrfToken,
      },
      body: JSON.stringify(body),
    });
    let payload;
    try { payload = await response.json(); }
    catch { throw new Error("identity_service_invalid_response"); }
    if (!response.ok) {
      const error = new Error(payload?.error || "identity_request_rejected");
      error.status = response.status;
      throw error;
    }
    return payload;
  }

  return Object.freeze({
    async registerPasskey() {
      const optionsJSON = await post("/identity/passkeys/registration/options");
      const response = await browser.startRegistration({ optionsJSON });
      return post("/identity/passkeys/registration/verify", { response });
    },
    async authenticatePasskey({ loginRef, useBrowserAutofill = false } = {}) {
      if (typeof loginRef !== "string" || !loginRef.trim()) {
        throw new TypeError("login_reference_required");
      }
      const optionsJSON = await post("/identity/passkeys/authentication/options", { loginRef });
      const response = await browser.startAuthentication({
        optionsJSON, useBrowserAutofill,
      });
      return post("/identity/passkeys/authentication/verify", { loginRef, response });
    },
    async revokePasskey(credentialId) {
      if (typeof credentialId !== "string" || !/^[A-Za-z0-9_-]{16,1024}$/.test(credentialId)) {
        throw new TypeError("credential_id_invalid");
      }
      return post("/identity/passkeys/" + encodeURIComponent(credentialId) + "/revoke");
    },
  });
}
