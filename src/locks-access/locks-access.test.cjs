'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createLocksAccess, createSimulationAdapter } = require('./locks-access.cjs');

async function fixture(opts = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-locks-'));
  const devices = [{ id: 'front-door', protocol: opts.protocol || 'matter', mode: 'simulation', initialState: 'locked' }];
  const adapter = createSimulationAdapter(devices[0]);
  const system = await createLocksAccess({ mode: 'simulation', auditPath: path.join(dir, 'audit.jsonl'), devices,
    adapters: { 'front-door': adapter }, authorizedPrincipals: ['zach-local'], confirm: opts.confirm || (async () => true) });
  return { dir, adapter, system };
}

test('Matter and Z-Wave devices are accepted only as simulation adapters', async () => {
  for (const protocol of ['matter', 'z-wave']) {
    const f = await fixture({ protocol }); assert.equal(f.system.listDevices()[0].protocol, protocol);
    await f.system.close();
  }
});
test('physical adapters are rejected', async () => {
  await assert.rejects(createLocksAccess({ mode: 'physical', auditPath: '/tmp/no', confirm: async () => true }), /simulation_mode_required/);
});
test('unknown protocols and physical device declarations fail closed', async () => {
  assert.throws(() => createSimulationAdapter({ id: 'x', protocol: 'wifi', mode: 'simulation' }), /protocol_unsupported/);
  assert.throws(() => createSimulationAdapter({ id: 'x', protocol: 'matter', mode: 'physical' }), /physical_adapter_not_supported/);
});
test('unlisted device and unauthorized principal are denied', async () => {
  const f = await fixture();
  await assert.rejects(f.system.readState('side-door'), /device_not_allowlisted/);
  await assert.rejects(f.system.request({ deviceId: 'front-door', action: 'lock', principal: 'guest', requestId: 'r-1' }), /principal_not_authorized/);
  assert.equal(f.adapter.getState(), 'locked');
});
test('request stages a one-shot approval without changing lock state', async () => {
  const f = await fixture();
  const request = await f.system.request({ deviceId: 'front-door', action: 'unlock', principal: 'zach-local', requestId: 'r-2' });
  assert.equal(request.requiresHumanConfirmation, true); assert.equal(request.simulatedOnly, true);
  assert.equal(f.adapter.getState(), 'locked');
});
test('explicit approval changes only the simulated state', async () => {
  const f = await fixture();
  const a = await f.system.request({ deviceId: 'front-door', action: 'unlock', principal: 'zach-local', requestId: 'r-3' });
  assert.deepEqual(await f.system.confirm(a.approvalId), { executed: true, simulated: true, state: 'unlocked' });
  assert.equal(f.adapter.getState(), 'unlocked');
});
test('declined approval never applies an action and cannot be replayed', async () => {
  const f = await fixture({ confirm: async () => false });
  const a = await f.system.request({ deviceId: 'front-door', action: 'unlock', principal: 'zach-local', requestId: 'r-4' });
  assert.deepEqual(await f.system.confirm(a.approvalId), { executed: false, reason: 'human_declined' });
  await assert.rejects(f.system.confirm(a.approvalId), /approval_missing_or_consumed/);
  assert.equal(f.adapter.getState(), 'locked');
});
test('unknown/offline device state blocks all requests', async () => {
  const f = await fixture(); f.adapter.setOnline(false);
  await assert.rejects(f.system.request({ deviceId: 'front-door', action: 'unlock', principal: 'zach-local', requestId: 'r-5' }), /state_unknown_or_offline/);
});
test('concurrent duplicate request IDs cannot both stage approvals', async () => {
  const f = await fixture();
  const input = { deviceId: 'front-door', action: 'unlock', principal: 'zach-local', requestId: 'r-concurrent' };
  const results = await Promise.allSettled([f.system.request(input), f.system.request(input)]);
  assert.equal(results.filter(x => x.status === 'fulfilled').length, 1);
  assert.equal(results.filter(x => x.status === 'rejected' && /request_replay/.test(x.reason.message)).length, 1);
});
test('replayed request IDs are denied', async () => {
  const f = await fixture();
  await f.system.request({ deviceId: 'front-door', action: 'lock', principal: 'zach-local', requestId: 'r-6' });
  await assert.rejects(f.system.request({ deviceId: 'front-door', action: 'lock', principal: 'zach-local', requestId: 'r-6' }), /request_replay/);
});
test('audit is append-only and hash-chain verifies after restart', async () => {
  const f = await fixture();
  await f.system.request({ deviceId: 'front-door', action: 'lock', principal: 'zach-local', requestId: 'r-7' });
  assert.equal((await f.system.verifyAudit()).valid, true);
  await f.system.close();
  const restarted = await createLocksAccess({ mode: 'simulation', auditPath: path.join(f.dir, 'audit.jsonl'),
    devices: [{ id: 'front-door', protocol: 'matter', mode: 'simulation', initialState: 'locked' }],
    adapters: { 'front-door': createSimulationAdapter({ id: 'front-door', protocol: 'matter', mode: 'simulation', initialState: 'locked' }) },
    authorizedPrincipals: ['zach-local'], confirm: async () => true });
  assert.equal((await restarted.verifyAudit()).count, 1);
  await assert.rejects(restarted.request({ deviceId: 'front-door', action: 'lock', principal: 'zach-local', requestId: 'r-7' }), /request_replay/);
});
test('tampered and truncated audit logs fail closed at startup', async () => {
  const f = await fixture();
  await f.system.request({ deviceId: 'front-door', action: 'lock', principal: 'zach-local', requestId: 'r-8' });
  await f.system.close();
  const auditPath = path.join(f.dir, 'audit.jsonl');
  const original = await fs.readFile(auditPath, 'utf8');
  await fs.writeFile(auditPath, original.replace('approval_requested', 'approval_mutated'));
  const make = () => createLocksAccess({ mode: 'simulation', auditPath, devices: [{ id: 'front-door', protocol: 'matter', mode: 'simulation' }],
    adapters: { 'front-door': createSimulationAdapter({ id: 'front-door', protocol: 'matter', mode: 'simulation' }) },
    authorizedPrincipals: ['zach-local'], confirm: async () => true });
  await assert.rejects(make(), /audit_chain_invalid_fail_closed/);
  await fs.writeFile(auditPath, '{"partial":');
  await assert.rejects(make(), /audit_truncated_fail_closed/);
});
test('missing human confirmation callback is rejected', async () => {
  await assert.rejects(createLocksAccess({ mode: 'simulation', auditPath: '/tmp/audit.jsonl' }), /human_confirmation_callback_required/);
});
