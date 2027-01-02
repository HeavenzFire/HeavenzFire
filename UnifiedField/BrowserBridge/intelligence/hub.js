const jobs = new Map();
const activeJobs = new Set();
const connectedPorts = new Set();
const subscriptions = new WeakMap();
const MAX_ACTIVE_JOBS = 2;
const MAX_BODY_CHARS = 90000;
const MAX_STREAM_CHARS = 8 * 1024 * 1024;
const MAX_CHUNK_CHARS = 16 * 1024;
const MAX_IN_FLIGHT = 4;
const MAX_BUFFERED_CHARS = 256 * 1024;

function stableJson(value) {
  if (Array.isArray(value)) return '[' + value.map(stableJson).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + stableJson(value[key])).join(',') + '}';
  }
  const encoded = JSON.stringify(value);
  if (encoded === undefined) throw new TypeError('request_payload_not_json');
  return encoded;
}
function portRequests(port) {
  let requests = subscriptions.get(port);
  if (!requests) { requests = new Map(); subscriptions.set(port, requests); }
  return requests;
}
function post(port, message) {
  try { port.postMessage(message); return true; }
  catch { disconnectPort(port); return false; }
}
function removeSubscription(subscriber) {
  const requests = subscriptions.get(subscriber.port);
  if (requests && requests.get(subscriber.id) === subscriber) requests.delete(subscriber.id);
  subscriber.job.subscribers.delete(subscriber);
  if (subscriber.job.subscribers.size === 0 && !subscriber.job.done) {
    subscriber.job.controller.abort('all_subscribers_disconnected');
    jobs.delete(subscriber.job.key);
  }
}
function disconnectPort(port) {
  if (!connectedPorts.has(port)) return;
  connectedPorts.delete(port);
  const requests = subscriptions.get(port);
  if (requests) for (const subscriber of [...requests.values()]) removeSubscription(subscriber);
  try { port.close(); } catch {}
}
function pump(subscriber) {
  while (subscriber.inflight.size < MAX_IN_FLIGHT && subscriber.queue.length) {
    const value = subscriber.queue.shift();
    subscriber.queuedChars -= value.length;
    const seq = ++subscriber.sequence;
    subscriber.inflight.set(seq, value.length);
    if (!post(subscriber.port, { t: 'K', id: subscriber.id, seq, v: value })) return;
  }
  if (subscriber.terminal && subscriber.queue.length === 0 && subscriber.inflight.size === 0) {
    const terminal = subscriber.terminal;
    post(subscriber.port, { ...terminal, id: subscriber.id });
    removeSubscription(subscriber);
  }
}
function queueText(job, text) {
  for (const subscriber of [...job.subscribers]) {
    for (let offset = 0; offset < text.length; offset += MAX_CHUNK_CHARS) {
      const chunk = text.slice(offset, offset + MAX_CHUNK_CHARS);
      const buffered = subscriber.queuedChars + [...subscriber.inflight.values()].reduce((a, b) => a + b, 0);
      if (buffered + chunk.length > MAX_BUFFERED_CHARS) {
        subscriber.terminal = { t: 'E', error: 'slow_consumer_buffer_limit' };
        subscriber.queue.length = 0;
        subscriber.queuedChars = 0;
        subscriber.inflight.clear();
        pump(subscriber);
        break;
      }
      subscriber.queue.push(chunk);
      subscriber.queuedChars += chunk.length;
    }
    pump(subscriber);
  }
}
function setTerminal(job, terminal) {
  for (const subscriber of [...job.subscribers]) {
    subscriber.terminal = terminal;
    pump(subscriber);
  }
}
async function runJob(job) {
  try {
    const response = await fetch('/api/inf', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'text/event-stream' },
      body: job.payloadText,
      signal: job.controller.signal,
      cache: 'no-store'
    });
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 1200);
      job.done = true;
      setTerminal(job, { t: 'E', error: 'inference_http_' + response.status, detail });
      return;
    }
    const contentType = response.headers && response.headers.get('content-type') || '';
    if (!/^text\/event-stream(?:\s*;|$)/i.test(contentType)) {
      job.done = true;
      setTerminal(job, { t: 'E', error: 'inference_content_type_invalid' });
      return;
    }
    if (!response.body) {
      job.done = true;
      setTerminal(job, { t: 'E', error: 'inference_stream_unavailable' });
      return;
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let totalChars = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      const text = decoder.decode(value, { stream: true });
      totalChars += text.length;
      if (totalChars > MAX_STREAM_CHARS) {
        await reader.cancel('inference_stream_limit').catch(() => {});
        throw new Error('inference_stream_limit_exceeded');
      }
      if (text) queueText(job, text);
    }
    const tail = decoder.decode();
    if (tail) {
      totalChars += tail.length;
      if (totalChars > MAX_STREAM_CHARS) throw new Error('inference_stream_limit_exceeded');
      queueText(job, tail);
    }
    job.done = true;
    setTerminal(job, { t: 'C' });
  } catch (error) {
    job.done = true;
    if (job.controller.signal.aborted) setTerminal(job, { t: 'A', error: 'cancelled' });
    else setTerminal(job, { t: 'E', error: String(error && error.message || error).slice(0, 240) });
  } finally {
    job.done = true;
    activeJobs.delete(job);
    if (jobs.get(job.key) === job) jobs.delete(job.key);
  }
}
self.onconnect = event => {
  const port = event.ports[0];
  if (!port) return;
  connectedPorts.add(port);
  port.onmessage = async ({ data }) => {
    if (!data || typeof data !== 'object') return;
    if (data.t === 'BYE') { disconnectPort(port); return; }
    if (data.t === 'D' && typeof data.id === 'string' && Number.isInteger(data.seq)) {
      const subscriber = portRequests(port).get(data.id);
      if (subscriber && subscriber.inflight.delete(data.seq)) pump(subscriber);
      return;
    }
    if (data.t === 'X') {
      const subscriber = typeof data.id === 'string' ? portRequests(port).get(data.id) : null;
      if (!subscriber) return;
      subscriber.terminal = { t: 'A', error: 'cancelled' };
      subscriber.queue.length = 0;
      subscriber.queuedChars = 0;
      subscriber.inflight.clear();
      pump(subscriber);
      return;
    }
    if (data.t !== 'S' || typeof data.id !== 'string' || !data.id || data.id.length > 100) return;
    const requests = portRequests(port);
    if (requests.has(data.id)) {
      post(port, { t: 'E', id: data.id, error: 'request_id_in_use' });
      return;
    }
    let payloadText;
    try {
      if (!data.p || typeof data.p !== 'object' || Array.isArray(data.p)) throw new TypeError('request_payload_must_be_object');
      payloadText = stableJson(data.p);
    } catch (error) {
      post(port, { t: 'E', id: data.id, error: String(error.message || error).slice(0, 160) });
      return;
    }
    if (payloadText.length > MAX_BODY_CHARS) {
      post(port, { t: 'E', id: data.id, error: 'request_too_large' });
      return;
    }
    let job = jobs.get(payloadText);
    if (!job) {
      if (activeJobs.size >= MAX_ACTIVE_JOBS) {
        post(port, { t: 'E', id: data.id, error: 'local_capacity_full' });
        return;
      }
      job = { key: payloadText, payloadText, controller: new AbortController(), subscribers: new Set(), done: false };
      jobs.set(payloadText, job);
      activeJobs.add(job);
    }
    const subscriber = {
      port, id: data.id, job, sequence: 0, inflight: new Map(),
      queue: [], queuedChars: 0, terminal: null
    };
    requests.set(data.id, subscriber);
    job.subscribers.add(subscriber);
    if (job.subscribers.size === 1 && !job.started) {
      job.started = true;
      runJob(job);
    }
  };
  port.onmessageerror = () => disconnectPort(port);
  if (typeof port.addEventListener === 'function') port.addEventListener('close', () => disconnectPort(port), { once: true });
  port.start();
  post(port, { t: 'R', protocol: 1 });
};
