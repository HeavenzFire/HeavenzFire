function parseSseText(buffer) {
  const lines = buffer.split(/\r?\n/);
  const remainder = lines.pop() || '';
  let output = '';
  for (const line of lines) {
    if (!line.startsWith('data:')) continue;
    const raw = line.slice(5).trim();
    if (!raw || raw === '[DONE]') continue;
    try {
      const packet = JSON.parse(raw);
      const delta = packet.choices && packet.choices[0] && packet.choices[0].delta;
      if (delta && typeof delta.content === 'string') output += delta.content;
    } catch {}
  }
  return { output, remainder };
}
export function init(port, boot) {
  const $ = id => document.getElementById(id);
  let activeId = null;
  let pending = '';
  let sseBuffer = '';
  let output = '';
  let inferenceStarted = 0;
  const supportsPerf = typeof PerformanceObserver !== 'undefined';
  let cls = 0;
  let longTasks = 0;
  if (supportsPerf) {
    try {
      const shifts = new PerformanceObserver(list => {
        for (const entry of list.getEntries()) if (!entry.hadRecentInput) cls += entry.value;
        $('cls-value').textContent = cls.toFixed(3);
      });
      shifts.observe({ type: 'layout-shift', buffered: true });
    } catch {}
    try {
      const tasks = new PerformanceObserver(list => {
        longTasks += list.getEntries().length;
        $('long-task-value').textContent = String(longTasks);
      });
      tasks.observe({ type: 'longtask', buffered: true });
    } catch {}
  }
  $('boot-value').textContent = Math.max(0, Math.round(performance.now() - boot.startedAt)) + ' ms';
  $('cls-value').textContent = supportsPerf ? cls.toFixed(3) : 'unsupported';
  $('long-task-value').textContent = supportsPerf ? '0' : 'unsupported';
  port.onmessage = ({ data }) => {
    if (!data || data.id !== activeId) return;
    if (data.t === 'K' && typeof data.v === 'string') {
      pending += data.v;
      sseBuffer += data.v;
      const parsed = parseSseText(sseBuffer);
      sseBuffer = parsed.remainder;
      if (parsed.output) {
        output += parsed.output;
        $('result').textContent = output;
        $('result-metrics').textContent = output.length + ' characters';
      } else if (!output && !sseBuffer.includes('data:')) {
        $('result').textContent += data.v;
      }
    } else if (data.t === 'C') {
      $('request-state').textContent = 'Completed';
      $('inference-value').textContent = Math.round(performance.now() - inferenceStarted) + ' ms';
      $('submit-query').disabled = false;
      $('cancel-query').disabled = true;
      activeId = null;
    } else if (data.t === 'A') {
      $('request-state').textContent = 'Cancelled';
      $('submit-query').disabled = false;
      $('cancel-query').disabled = true;
      activeId = null;
    } else if (data.t === 'E') {
      $('request-state').textContent = data.error || 'Inference failed';
      if (data.detail) $('result').textContent = data.detail;
      $('submit-query').disabled = false;
      $('cancel-query').disabled = true;
      activeId = null;
    }
  };
  $('query-form').addEventListener('submit', event => {
    event.preventDefault();
    const content = $('query').value.trim();
    if (!content || activeId) return;
    activeId = crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + '-' + Math.random().toString(16).slice(2);
    output = ''; pending = ''; sseBuffer = ''; inferenceStarted = performance.now();
    $('result').textContent = '';
    $('request-state').textContent = 'Running';
    $('result-metrics').textContent = 'Streaming…';
    $('submit-query').disabled = true;
    $('cancel-query').disabled = false;
    $('inference-value').textContent = 'Running';
    port.postMessage({ t: 'S', id: activeId, p: { messages: [{ role: 'user', content }] } });
  });
  $('cancel-query').addEventListener('click', () => {
    if (!activeId) return;
    port.postMessage({ t: 'X', id: activeId });
  });
}
