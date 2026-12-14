const MAX_BODY_BYTES = 64 * 1024;
const ROUTES = new Map([
  ["/identity/passkeys/registration/options", "registrationOptions"],
  ["/identity/passkeys/registration/verify", "registrationVerify"],
  ["/identity/passkeys/authentication/options", "authenticationOptions"],
  ["/identity/passkeys/authentication/verify", "authenticationVerify"],
]);

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
async function readBody(request) {
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    throw Object.assign(new Error("json_required"), { status: 415 });
  }
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > MAX_BODY_BYTES) throw Object.assign(new Error("body_too_large"), { status: 413 });
  const raw = await request.text();
  if (Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES) {
    throw Object.assign(new Error("body_too_large"), { status: 413 });
  }
  try { return JSON.parse(raw); }
  catch { throw Object.assign(new Error("json_invalid"), { status: 400 }); }
}
function subject(principal) {
  if (!principal || typeof principal.subjectRef !== "string") {
    throw Object.assign(new Error("authentication_required"), { status: 401 });
  }
  return principal.subjectRef;
}

/**
 * Framework-neutral HTTP boundary. The host application MUST supply session
 * authentication and login-subject resolution; this module never trusts a
 * subject identifier supplied by the browser for privileged registration or
 * revocation.
 */
export function createWebAuthnRouter({
  service,
  getAuthenticatedPrincipal,
  resolveLoginPrincipal,
  verifyCsrfToken,
  expectedOrigin,
}) {
  if (!service || typeof getAuthenticatedPrincipal !== "function" ||
      typeof resolveLoginPrincipal !== "function" || typeof verifyCsrfToken !== "function" ||
      typeof expectedOrigin !== "string" || new URL(expectedOrigin).origin !== expectedOrigin ||
      !expectedOrigin.startsWith("https://")) {
    throw new TypeError("service_session_csrf_and_origin_guards_required");
  }

  return async function handleWebAuthnRequest(request) {
    const url = new URL(request.url);
    const route = ROUTES.get(url.pathname);
    const revokeMatch = url.pathname.match(/^\/identity\/passkeys\/([A-Za-z0-9_-]{16,1024})\/revoke$/);
    if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    if (!route && !revokeMatch) return json({ error: "not_found" }, 404);

    try {
      if (request.headers.get("origin") !== expectedOrigin ||
          !(await verifyCsrfToken(request))) {
        throw Object.assign(new Error("csrf_or_origin_rejected"), { status: 403 });
      }
      const body = await readBody(request);
      if (route === "registrationOptions") {
        const principal = await getAuthenticatedPrincipal(request);
        const userId = subject(principal);
        return json(await service.beginRegistration({
          userId, userName: principal.userName, displayName: principal.displayName,
        }));
      }
      if (route === "registrationVerify") {
        const principal = await getAuthenticatedPrincipal(request);
        const userId = subject(principal);
        return json(await service.finishRegistration({ userId, response: body.response }));
      }
      if (route === "authenticationOptions") {
        const principal = await resolveLoginPrincipal(request, body);
        const userId = subject(principal);
        return json(await service.beginAuthentication({ userId }));
      }
      if (route === "authenticationVerify") {
        const principal = await resolveLoginPrincipal(request, body);
        const userId = subject(principal);
        return json(await service.finishAuthentication({ userId, response: body.response }));
      }
      if (revokeMatch) {
        const principal = await getAuthenticatedPrincipal(request);
        const userId = subject(principal);
        const revoked = await service.revokeCredential({
          userId, credentialId: revokeMatch[1],
        });
        return json({ revoked });
      }
      return json({ error: "not_found" }, 404);
    } catch (error) {
      const status = Number.isInteger(error?.status) ? error.status
        : error?.message === "authentication_required" ? 401
        : error instanceof TypeError ? 400
        : 400;
      // Keep cryptographic internals and user-existence details out of the response.
      return json({ error: status === 401 ? "authentication_required" : "request_rejected" }, status);
    }
  };
}
