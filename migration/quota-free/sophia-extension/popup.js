'use strict';

const targets = [
  ['UnifiedField', 'http://127.0.0.1:8765/health'],
  ['PeerLink', 'http://127.0.0.1:18990/health'],
  ['Orchestrator', 'http://127.0.0.1:18797/health'],
  ['Ollama', 'http://127.0.0.1:11434/api/tags']
];

async function refresh() {
  const output = [];
  for (const [name, url] of targets) {
    try {
      const response = await fetch(url, { method: 'GET', cache: 'no-store' });
      output.push(`${name}: ${response.ok ? 'RESPONDING' : 'HTTP ' + response.status}`);
    } catch {
      output.push(`${name}: OFFLINE`);
    }
  }
  document.getElementById('status').textContent = output.join('\n');
}
document.getElementById('refresh').addEventListener('click', refresh);
refresh();
