'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

function source(path) { return fs.readFileSync(path, 'utf8'); }

test('strict local-only policy is wired to audited remote egress call sites', () => {
  const checks = [
    ['services/heavenzfire-api/server.cjs', /external_gemini_provider_disabled_in_strict_local_only_mode/, /assertLoopbackUrl\(base, 'ollama_provider'\)/, /assertLoopbackUrl\(base, 'openai_compatible_provider'\)/],
    ['UnifiedField/BrowserBridge/bridge-server.cjs', /external_web_research_disabled_in_strict_local_only_mode/, /assertLoopbackUrl\(INFERENCE_URL, 'browser_bridge_inference'\)/],
    ['services/reliability-monitor/monitor.cjs', /external_monitoring_disabled_in_strict_local_only_mode/],
    ['UnifiedField/QuantumLab/heavenzfire-ai-gateway.cjs', /assertLoopbackUrl\(OLLAMA/, /assertLoopbackUrl\(OPENAI_BASE/],
    ['UnifiedField/InferenceFabric/heavenzfire-ai-gateway.cjs', /assertLoopbackUrl\(OLLAMA/, /assertLoopbackUrl\(OPENAI_BASE/],
    ['UnifiedField/InferenceFabric/heavenzfire-inference-fabric.cjs', /assertLoopbackUrl\(OLLAMA/, /assertLoopbackUrl\(LLAMACPP/],
    ['UnifiedField/TermuxAgent/fabric.cjs', /if\(strictLocalOnly\(\)\)assertLoopbackUrl\(value,'termux_backend'\)/],
    ['UnifiedField/PeerLink/peerlink-client.cjs', /assertLoopbackUrl\(value, 'peerlink_hub'\)/],
    ['UnifiedField/PeerLink/peerlink-agent.cjs', /assertLoopbackUrl\(value, 'peerlink_hub'\)/],
    ['UnifiedField/LocalOrchestrator/orchestrator.cjs', /remote_gateway_provider_disabled_in_strict_local_only_mode/, /assertLoopbackUrl\(ollamaUrl/, /assertLoopbackUrl\(llamaCppUrl/],
    ['UnifiedField/PeerLink/peerlink-hub.cjs', /peerlink_hub_bind_must_be_loopback_in_strict_local_only_mode/],
    ['UnifiedField/AgentHive/cloud-hive-runner.cjs', /validatePeerLinkUrl\(peerLinkUrl\)/],
    ['UnifiedField/LocalOrchestrator/cloud-runner.cjs', /provider: 'peerlink'/],
    ['UnifiedField/QuantumLab/sixteen-role-orchestrator.cjs', /endpoint must use HTTP\(S\) loopback only/],
    ['UnifiedField/QuantumLab/heavenzfire-mesh-bridge.cjs', /const RUNTIME='http:\/\/127\.0\.0\.1:11801'/],
    ['UnifiedField/QuantumLab/HeavenzFire-DigitalBrain-Server.cjs', /loopback_host_required/, /origin_not_allowed/, /HEAVENZFIRE_VOICE_PORT/],
  ];
  for (const [path, ...patterns] of checks) {
    const text = source(path);
    for (const pattern of patterns) assert.match(text, pattern, path + ' missing strict local-only egress guard ' + pattern);
  }
});

test('strict local-only policy module rejects non-loopback endpoints', () => {
  const { assertLoopbackUrl } = require('../UnifiedField/EgressGateway/strict-local-policy.cjs');
  assert.doesNotThrow(() => assertLoopbackUrl('http://127.0.0.1:11434'));
  assert.throws(() => assertLoopbackUrl('https://api.example.org'), /must_be_loopback/);
});
