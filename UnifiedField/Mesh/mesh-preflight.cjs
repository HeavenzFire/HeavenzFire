'use strict';

const os = require('node:os');
const { spawnSync } = require('node:child_process');

function commandExists(command) {
  const isWindows = process.platform === 'win32';
  const lookup = isWindows ? 'where.exe' : 'which';
  const result = spawnSync(lookup, [command], { encoding: 'utf8', windowsHide: true });
  return result.status === 0
    ? result.stdout.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
    : [];
}

function inspect() {
  const candidates = process.platform === 'win32'
    ? ['wg.exe', 'wireguard.exe', 'wireguard-go.exe']
    : ['wg', 'wireguard-go', 'boringtun'];
  const found = candidates.flatMap(name => commandExists(name).map(path => ({ name, path })));
  const hasConfigTool = found.some(item => /^wg(?:\.exe)?$/i.test(item.name));
  const hasTunnelDriver = found.some(item => /^(wireguard-go|boringtun)(\.exe)?$/i.test(item.name))
    || (process.platform === 'linux' && hasConfigTool);

  return {
    schema: 'heavenzfire.mesh-preflight.v1',
    product: 'HeavenzFire Mesh',
    platform: process.platform,
    architecture: process.arch,
    hostname: os.hostname(),
    tunnel_driver_candidates: found,
    wg_config_tool_detected: hasConfigTool,
    tunnel_driver_candidate_detected: hasTunnelDriver,
    status: hasTunnelDriver ? 'driver-candidate-detected' : 'driver-not-detected',
    active_tunnel_verified: false,
    control_plane_configured: false,
    routes_modified: false,
    firewall_modified: false,
    listener_started: false,
    note: 'Read-only discovery only. Driver presence does not prove an active or secure mesh tunnel.'
  };
}

if (require.main === module) {
  const report = inspect();
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
}

module.exports = { inspect };
