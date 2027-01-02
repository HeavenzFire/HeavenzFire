const jobs = new Map();
const connectedPorts = new Set();
const MAX_ACTIVE_JOBS = 2;
const MAX_BODY_CHARS = 90000;

function post(port, message) {
  try { port.postMessage(message); } catch { connectedPorts.delete(port); }
}
function finish(job, message) {
  for (const port of job.ports) post(port, message);
  jobs.delete(job.id);
}
self.onconnect = event => {
  const port = event.ports[0];
  if (!port) return;
  connectedPorts.add(port);
  port.onmessage = async ({ data }) => {
    if (!data || typeof data !== 'object') return;
    if (data.t === 'X') {
      const job = jobs.get(data.id);
      if (!job) return;
      post(port, { t: 'A', id: data.id, error: 'cancelled' });
      job.ports.delete(port);
      if (job.ports.size === 0) job.controller.abort('all_subscribers_cancelled');
      return;
    }
    if (data.t !== 'S' || typeof data.id !== 'string' || !data.id || data.id.length > 100) return;
    const payloadText = JSON.stringify(data.p || {});
    if (payloadText.length > MAX_BODY_CHARS) {
      post(port, { t: 'E', id: data.id, error: 'request_too_large' });
      return;
    }
    const existing = jobs.get(data.id);
    if (existing) {
      if (existing.payloadText !== payloadText) {
        post(port, { t: 'E', id: data.id, error: 'request_id_conflict' });
        return;
      }
      existing.ports.add(port);
      return;
    }
    if (jobs.size >= MAX_ACTIVE_JOBS) {
      post(port, { t: 'E', id: data.id, error: 'local_capacity_full' });
      return;
    }
    const controller = new AbortController();
    const job = { id: data.id, payloadText, controller, ports: new Set([port]) };
    jobs.set(data.id, job);
    try {
      const response = await fetch('/api/inf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payloadText,
        signal: controller.signal,
        cache: 'no-store'
      });
      if (!response.ok) {
        const detail = (await response.text()).slice(0, 1200);
        finish(job, { t: 'E', id: data.id, error: 'inference_http_' + response.status, detail });
        return;
      }
      if (!response.body) {
        finish(job, { t: 'E', id: data.id, error: 'inference_stream_unavailable' });
        return;
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        if (chunk) for (const subscriber of job.ports) post(subscriber, { t: 'K', id: data.id, v: chunk });
      }
      const tail = decoder.decode();
      if (tail) for (const subscriber of job.ports) post(subscriber, { t: 'K', id: data.id, v: tail });
      finish(job, { t: 'C', id: data.id });
    } catch (error) {
      finish(job, {
        t: controller.signal.aborted ? 'A' : 'E',
        id: data.id,
        error: controller.signal.aborted ? 'cancelled' : String(error && error.message || error).slice(0, 240)
      });
    }
  };
  port.onmessageerror = () => connectedPorts.delete(port);
  port.start();
};
