'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const tls = require('node:tls');
const { X509Certificate } = require('node:crypto');
const { execFileSync, spawnSync } = require('node:child_process');
const {
  ALPN_PROTOCOL,
  validateMaxFrameBytes,
  encodeFrame,
  createMutualTlsServer,
  startMutualTlsServer,
  requestMutualTls
} = require('./uf-tcp-transport.cjs');

const OPENSSL_AVAILABLE = spawnSync('openssl', ['version'], { stdio: 'ignore' }).status === 0;

function runOpenSSL(args) {
  execFileSync('openssl', args, { stdio: 'ignore' });
}

function makeCertificate(directory, name, caCert, caKey, extendedKeyUsage, subjectAltName = '') {
  const key = path.join(directory, name + '.key');
  const csr = path.join(directory, name + '.csr');
  const cert = path.join(directory, name + '.crt');
  const ext = path.join(directory, name + '.ext');
  runOpenSSL(['req', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', csr, '-subj', '/CN=' + name]);
  fs.writeFileSync(ext, [
    'basicConstraints=CA:FALSE',
    'keyUsage=digitalSignature,keyEncipherment',
    'extendedKeyUsage=' + extendedKeyUsage,
    subjectAltName ? 'subjectAltName=' + subjectAltName : ''
  ].filter(Boolean).join('\n') + '\n');
  runOpenSSL(['x509', '-req', '-in', csr, '-CA', caCert, '-CAkey', caKey,
    '-CAcreateserial', '-out', cert, '-days', '1', '-sha256', '-extfile', ext]);
  return { key: fs.readFileSync(key), cert: fs.readFileSync(cert) };
}

function rawTlsConnect(address, options = {}) {
  return new Promise((resolve, reject) => {
    const socket = tls.connect({
      host: address.address,
      port: address.port,
      servername: 'localhost',
      ca: options.ca,
      cert: options.cert,
      key: options.key,
      rejectUnauthorized: true,
      minVersion: 'TLSv1.2',
      ALPNProtocols: options.alpn === false ? [] : [ALPN_PROTOCOL]
    });
    socket.once('secureConnect', () => resolve(socket));
    socket.once('error', reject);
  });
}

function expectRejectedSocket(socket, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error('rejection_timeout'));
    }, timeoutMs);
    const done = () => {
      clearTimeout(timer);
      resolve();
    };
    socket.once('error', done);
    socket.once('close', done);
  });
}

function waitForClose(socket, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error('socket_close_timeout'));
    }, timeoutMs);
    socket.once('close', () => {
      clearTimeout(timer);
      resolve();
    });
    socket.once('error', error => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

test('frame encoder rejects unserializable and oversized messages', () => {
  assert.throws(() => encodeFrame(undefined), /json_serializable/);
  assert.throws(() => encodeFrame({ data: 'x'.repeat(100) }, 32), /frame_size_out_of_bounds/);
});

test('frame size configuration is bounded', () => {
  assert.throws(() => validateMaxFrameBytes(0), /maxFrameBytes/);
  assert.throws(() => validateMaxFrameBytes(8 * 1024 * 1024 + 1), /maxFrameBytes/);
});

test('mutual-TLS TCP transport tests', { skip: OPENSSL_AVAILABLE ? false : 'openssl is unavailable on this host' }, async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'uf-tcp-mtls-'));
  const previousOpenSslConf = process.env.OPENSSL_CONF;
  const opensslConfig = path.join(directory, 'openssl.cnf');
  fs.writeFileSync(opensslConfig, '[ req ]\ndefault_bits = 2048\ndefault_md = sha256\ndistinguished_name = req_distinguished_name\nprompt = no\n[ req_distinguished_name ]\n');
  process.env.OPENSSL_CONF = opensslConfig;
  t.after(() => {
    if (previousOpenSslConf === undefined) delete process.env.OPENSSL_CONF;
    else process.env.OPENSSL_CONF = previousOpenSslConf;
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const caKey = path.join(directory, 'ca.key');
  const caCert = path.join(directory, 'ca.crt');
  const otherCaKey = path.join(directory, 'other-ca.key');
  const otherCaCert = path.join(directory, 'other-ca.crt');

  runOpenSSL(['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', caKey,
    '-out', caCert, '-subj', '/CN=UF-TCP-Test-CA', '-days', '1', '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign,cRLSign']);
  runOpenSSL(['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', otherCaKey,
    '-out', otherCaCert, '-subj', '/CN=UF-TCP-Other-Test-CA', '-days', '1', '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign,cRLSign']);

  const serverIdentity = makeCertificate(directory, 'localhost', caCert, caKey, 'serverAuth', 'DNS:localhost,IP:127.0.0.1');
  const clientIdentity = makeCertificate(directory, 'htas-test-client', caCert, caKey, 'clientAuth');
  const otherClientIdentity = makeCertificate(directory, 'untrusted-client', otherCaCert, otherCaKey, 'clientAuth');
  const otherServerIdentity = makeCertificate(directory, 'untrusted-server', otherCaCert, otherCaKey, 'serverAuth', 'DNS:localhost,IP:127.0.0.1');
  const unlistedClientIdentity = makeCertificate(directory, 'unlisted-client', caCert, caKey, 'clientAuth');
  const allowedFingerprint = new X509Certificate(clientIdentity.cert).fingerprint256;
  const unlistedFingerprint = new X509Certificate(unlistedClientIdentity.cert).fingerprint256;
  const ca = fs.readFileSync(caCert);
  const otherCa = fs.readFileSync(otherCaCert);

  async function start(handler, options = {}) {
    return startMutualTlsServer({
      key: serverIdentity.key,
      cert: serverIdentity.cert,
      ca,
      handler,
      authorizePeer: peer => peer.fingerprint256 === allowedFingerprint,
      ...options
    });
  }

  async function send(server, message, options = {}) {
    return requestMutualTls({
      host: '127.0.0.1',
      port: server.address.port,
      ca,
      cert: clientIdentity.cert,
      key: clientIdentity.key,
      message,
      timeoutMs: 3000,
      ...options
    });
  }

  await t.test('refuses server startup without explicit peer identity authorization', () => {
    assert.throws(() => createMutualTlsServer({
      key: serverIdentity.key,
      cert: serverIdentity.cert,
      ca,
      handler: async () => ({ ok: true })
    }), /authorizePeer_callback_required/);
  });

  await t.test('binds to loopback by default and verifies both TLS peers', async () => {
    let observedPeer;
    const running = await start(async (message, peer) => {
      observedPeer = peer;
      return { ok: true, echo: message };
    });
    try {
      assert.equal(running.address.address, '127.0.0.1');
      const response = await send(running, { taskId: 't-1', payloadHash: 'abc' });
      assert.deepEqual(response, { ok: true, echo: { taskId: 't-1', payloadHash: 'abc' } });
      assert.equal(observedPeer.authorized, true);
      assert.equal(observedPeer.alpnProtocol, ALPN_PROTOCOL);
      assert.match(observedPeer.fingerprint256, /^[0-9A-F:]+$/i);
    } finally {
      await running.close();
    }
  });

  await t.test('serves concurrent authenticated clients independently', async () => {
    const running = await start(async message => ({ ok: true, id: message.id }));
    try {
      const responses = await Promise.all(Array.from({ length: 8 }, (_, id) => send(running, { id })));
      assert.deepEqual(responses.map(x => x.id).sort((a, b) => a - b), [0,1,2,3,4,5,6,7]);
    } finally {
      await running.close();
    }
  });

  await t.test('rejects a client certificate signed by an untrusted CA', async () => {
    const running = await start(async () => ({ ok: true }));
    try {
      await assert.rejects(requestMutualTls({
        host: '127.0.0.1', port: running.address.port,
        ca, cert: otherClientIdentity.cert, key: otherClientIdentity.key,
        message: { action: 'must-reject' }, timeoutMs: 3000
      }));
    } finally {
      await running.close();
    }
  });

  await t.test('rejects and audits a CA-trusted but unallowlisted client certificate', async () => {
    const audit = [];
    const running = await start(async () => ({ ok: true }), {
      onPeerRejected: event => audit.push(event)
    });
    try {
      await assert.rejects(requestMutualTls({
        host: '127.0.0.1', port: running.address.port,
        ca, cert: unlistedClientIdentity.cert, key: unlistedClientIdentity.key,
        message: { action: 'must-reject' }, timeoutMs: 3000
      }));
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(audit[0].code, 'PEER_NOT_ALLOWLISTED');
      assert.equal(audit[0].fingerprint256, unlistedFingerprint);
    } finally {
      await running.close();
    }
  });

  await t.test('rejects a server certificate signed by an untrusted CA', async () => {
    const server = await startMutualTlsServer({
      host: '127.0.0.1', port: 0,
      key: otherServerIdentity.key, cert: otherServerIdentity.cert, ca: otherCa,
      handler: async () => ({ ok: true }),
      authorizePeer: () => true
    });
    try {
      await assert.rejects(requestMutualTls({
        host: '127.0.0.1', port: server.address.port,
        ca, cert: clientIdentity.cert, key: clientIdentity.key,
        message: { action: 'must-reject' }, timeoutMs: 3000
      }));
    } finally {
      await server.close();
    }
  });

  await t.test('rejects and audits a client that omits its certificate', async () => {
    const audit = [];
    const running = await start(async () => ({ ok: true }), {
      onTlsError: event => audit.push(event)
    });
    try {
      const socket = tls.connect({
        host: '127.0.0.1', port: running.address.port,
        servername: 'localhost', ca, rejectUnauthorized: true,
        minVersion: 'TLSv1.2', ALPNProtocols: [ALPN_PROTOCOL]
      });
      await expectRejectedSocket(socket);
      await new Promise(resolve => setImmediate(resolve));
      assert.ok(audit.length >= 1);
      assert.ok(typeof audit[0].code === 'string');
      assert.equal(Object.hasOwn(audit[0], 'message'), false);
    } finally {
      await running.close();
    }
  });

  await t.test('rejects and audits an oversized frame before parsing its body', async () => {
    const audit = [];
    const running = await start(async () => ({ ok: true }), {
      maxFrameBytes: 32,
      onProtocolError: event => audit.push(event)
    });
    try {
      const socket = await rawTlsConnect(running.address, { ca, cert: clientIdentity.cert, key: clientIdentity.key });
      const header = Buffer.alloc(4);
      header.writeUInt32BE(33, 0);
      socket.write(header);
      await waitForClose(socket);
      assert.equal(audit[0].code, 'ERR_FRAME_LENGTH');
    } finally {
      await running.close();
    }
  });

  await t.test('rejects and audits malformed JSON frames', async () => {
    const audit = [];
    const running = await start(async () => ({ ok: true }), {
      onProtocolError: event => audit.push(event)
    });
    try {
      const socket = await rawTlsConnect(running.address, { ca, cert: clientIdentity.cert, key: clientIdentity.key });
      socket.write(Buffer.concat([Buffer.from([0, 0, 0, 1]), Buffer.from('{')]));
      await waitForClose(socket);
      assert.equal(audit[0].code, 'ERR_FRAME_JSON');
    } finally {
      await running.close();
    }
  });

  await t.test('returns a bounded handler error without leaking exception details', async () => {
    const running = await start(async () => { throw new Error('private handler detail'); });
    try {
      assert.deepEqual(await send(running, { action: 'trigger' }), { ok: false, error: 'handler_error' });
    } finally {
      await running.close();
    }
  });

  await t.test('enforces client request timeout', async () => {
    const running = await start(async () => new Promise(resolve => setTimeout(() => resolve({ ok: true }), 1000)));
    try {
      await assert.rejects(send(running, { action: 'slow' }, { timeoutMs: 100 }), /request_timeout/);
    } finally {
      await running.close();
    }
  });

  await t.test('rejects a non-negotiated ALPN protocol', async () => {
    const running = await start(async () => ({ ok: true }));
    try {
      const socket = tls.connect({
        host: '127.0.0.1', port: running.address.port,
        servername: 'localhost', ca, cert: clientIdentity.cert, key: clientIdentity.key,
        rejectUnauthorized: true, minVersion: 'TLSv1.2', ALPNProtocols: ['http/1.1']
      });
      await expectRejectedSocket(socket);
    } finally {
      await running.close();
    }
  });
});
