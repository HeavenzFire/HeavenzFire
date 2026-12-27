'use strict';

const tls = require('node:tls');

const DEFAULT_MAX_FRAME_BYTES = 1024 * 1024;
const MAX_FRAME_BYTES_LIMIT = 8 * 1024 * 1024;
const ALPN_PROTOCOL = 'htas/1';

function validateMaxFrameBytes(value = DEFAULT_MAX_FRAME_BYTES) {
  if (!Number.isSafeInteger(value) || value < 1 || value > MAX_FRAME_BYTES_LIMIT) {
    throw new RangeError('maxFrameBytes_must_be_between_1_and_8388608');
  }
  return value;
}

function encodeFrame(message, maxFrameBytes = DEFAULT_MAX_FRAME_BYTES) {
  const limit = validateMaxFrameBytes(maxFrameBytes);
  const json = JSON.stringify(message);
  if (typeof json !== 'string') throw new TypeError('message_must_be_json_serializable');
  const payload = Buffer.from(json, 'utf8');
  if (payload.length < 1 || payload.length > limit) {
    throw new RangeError('frame_size_out_of_bounds');
  }
  const frame = Buffer.allocUnsafe(payload.length + 4);
  frame.writeUInt32BE(payload.length, 0);
  payload.copy(frame, 4);
  return frame;
}

function writeFrame(socket, message, maxFrameBytes) {
  const frame = encodeFrame(message, maxFrameBytes);
  return new Promise((resolve, reject) => {
    if (socket.destroyed) return reject(new Error('socket_closed'));
    socket.write(frame, error => error ? reject(error) : resolve());
  });
}

function installFrameReader(socket, maxFrameBytes, onFrame, onProtocolError) {
  let pending = Buffer.alloc(0);
  let chain = Promise.resolve();
  const fail = error => {
    try { onProtocolError(error); } finally { socket.destroy(); }
  };

  socket.on('data', chunk => {
    if (socket.destroyed) return;
    pending = Buffer.concat([pending, chunk]);
    while (pending.length >= 4) {
      const length = pending.readUInt32BE(0);
      if (length < 1 || length > maxFrameBytes) {
        fail(Object.assign(new Error('invalid_frame_length'), { code: 'ERR_FRAME_LENGTH' }));
        return;
      }
      if (pending.length < length + 4) break;
      const body = pending.subarray(4, length + 4);
      pending = pending.subarray(length + 4);
      let message;
      try {
        message = JSON.parse(body.toString('utf8'));
      } catch {
        fail(Object.assign(new Error('invalid_json_frame'), { code: 'ERR_FRAME_JSON' }));
        return;
      }
      chain = chain.then(() => onFrame(message)).catch(fail);
    }
    if (pending.length > maxFrameBytes + 4) {
      fail(Object.assign(new Error('incomplete_frame_exceeds_limit'), { code: 'ERR_FRAME_LENGTH' }));
    }
  });
}

function createMutualTlsServer({
  key,
  cert,
  ca,
  handler,
  maxFrameBytes = DEFAULT_MAX_FRAME_BYTES,
  handshakeTimeoutMs = 5000,
  idleTimeoutMs = 15000,
  maxConnections = 64,
  authorizePeer,
  onTlsError = () => {},
  onProtocolError = () => {},
  onPeerRejected = () => {}
} = {}) {
  if (!key || !cert || !ca) throw new TypeError('server_key_cert_and_ca_are_required');
  if (typeof handler !== 'function') throw new TypeError('handler_must_be_a_function');
  const limit = validateMaxFrameBytes(maxFrameBytes);
  if (!Number.isSafeInteger(handshakeTimeoutMs) || handshakeTimeoutMs < 100 || handshakeTimeoutMs > 30000) {
    throw new RangeError('handshakeTimeoutMs_must_be_between_100_and_30000');
  }
  if (!Number.isSafeInteger(idleTimeoutMs) || idleTimeoutMs < 100 || idleTimeoutMs > 60000) {
    throw new RangeError('idleTimeoutMs_must_be_between_100_and_60000');
  }
  if (!Number.isSafeInteger(maxConnections) || maxConnections < 1 || maxConnections > 1024) {
    throw new RangeError('maxConnections_must_be_between_1_and_1024');
  }
  if (typeof authorizePeer !== 'function') {
    throw new TypeError('authorizePeer_callback_required');
  }
  if (typeof onTlsError !== 'function' || typeof onProtocolError !== 'function' ||
      typeof onPeerRejected !== 'function') {
    throw new TypeError('audit_callbacks_must_be_functions');
  }

  const server = tls.createServer({
    key,
    cert,
    ca,
    requestCert: true,
    rejectUnauthorized: true,
    minVersion: 'TLSv1.2',
    ALPNProtocols: [ALPN_PROTOCOL],
    handshakeTimeout: handshakeTimeoutMs
  }, socket => {
    socket.on('error', () => {});
    if (!socket.authorized || socket.alpnProtocol !== ALPN_PROTOCOL) {
      socket.destroy();
      return;
    }
    socket.setTimeout(idleTimeoutMs, () => socket.destroy(new Error('idle_timeout')));
    const certificate = socket.getPeerCertificate(true);
    const peer = Object.freeze({
      authorized: socket.authorized,
      fingerprint256: certificate && certificate.fingerprint256 || null,
      subject: certificate && certificate.subject || null,
      issuer: certificate && certificate.issuer || null,
      alpnProtocol: socket.alpnProtocol
    });
    let peerAllowed = false;
    try { peerAllowed = authorizePeer(peer) === true; } catch {}
    if (!peerAllowed) {
      try { onPeerRejected({ code: 'PEER_NOT_ALLOWLISTED', fingerprint256: peer.fingerprint256 }); } catch {}
      socket.destroy();
      return;
    }
    installFrameReader(socket, limit, async message => {
      let response;
      try {
        response = await handler(message, peer);
        if (response === undefined) response = { ok: false, error: 'empty_handler_response' };
      } catch {
        response = { ok: false, error: 'handler_error' };
      }
      await writeFrame(socket, response, limit);
    }, error => {
      try { onProtocolError({ code: error.code || 'PROTOCOL_ERROR' }); } catch {}
    });
  });
  server.on('tlsClientError', error => {
    try { onTlsError({ code: error.code || 'TLS_CLIENT_ERROR' }); } catch {}
  });
  server.maxConnections = maxConnections;
  return server;
}

function startMutualTlsServer(options = {}) {
  const host = options.host || '127.0.0.1';
  const port = options.port === undefined ? 0 : options.port;
  if (typeof host !== 'string' || !host.length) throw new TypeError('host_must_be_nonempty');
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new RangeError('port_out_of_range');
  const server = createMutualTlsServer(options);
  return new Promise((resolve, reject) => {
    const onError = error => {
      server.removeListener('listening', onListening);
      reject(error);
    };
    const onListening = () => {
      server.removeListener('error', onError);
      resolve({
        server,
        address: server.address(),
        close: () => new Promise((closeResolve, closeReject) => {
          server.close(error => error ? closeReject(error) : closeResolve());
        })
      });
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, host);
  });
}

function requestMutualTls({
  host = '127.0.0.1',
  port,
  servername = 'localhost',
  ca,
  cert,
  key,
  message,
  maxFrameBytes = DEFAULT_MAX_FRAME_BYTES,
  timeoutMs = 5000
} = {}) {
  const limit = validateMaxFrameBytes(maxFrameBytes);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return Promise.reject(new RangeError('port_must_be_between_1_and_65535'));
  }
  if (!ca || !cert || !key) {
    return Promise.reject(new TypeError('client_ca_cert_and_key_are_required'));
  }
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 60000) {
    return Promise.reject(new RangeError('timeoutMs_must_be_between_100_and_60000'));
  }
  let frame;
  try { frame = encodeFrame(message, limit); } catch (error) { return Promise.reject(error); }

  return new Promise((resolve, reject) => {
    let settled = false;
    let sent = false;
    const socket = tls.connect({
      host,
      port,
      servername,
      ca,
      cert,
      key,
      rejectUnauthorized: true,
      minVersion: 'TLSv1.2',
      ALPNProtocols: [ALPN_PROTOCOL]
    });
    const timer = setTimeout(() => fail(new Error('request_timeout')), timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();

    function fail(error) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      reject(error);
    }

    socket.once('secureConnect', () => {
      if (!socket.authorized || socket.alpnProtocol !== ALPN_PROTOCOL) {
        fail(new Error('mutual_tls_or_alpn_validation_failed'));
        return;
      }
      if (sent) return;
      sent = true;
      socket.write(frame, error => {
        if (error) fail(error);
      });
    });
    installFrameReader(socket, limit, response => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(response);
      socket.end();
    }, fail);
    socket.once('error', fail);
    socket.once('close', () => {
      if (!settled) fail(new Error('connection_closed_before_response'));
    });
  });
}

module.exports = {
  DEFAULT_MAX_FRAME_BYTES,
  MAX_FRAME_BYTES_LIMIT,
  ALPN_PROTOCOL,
  validateMaxFrameBytes,
  encodeFrame,
  createMutualTlsServer,
  startMutualTlsServer,
  requestMutualTls
};
