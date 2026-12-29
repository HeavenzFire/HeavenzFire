'use strict';
const net = require('node:net');
const dns = require('node:dns').promises;
const https = require('node:https');
const EXPECTED_ROLE_COUNT = 16;
const verifiedDnsResolutions = new WeakSet();
function validateRoleParity(manifestRoles, canonicalRoles) {
  try {
  if (!Array.isArray(manifestRoles) || !Array.isArray(canonicalRoles) || manifestRoles.length !== 16 || canonicalRoles.length !== 16) return { ok:false, code:'ROLE_COUNT_MISMATCH', expected:16 };
  const toMap = roles => new Map(roles.map(role => [role && role.id, role]));
  const manifest = toMap(manifestRoles), canonical = toMap(canonicalRoles);
  if (manifest.size !== 16 || canonical.size !== 16 || [...manifest.keys()].some(id => typeof id !== 'string' || !id)) return { ok:false, code:'ROLE_ID_DUPLICATE_OR_INVALID' };
  for (const [id, role] of canonical) {
    const candidate = manifest.get(id);
    if (!candidate) return { ok:false, code:'ROLE_MISSING', role:id };
    if (!Array.isArray(candidate.dependsOn) || !Array.isArray(role.dependsOn) || JSON.stringify([...candidate.dependsOn].sort()) !== JSON.stringify([...role.dependsOn].sort())) return { ok:false, code:'ROLE_DEPENDENCY_DRIFT', role:id };
  }
  for (const id of manifest.keys()) if (!canonical.has(id)) return { ok:false, code:'ROLE_UNEXPECTED', role:id };
  const visiting = new Set(), visited = new Set();
  function visit(id) {
    if (visiting.has(id)) return false;
    if (visited.has(id)) return true;
    visiting.add(id);
    for (const dep of manifest.get(id).dependsOn) if (!manifest.has(dep) || !visit(dep)) return false;
    visiting.delete(id); visited.add(id); return true;
  }
  for (const id of manifest.keys()) if (!visit(id)) return { ok:false, code:'ROLE_DAG_INVALID', role:id };
  return { ok:true, code:'ROLE_PARITY_VERIFIED', roles:manifest.size };
  } catch {
    return { ok:false, code:'ROLE_INPUT_INVALID' };
  }
}
function isPublicIpv4(host) {
  const octets = host.split('.').map(Number);
  if (octets.length !== 4 || octets.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a,b,c] = octets;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && (b === 0 || b === 168 || (b === 31 && c === 196) || (b === 52 && c === 193) || (b === 175 && c === 48))) return false;
  if (a === 198 && (b === 18 || b === 19 || b === 51)) return false;
  if (a === 203 && b === 0 && c === 113) return false;
  if (a === 192 && b === 0 && c === 2) return false;
  if (a === 192 && b === 88 && c === 99) return false;
  if (a === 192 && b === 0 && c === 0) return false;
  return true;
}
function isPublicOnlineHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal') || host === 'metadata.google.internal' || host === 'metadata') return false;
  const ipVersion = net.isIP(host);
  if (ipVersion === 4) return isPublicIpv4(host);
  // Conservative: IPv6 literals are rejected until a vetted global-unicast parser is available.
  if (ipVersion === 6) return false;
  // Reject single-label names (which may be expanded by resolver search domains)
  // and special-use namespaces that are not globally delegated public DNS names.
  const labels = host.split('.');
  if (labels.length < 2 || labels.some(label => !label || label.length > 63 || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label))) return false;
  if (host.length > 253) return false;
  const reservedSuffixes = ['.test', '.example', '.invalid', '.onion', '.alt', '.arpa', '.home.arpa'];
  if (reservedSuffixes.some(suffix => host === suffix.slice(1) || host.endsWith(suffix))) return false;
  return true;
}
function safeEndpoint(provider) {
  try {
    const url = new URL(provider.endpoint);
    if (url.username || url.password || url.search || url.hash) return false;
    if (provider.mode === 'offline') return url.protocol === 'http:' && ['127.0.0.1','localhost','::1','[::1]'].includes(url.hostname.toLowerCase());
    return provider.mode === 'online' && url.protocol === 'https:' && isPublicOnlineHost(url.hostname);
  } catch { return false; }
}
function negotiateRoute({ task, providers, policy = {} }) {
  try {
  if (!task || typeof task !== 'object' || !Array.isArray(providers)) return { ok:false, code:'INVALID_NEGOTIATION_INPUT', candidates:[] };
  const onlineAllowed = policy.allowOnline === true && policy.humanApproved === true && task.sensitivity === 'public' && task.externalDataAllowed === true;
  const candidates = providers.filter(p => p && ['offline','online'].includes(p.mode) && (p.mode !== 'online' || onlineAllowed) && p.healthy === true && p.circuitOpen !== true && safeEndpoint(p) && Number.isFinite(p.latencyMs) && p.latencyMs >= 0 && Number.isFinite(p.active) && p.active >= 0 && Number.isFinite(p.capacity) && p.capacity > 0 && p.active < p.capacity);
  candidates.sort((a,b) => (a.mode === 'offline' ? 0 : 1) - (b.mode === 'offline' ? 0 : 1) || a.active/a.capacity - b.active/b.capacity || a.latencyMs-b.latencyMs || String(a.id).localeCompare(String(b.id)));
  if (!candidates.length) return { ok:false, code:'NO_ELIGIBLE_ROUTE', candidates:[] };
  return { ok:true, code:'ROUTE_NEGOTIATED', selected:candidates[0].id, mode:candidates[0].mode, orderedCandidates:candidates.map(p=>p.id), policy:'offline-first; online requires explicit approval and public-data clearance' };
  } catch {
    return { ok:false, code:'INVALID_NEGOTIATION_INPUT', candidates:[] };
  }
}
async function resolvePublicOnlineEndpoint(provider, { lookup = dns.lookup } = {}) {
  if (!provider || provider.mode !== 'online' || !safeEndpoint(provider) || typeof lookup !== 'function') {
    return { ok:false, code:'UNSAFE_ONLINE_ENDPOINT', addresses:[] };
  }
  let url;
  try { url = new URL(provider.endpoint); } catch { return { ok:false, code:'UNSAFE_ONLINE_ENDPOINT', addresses:[] }; }
  let records;
  try { records = await lookup(url.hostname, { all:true, verbatim:true }); }
  catch (error) {
    // Hostile returned proxies may throw during Promise thenable assimilation.
    return { ok:false, code:error instanceof TypeError ? 'DNS_ADDRESS_REJECTED' : 'DNS_RESOLUTION_FAILED', addresses:[] };
  }
  let recordSnapshot;
  try {
    if (records === null || records === undefined) return { ok:false, code:'DNS_EMPTY_ANSWER', addresses:[] };
    if (!Array.isArray(records)) return { ok:false, code:'DNS_ADDRESS_REJECTED', addresses:[] };
    const descriptors = Object.getOwnPropertyDescriptors(records);
    const lengthDescriptor = descriptors.length;
    const length = lengthDescriptor && lengthDescriptor.value;
    if (!Number.isSafeInteger(length) || length < 0 || length > 4096) {
      return { ok:false, code:'DNS_ADDRESS_REJECTED', addresses:[] };
    }
    recordSnapshot = [];
    for (let index = 0; index < length; index++) {
      const descriptor = descriptors[String(index)];
      if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, 'value')) {
        return { ok:false, code:'DNS_ADDRESS_REJECTED', addresses:[] };
      }
      recordSnapshot.push(descriptor.value);
    }
    if (Reflect.ownKeys(descriptors).some(key => key !== 'length' &&
        (typeof key !== 'string' || !/^(0|[1-9][0-9]*)$/.test(key) || Number(key) >= length))) {
      return { ok:false, code:'DNS_ADDRESS_REJECTED', addresses:[] };
    }
  } catch {
    return { ok:false, code:'DNS_ADDRESS_REJECTED', addresses:[] };
  }
  if (recordSnapshot.length === 0) return { ok:false, code:'DNS_EMPTY_ANSWER', addresses:[] };
  const addresses = [];
  for (const record of recordSnapshot) {
    // DNS adapters are injectable in tests and deployments. Read only own
    // data properties so accessor-backed records cannot change an address
    // between validation and pinning.
    if (!record || typeof record !== 'object') {
      return { ok:false, code:'DNS_ADDRESS_REJECTED', addresses:[] };
    }
    let addressDescriptor, familyDescriptor;
    try {
      addressDescriptor = Object.getOwnPropertyDescriptor(record, 'address');
      familyDescriptor = Object.getOwnPropertyDescriptor(record, 'family');
    } catch {
      return { ok:false, code:'DNS_ADDRESS_REJECTED', addresses:[] };
    }
    if (!addressDescriptor || !Object.prototype.hasOwnProperty.call(addressDescriptor, 'value') ||
        !familyDescriptor || !Object.prototype.hasOwnProperty.call(familyDescriptor, 'value')) {
      return { ok:false, code:'DNS_ADDRESS_REJECTED', addresses:[] };
    }
    const address = addressDescriptor.value;
    const recordFamily = familyDescriptor.value;
    const family = typeof address === 'string' ? net.isIP(address) : 0;
    if (family !== 4 || recordFamily !== 4 || !isPublicIpv4(address)) {
      return { ok:false, code:'DNS_ADDRESS_REJECTED', addresses:[] };
    }
    if (!addresses.some(item => item.address === address)) addresses.push({ address, family:4 });
  }
  let cursor = 0;
  const pinnedLookup = (hostname, options, callback) => {
    if (typeof options === 'function') { callback = options; options = {}; }
    if (String(hostname || '').toLowerCase().replace(/\.$/, '') !== url.hostname.toLowerCase().replace(/\.$/, '')) {
      const error = Object.assign(new Error('pinned_hostname_mismatch'), { code:'ENOTFOUND' });
      return queueMicrotask(() => callback(error));
    }
    const selected = addresses[cursor++ % addresses.length];
    queueMicrotask(() => callback(null, options && options.all ? Object.freeze(addresses.slice()) : selected.address, options && options.all ? undefined : selected.family));
  };
  const resolution = { ok:true, code:'DNS_PUBLIC_ADDRESSES_PINNED', hostname:url.hostname, addresses, lookup:pinnedLookup };
  for (const address of addresses) Object.freeze(address);
  Object.freeze(addresses);
  verifiedDnsResolutions.add(resolution);
  return Object.freeze(resolution);
}


function createPinnedHttpsRequestOptions(provider, resolution, { method='GET', headers={}, timeoutMs=10000 }={}) {
  if (!provider || provider.mode !== 'online' || !safeEndpoint(provider) || !resolution || !verifiedDnsResolutions.has(resolution) || resolution.ok !== true || typeof resolution.lookup !== 'function') {
    return { ok:false, code:'PINNED_HTTPS_INPUT_REJECTED' };
  }
  let url;
  try { url = new URL(provider.endpoint); } catch { return { ok:false, code:'PINNED_HTTPS_INPUT_REJECTED' }; }
  const normalizeHost = value => String(value || '').toLowerCase().replace(/\.$/, '');
  if (normalizeHost(resolution.hostname) !== normalizeHost(url.hostname) || !Array.isArray(resolution.addresses) || resolution.addresses.length === 0 ||
      resolution.addresses.some(item => !item || item.family !== 4 || net.isIP(item.address) !== 4 || !isPublicIpv4(item.address))) {
    return { ok:false, code:'PINNED_HTTPS_RESOLUTION_MISMATCH' };
  }
  if (typeof method !== 'string' || !/^[A-Z]+$/.test(method) || !headers || typeof headers !== 'object' || Array.isArray(headers) ||
      !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120000) {
    return { ok:false, code:'PINNED_HTTPS_OPTIONS_INVALID' };
  }
  // Snapshot own data properties exactly once: getters can otherwise change a
  // value between validation and copying, invalidating the policy decision.
  let headerPrototype, descriptors;
  try {
    headerPrototype = Object.getPrototypeOf(headers);
    if (headerPrototype !== Object.prototype && headerPrototype !== null) {
      return { ok:false, code:'PINNED_HTTPS_OPTIONS_INVALID' };
    }
    descriptors = Object.getOwnPropertyDescriptors(headers);
  } catch {
    // Proxies can throw from prototype, ownKeys, or descriptor traps.
    // Treat hostile header containers as invalid input, not transport errors.
    return { ok:false, code:'PINNED_HTTPS_OPTIONS_INVALID' };
  }
  const headerKeys = Reflect.ownKeys(descriptors);
  const safeHeaders = Object.create(null);
  const normalizedHeaderNames = new Set();
  for (const name of headerKeys) {
    const descriptor = descriptors[name];
    if (typeof name !== 'string' || !descriptor || !descriptor.enumerable ||
        !Object.prototype.hasOwnProperty.call(descriptor, 'value') ||
        !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name) ||
        ['host', ':authority'].includes(name.toLowerCase()) ||
        normalizedHeaderNames.has(name.toLowerCase()) ||
        !['string','number'].includes(typeof descriptor.value) ||
        (typeof descriptor.value === 'number' && !Number.isFinite(descriptor.value))) {
      return { ok:false, code:'PINNED_HTTPS_OPTIONS_INVALID' };
    }
    const value = String(descriptor.value);
    if (/[\u0000-\u0008\u000a-\u001f\u007f]/.test(value)) {
      return { ok:false, code:'PINNED_HTTPS_OPTIONS_INVALID' };
    }
    normalizedHeaderNames.add(name.toLowerCase());
    safeHeaders[name] = value;
  }
  Object.freeze(safeHeaders);
  const options = Object.freeze({
    protocol:'https:', hostname:url.hostname, port:url.port ? Number(url.port) : 443,
    servername:url.hostname, path:url.pathname || '/', method, headers:safeHeaders,
    lookup:resolution.lookup, rejectUnauthorized:true, agent:false, timeout:timeoutMs
  });
  return Object.freeze({ ok:true, code:'PINNED_HTTPS_OPTIONS_READY', options });
}


function snapshotResponseHeaders(headers) {
  if (!headers || typeof headers !== 'object' || Array.isArray(headers)) return null;
  let prototype, descriptors;
  try {
    prototype = Object.getPrototypeOf(headers);
    if (prototype !== Object.prototype && prototype !== null) return null;
    descriptors = Object.getOwnPropertyDescriptors(headers);
  } catch {
    return null;
  }
  const snapshot = Object.create(null);
  const names = new Set();
  for (const key of Reflect.ownKeys(descriptors)) {
    const descriptor = descriptors[key];
    if (typeof key !== 'string' || !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(key) ||
        !descriptor || !descriptor.enumerable ||
        !Object.prototype.hasOwnProperty.call(descriptor, 'value')) return null;
    const name = key.toLowerCase();
    if (names.has(name)) return null;
    names.add(name);
    const value = descriptor.value;
    if (typeof value === 'string') {
      snapshot[name] = value;
      continue;
    }
    if (!Array.isArray(value)) return null;
    let arrayDescriptors;
    try { arrayDescriptors = Object.getOwnPropertyDescriptors(value); }
    catch { return null; }
    const lengthDescriptor = arrayDescriptors.length;
    const length = lengthDescriptor && lengthDescriptor.value;
    if (!Number.isSafeInteger(length) || length < 0 || length > 1024) return null;
    const values = [];
    for (let index = 0; index < length; index++) {
      const item = arrayDescriptors[String(index)];
      if (!item || !Object.prototype.hasOwnProperty.call(item, 'value') ||
          typeof item.value !== 'string') return null;
      values.push(item.value);
    }
    if (Reflect.ownKeys(arrayDescriptors).some(item =>
        item !== 'length' && (typeof item !== 'string' ||
          !/^(0|[1-9][0-9]*)$/.test(item) || Number(item) >= length))) return null;
    snapshot[name] = Object.freeze(values);
  }
  return Object.freeze(snapshot);
}

async function dispatchPinnedHttpsRequest(provider, resolution, { method='GET', headers={}, timeoutMs=10000, body, httpsClient=https, maxRequestBytes=1048576, maxResponseBytes=1048576, signal }={}) {
  const prepared = createPinnedHttpsRequestOptions(provider, resolution, { method, headers, timeoutMs });
  if (!prepared.ok) return { ok:false, code:prepared.code };
  let abortSignal = null;
  if (signal !== undefined) {
    try {
      if (!signal || typeof signal.aborted !== 'boolean') {
        return { ok:false, code:'PINNED_HTTPS_ABORT_SIGNAL_INVALID' };
      }
      const addEventListener = signal.addEventListener;
      const removeEventListener = signal.removeEventListener;
      if (typeof addEventListener !== 'function' || typeof removeEventListener !== 'function') {
        return { ok:false, code:'PINNED_HTTPS_ABORT_SIGNAL_INVALID' };
      }
      if (signal.aborted) return { ok:false, code:'PINNED_HTTPS_ABORTED' };
      abortSignal = { target:signal, addEventListener, removeEventListener };
    } catch {
      return { ok:false, code:'PINNED_HTTPS_ABORT_SIGNAL_INVALID' };
    }
  }
  if (!httpsClient || typeof httpsClient.request !== 'function' ||
      (body !== undefined && typeof body !== 'string' && !Buffer.isBuffer(body)) ||
      !Number.isInteger(maxRequestBytes) || maxRequestBytes < 1 || maxRequestBytes > 16777216 ||
      !Number.isInteger(maxResponseBytes) || maxResponseBytes < 1 || maxResponseBytes > 16777216) {
    return { ok:false, code:'PINNED_HTTPS_TRANSPORT_INPUT_INVALID' };
  }
  if (body !== undefined && (typeof body === 'string' ? Buffer.byteLength(body, 'utf8') : body.length) > maxRequestBytes) {
    return { ok:false, code:'PINNED_HTTPS_REQUEST_TOO_LARGE' };
  }
  const requestBytes = body === undefined ? 0 : (typeof body === 'string' ? Buffer.byteLength(body, 'utf8') : body.length);
  const contentLengthEntry = Object.entries(prepared.options.headers).find(([name]) => name.toLowerCase() === 'content-length');
  const transferEncodingEntry = Object.entries(prepared.options.headers).find(([name]) => name.toLowerCase() === 'transfer-encoding');
  if (transferEncodingEntry || (contentLengthEntry && (!/^(0|[1-9][0-9]*)$/.test(contentLengthEntry[1]) || Number(contentLengthEntry[1]) !== requestBytes))) {
    return { ok:false, code:'PINNED_HTTPS_REQUEST_FRAMING_INVALID' };
  }
  return new Promise(resolve => {
    let settled = false;
    let request;
    let activeResponse;
    let abortHandler;
    let abortRequested = false;
    const destroyTransportQuietly = target => {
      try {
        if (!target) return;
        const destroy = target.destroy;
        if (typeof destroy === 'function') destroy.call(target);
      } catch {}
    };
    const finish = value => {
      if (settled) return;
      settled = true;
      if (abortSignal && abortHandler) {
        try { abortSignal.removeEventListener.call(abortSignal.target, 'abort', abortHandler); } catch {}
      }
      resolve(value);
    };
    if (abortSignal) {
      abortHandler = () => {
        abortRequested = true;
        finish({ ok:false, code:'PINNED_HTTPS_ABORTED' });
        // Teardown is best-effort per transport: hostile destroy accessors or
        // methods must not escape the abort callback or skip the other target.
        destroyTransportQuietly(activeResponse);
        destroyTransportQuietly(request);
      };
      try { abortSignal.addEventListener.call(abortSignal.target, 'abort', abortHandler, { once:true }); }
      catch {
        finish({ ok:false, code:'PINNED_HTTPS_ABORT_SIGNAL_INVALID' });
        return;
      }
      try { if (abortSignal.target.aborted) { abortHandler(); return; } }
      catch {
        finish({ ok:false, code:'PINNED_HTTPS_ABORT_SIGNAL_INVALID' });
        return;
      }
    }
    try {
      request = httpsClient.request(prepared.options, response => {
        // A transport may deliver a response after cancellation has already settled
        // the request. Do not inspect or subscribe to that late response.
        if (settled) { destroyTransportQuietly(response); return; }
        activeResponse = response;
        let responseHeaders, contentLength, transferEncoding, statusCode, rawHeaders;
        const destroyQuietly = target => {
          try {
            if (target && typeof target.destroy === 'function') target.destroy();
          } catch {}
        };
        try {
          responseHeaders = snapshotResponseHeaders(response.headers || {});
          if (!responseHeaders) throw new TypeError('invalid_response_headers');
          contentLength = responseHeaders['content-length'];
          transferEncoding = responseHeaders['transfer-encoding'];
          statusCode = response.statusCode || null;
          rawHeaders = response.rawHeaders;
        } catch {
          // Injected adapters and hostile response objects must not escape the
          // asynchronous callback through metadata accessors or Proxy traps.
          finish({ ok:false, code:'PINNED_HTTPS_RESPONSE_INVALID' });
          destroyQuietly(response);
          destroyQuietly(request);
          return;
        }
        const rejectResponseFraming = code => {
          finish({ ok:false, code, statusCode });
          destroyQuietly(response);
          destroyQuietly(request);
        };
        // Node's normalized headers can hide duplicate framing fields. Inspect
        // the original header pairs as well and fail closed before reading bytes.
        try {
        if (rawHeaders !== undefined) {
          const raw = rawHeaders;
          let rawSnapshot;
          try {
            if (!Array.isArray(raw)) throw new TypeError('invalid_raw_headers');
            let rawLength;
            try { rawLength = raw.length; }
            catch { finish({ ok:false, code:'PINNED_HTTPS_RESPONSE_INVALID' }); destroyTransportQuietly(response); destroyTransportQuietly(request); return; }
            const descriptors = Object.getOwnPropertyDescriptors(raw);
            const lengthDescriptor = descriptors.length;
            const length = lengthDescriptor && lengthDescriptor.value;
            if (!Number.isSafeInteger(rawLength) || rawLength !== length || !Number.isSafeInteger(length) || length < 0 || length > 16384 || length % 2 !== 0) {
              throw new TypeError('invalid_raw_header_length');
            }
            rawSnapshot = [];
            for (let index = 0; index < length; index++) {
              const descriptor = descriptors[String(index)];
              if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, 'value')) {
                throw new TypeError('invalid_raw_header_slot');
              }
              rawSnapshot.push(descriptor.value);
            }
            if (Reflect.ownKeys(descriptors).some(key => key !== 'length' &&
                (typeof key !== 'string' || !/^(0|[1-9][0-9]*)$/.test(key) || Number(key) >= length))) {
              throw new TypeError('invalid_raw_header_properties');
            }
          } catch {
            rejectResponseFraming('PINNED_HTTPS_RESPONSE_FRAMING_INVALID');
            return;
          }
          const framingCounts = new Map();
          for (let index = 0; index < rawSnapshot.length; index += 2) {
            if (typeof rawSnapshot[index] !== 'string') {
              rejectResponseFraming('PINNED_HTTPS_RESPONSE_FRAMING_INVALID');
              return;
            }
            const name = rawSnapshot[index].toLowerCase();
            if (name === 'content-length' || name === 'transfer-encoding') {
              framingCounts.set(name, (framingCounts.get(name) || 0) + 1);
            }
          }
          if ([...framingCounts.values()].some(count => count !== 1)) {
            rejectResponseFraming('PINNED_HTTPS_RESPONSE_FRAMING_INVALID');
            return;
          }
        }

        } catch {
          rejectResponseFraming('PINNED_HTTPS_RESPONSE_INVALID');
          return;
        }
        // Reject ambiguous framing before attaching body consumers or reading bytes.
        if (contentLength !== undefined && transferEncoding !== undefined) {
          rejectResponseFraming('PINNED_HTTPS_RESPONSE_FRAMING_INVALID');
          return;
        }
        // RFC 9110 §8.6 and §15.3.5: 204 forbids both framing fields.
        if (statusCode === 204 && (contentLength !== undefined || transferEncoding !== undefined)) {
          rejectResponseFraming('PINNED_HTTPS_RESPONSE_FRAMING_INVALID');
          return;
        }
        const bodyExpected = method !== 'HEAD' && statusCode !== 204 && statusCode !== 205 && statusCode !== 304;
        // RFC 9110 §15.3.6: a 205 may declare only a canonical zero length.
        if (statusCode === 205 && contentLength !== undefined &&
            (!/^(0|[1-9][0-9]*)$/.test(String(contentLength)) || Number(contentLength) !== 0)) {
          rejectResponseFraming('PINNED_HTTPS_RESPONSE_LENGTH_INVALID');
          return;
        }
        // Validate Content-Length at the header boundary. Reject comma-joined,
        // non-canonical, unsafe-integer, and over-limit body lengths before
        // attaching consumers or accepting any response bytes.
        if (contentLength !== undefined) {
          const declaredLength = String(contentLength);
          if (!/^(0|[1-9][0-9]*)$/.test(declaredLength) || !Number.isSafeInteger(Number(declaredLength))) {
            rejectResponseFraming('PINNED_HTTPS_RESPONSE_LENGTH_INVALID');
            return;
          }
          if (bodyExpected && Number(declaredLength) > maxResponseBytes) {
            rejectResponseFraming('PINNED_HTTPS_RESPONSE_TOO_LARGE');
            return;
          }
        }
        // Reject redirects at the header boundary; never consume an untrusted redirect body.
        if (statusCode >= 300 && statusCode < 400 && statusCode !== 304) {
          finish({ ok:false, code:'PINNED_HTTPS_REDIRECT_REJECTED', statusCode:statusCode });
          destroyTransportQuietly(response)
          if (request && typeof request.destroy === 'function') request.destroy();
          return;
        }
        const chunks = [];
        let received = 0;
        try {
        response.on('data', chunk => {
          if (settled) return;
          let data;
          try { data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk); }
          catch {
            rejectResponseFraming('PINNED_HTTPS_RESPONSE_INVALID');
            return;
          }
          if (!bodyExpected && data.length > 0) {
            finish({ ok:false, code:'PINNED_HTTPS_UNEXPECTED_RESPONSE_BODY', statusCode:statusCode || null });
            destroyTransportQuietly(response)
            if (request && typeof request.destroy === 'function') request.destroy();
            return;
          }
          received += data.length;
          if (received > maxResponseBytes) {
            finish({ ok:false, code:'PINNED_HTTPS_RESPONSE_TOO_LARGE', statusCode:statusCode || null });
            destroyTransportQuietly(response)
            if (request && typeof request.destroy === 'function') request.destroy();
            return;
          }
          chunks.push(data);
        });
        response.on('end', () => {
          if (settled) return;
          let responseComplete;
          try { responseComplete = response.complete; }
          catch { rejectResponseFraming('PINNED_HTTPS_RESPONSE_INVALID'); return; }
          if (responseComplete !== true) {
            finish({ ok:false, code:'PINNED_HTTPS_RESPONSE_INCOMPLETE', statusCode:statusCode || null });
            destroyTransportQuietly(response)
            if (request && typeof request.destroy === 'function') request.destroy();
            return;
          }
          // Bodyless-status framing was validated before response bytes were consumed.
          if (bodyExpected && contentLength !== undefined &&
              (!/^(0|[1-9][0-9]*)$/.test(String(contentLength)) || Number(contentLength) !== received)) {
            finish({ ok:false, code:'PINNED_HTTPS_RESPONSE_LENGTH_INVALID', statusCode:statusCode || null });
            destroyTransportQuietly(response)
            if (request && typeof request.destroy === 'function') request.destroy();
            return;
          }
          finish({
            ok:true, code:'PINNED_HTTPS_RESPONSE_RECEIVED',
            statusCode:statusCode || null,
            headers:responseHeaders || {},
            body:Buffer.concat(chunks).toString('utf8')
          });
        });
        response.on('aborted', () => {
          finish({ ok:false, code:'PINNED_HTTPS_RESPONSE_ABORTED', statusCode:statusCode || null });
          destroyTransportQuietly(response)
          if (request && typeof request.destroy === 'function') request.destroy();
        });
        response.on('close', () => {
          if (!settled) {
            finish({ ok:false, code:(() => { try { return response.complete === true ? 'PINNED_HTTPS_RESPONSE_CLOSED_BEFORE_END' : 'PINNED_HTTPS_RESPONSE_CLOSED_EARLY'; } catch { return 'PINNED_HTTPS_RESPONSE_INVALID'; } })(), statusCode });
            if (request && typeof request.destroy === 'function') request.destroy();
          }
        });
        response.on('error', () => {
          finish({ ok:false, code:'PINNED_HTTPS_RESPONSE_FAILED', statusCode:statusCode || null });
          destroyTransportQuietly(response);
          destroyTransportQuietly(request);
        });
        } catch {
          finish({ ok:false, code:'PINNED_HTTPS_RESPONSE_INVALID', statusCode:statusCode || null });
          destroyTransportQuietly(response);
          destroyTransportQuietly(request);
          return;
        }
      });
      // An abort may fire synchronously while an injected HTTPS adapter is
      // constructing the request. The abort handler cannot destroy a request
      // that has not yet been returned; destroy it now and never write/end it.
      if (settled || (abortSignal && (() => { try { return abortSignal.target.aborted; } catch { return true; } })())) {
        if (!settled) abortHandler();
        else if (abortRequested) destroyTransportQuietly(request);
        return;
      }
      request.on('error', () => finish({ ok:false, code:'PINNED_HTTPS_REQUEST_FAILED' }));
      request.on('close', () => {
        if (!settled && !activeResponse) {
          finish({ ok:false, code:'PINNED_HTTPS_REQUEST_CLOSED_EARLY' });
          destroyTransportQuietly(request)
        }
      });
      // This adapter accepts ordinary HTTPS responses only; never hand an
      // upgraded or CONNECT tunnel socket to a caller outside the framing guard.
      const rejectProtocolTransition = (code, response, socket, fallbackStatus) => {
        let transitionStatus = fallbackStatus;
        try { const candidateStatus = response && response.statusCode; if (candidateStatus) transitionStatus = candidateStatus; } catch {}
        finish({ ok:false, code, statusCode:transitionStatus });
        if (response && typeof response.destroy === 'function') response.destroy();
        if (socket && typeof socket.destroy === 'function') socket.destroy();
        destroyTransportQuietly(request)
      };
      request.on('upgrade', (response, socket) => {
        rejectProtocolTransition('PINNED_HTTPS_PROTOCOL_UPGRADE_REJECTED', response, socket, 101);
      });
      request.on('connect', (response, socket) => {
        rejectProtocolTransition('PINNED_HTTPS_CONNECT_REJECTED', response, socket, 200);
      });
      request.setTimeout(timeoutMs, () => {
        finish({ ok:false, code:'PINNED_HTTPS_TIMEOUT' });
        destroyTransportQuietly(request)
      });
      if (body !== undefined) request.write(body);
      request.end();
    } catch {
      finish({ ok:false, code:'PINNED_HTTPS_REQUEST_FAILED' });
    }
  });
}

function createCircuitBreaker({ failureThreshold=3, cooldownMs=30000, now=Date.now }={}) {
  if (!Number.isInteger(failureThreshold) || failureThreshold<1 || !Number.isFinite(cooldownMs) || cooldownMs<1 || typeof now!=='function') throw new TypeError('invalid_circuit_breaker_configuration');
  let failures=0, openedAt=0, probeInFlight=false, generation=0;
  const snapshot=()=>({ state:openedAt===0?'CLOSED':now()-openedAt>=cooldownMs?'HALF_OPEN':'OPEN', failures, openedAt:openedAt||null, probeInFlight });
  const currentGeneration = admitted => admitted === undefined ? generation : admitted;
  return Object.freeze({
    recordSuccess({probe=false,generation:admitted}={}) {
      if (currentGeneration(admitted)!==generation) return snapshot();
      if (probe) {
        if (!probeInFlight || openedAt===0) return snapshot();
        failures=0; openedAt=0; probeInFlight=false; generation++;
        return snapshot();
      }
      if (openedAt!==0) return snapshot();
      failures=0;
      return snapshot();
    },
    recordFailure({probe=false,generation:admitted}={}) {
      if (currentGeneration(admitted)!==generation) return snapshot();
      if (probe ? (!probeInFlight || openedAt===0) : openedAt!==0) return snapshot();
      failures++;
      if (failures>=failureThreshold) {
        openedAt=Math.max(1,now());
        probeInFlight=false;
        generation++;
      } else if (probe) {
        probeInFlight=false;
        generation++;
      }
      return snapshot();
    },
    acquire() {
      if (openedAt===0) return {allowed:true,probe:false,generation};
      if (now()-openedAt<cooldownMs || probeInFlight) return {allowed:false,probe:false,generation};
      probeInFlight=true;
      return {allowed:true,probe:true,generation};
    },
    snapshot
  });
}
async function executeWithFailover({ routes, invoke, isRetryable=e=>!!(e&&e.retryable), maxAttempts=2, sideEffecting=false, idempotencyKey }) {
  if (!Array.isArray(routes) || typeof invoke!=='function' || !Number.isInteger(maxAttempts) || maxAttempts<1 || maxAttempts>8 || typeof sideEffecting!=='boolean') throw new TypeError('invalid_failover_configuration');
  if (sideEffecting && maxAttempts>1 && (typeof idempotencyKey!=='string' || !idempotencyKey.trim())) return {ok:false,code:'IDEMPOTENCY_KEY_REQUIRED',attempts:[]};
  if (sideEffecting && idempotencyKey !== undefined && (typeof idempotencyKey !== 'string' || !/^(?!.*\\)[\x21-\x7E]{1,256}$/.test(idempotencyKey))) return {ok:false,code:'IDEMPOTENCY_KEY_INVALID',attempts:[]};
  const attempts=[];
  const selectedRoutes=routes.slice(0,maxAttempts);
  for(let index=0;index<selectedRoutes.length;index++) {
    const route=selectedRoutes[index];
    try { const result=await invoke(route,{attempt:index+1,idempotencyKey:sideEffecting?idempotencyKey:undefined}); if(!result || result.ok!==true) throw Object.assign(new Error('route_returned_non_success'),{retryable:!!(result&&result.retryable)}); return {ok:true,route:route.id,result,attempts}; }
    catch(error) { attempts.push({route:route.id,error:String(error&&error.message||'route_failed').slice(0,160)}); if(!isRetryable(error))break; }
  }
  return {ok:false,code:'ALL_ROUTES_FAILED',attempts};
}
module.exports={EXPECTED_ROLE_COUNT,validateRoleParity,negotiateRoute,createCircuitBreaker,executeWithFailover,isPublicOnlineHost,resolvePublicOnlineEndpoint,createPinnedHttpsRequestOptions,dispatchPinnedHttpsRequest};
