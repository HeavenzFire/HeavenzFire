'use strict';

const fs = require('node:fs');
const path = require('node:path');

const SCHEMA = 'heavenzfire.nodlink-network.v1';
const RODIN_DOUBLING_LOOP = Object.freeze([1, 2, 4, 8, 7, 5]);
const BRAID_LANES = Object.freeze(['inner', 'middle', 'outer']);

function digitalRoot9(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError('value must be a non-negative safe integer');
  const residue = value % 9;
  return residue === 0 ? 9 : residue;
}

function rodinDoublingCycle(seed = 1, steps = 6) {
  if (!Number.isInteger(seed) || seed < 1 || seed > 9) throw new RangeError('seed must be 1..9');
  if (!Number.isInteger(steps) || steps < 1 || steps > 1024) throw new RangeError('steps must be 1..1024');
  const sequence = [seed];
  for (let i = 0; i < steps; i++) sequence.push(digitalRoot9(sequence[sequence.length - 1] * 2));
  return sequence;
}

function quadruplingCircuit(seed = 1) {
  if (!Number.isInteger(seed) || seed < 1 || seed > 9) throw new RangeError('seed must be 1..9');
  const firstDouble = digitalRoot9(seed * 2);
  const quadrupled = digitalRoot9(firstDouble * 2);
  const branchExponents = [0, 1, 2, 3];
  const fourLaneOutputs = branchExponents.map(exponent => ({
    lane: BRAID_LANES[exponent % BRAID_LANES.length] + '-' + (exponent + 1),
    exponent,
    value: digitalRoot9(seed * (2 ** exponent))
  }));
  return {
    schema: 'heavenzfire.rodin-quadrupling-circuit.v1',
    arithmetic: 'two successive doublings in digital-root modulo-9 arithmetic',
    seed,
    stages: [{ operation: 'double', value: firstDouble }, { operation: 'double', value: quadrupled }],
    quadrupledValue: quadrupled,
    fourLaneOutputs,
    limitations: ['A symbolic arithmetic and routing model; not an electrical power multiplier.',
      'Modulo-9 digital-root arithmetic is not evidence of quantum advantage or physical energy gain.']
  };
}

function gcd(a, b) {
  while (b) [a, b] = [b, a % b];
  return Math.abs(a);
}

function toroidalWinding(options = {}) {
  const crossSection = options.crossSection ?? 12;
  const toroidalTurns = options.toroidalTurns ?? 5;
  if (!Number.isInteger(crossSection) || crossSection < 2 || crossSection > 360) throw new RangeError('crossSection must be 2..360');
  if (!Number.isInteger(toroidalTurns) || toroidalTurns < 1 || toroidalTurns >= crossSection) throw new RangeError('toroidalTurns must be 1..crossSection-1');
  const divisor = gcd(crossSection, toroidalTurns);
  if (divisor !== 1) throw new RangeError('crossSection and toroidalTurns must be coprime to visit every cross-section position');
  const positions = Array.from({ length: crossSection }, (_, i) => (i * toroidalTurns) % crossSection);
  return {
    schema: 'heavenzfire.toroidal-winding-plan.v1',
    mode: 'DISCRETE_TOPOLOGY_PLAN',
    crossSection,
    toroidalTurns,
    step: toroidalTurns,
    gcd: divisor,
    positions,
    closedPath: [...positions, positions[0]],
    uniquePositionCount: new Set(positions).size,
    limitations: ['Discrete index mapping only; no coil geometry, current, magnetic field, or physical performance is simulated.']
  };
}

function createRoleTopology(roles, options = {}) {
  if (!Array.isArray(roles) || roles.length < 1 || roles.length > 64) throw new TypeError('roles must contain 1..64 entries');
  const lanes = options.lanes || BRAID_LANES;
  if (!Array.isArray(lanes) || lanes.length < 1 || lanes.length > 8 || lanes.some(x => typeof x !== 'string' || !/^[a-z0-9-]{1,24}$/.test(x))) {
    throw new TypeError('lanes must be 1..8 safe lane names');
  }
  const ids = new Set();
  for (const role of roles) {
    if (!role || typeof role.id !== 'string' || !/^[a-z][a-z0-9-]{1,40}$/.test(role.id) || ids.has(role.id)) throw new TypeError('role IDs must be unique safe identifiers');
    ids.add(role.id);
    if (!Array.isArray(role.dependsOn)) throw new TypeError('role dependsOn must be an array: ' + role.id);
  }
  const nodes = roles.map(role => ({ id: role.id, kind: 'orchestrator-role' })).sort((a, b) => a.id.localeCompare(b.id));
  const links = [];
  for (const role of roles) {
    for (const dependency of role.dependsOn) {
      if (!ids.has(dependency) || dependency === role.id) throw new TypeError('unknown or self dependency: ' + role.id + ' <- ' + dependency);
      for (const lane of lanes) {
        links.push({
          id: dependency + '>' + role.id + '@' + lane,
          from: dependency,
          to: role.id,
          lane,
          kind: 'role-dependency',
          valves: {
            a: { ingress: true, egress: true },
            b: { ingress: true, egress: true }
          }
        });
      }
    }
  }
  links.sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to) || a.lane.localeCompare(b.lane));
  return { nodes, links };
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

class NodlinkNetwork {
  constructor(options = {}) {
    this.statePath = path.resolve(options.statePath || path.join(__dirname, 'data', 'nodlink-network.json'));
    this.lockPath = this.statePath + '.lock';
    this.lockTimeoutMs = options.lockTimeoutMs ?? 2500;
    this.initial = options.initial || { nodes: [], links: [] };
    fs.mkdirSync(path.dirname(this.statePath), { recursive: true });
    this._withLock(state => state);
  }

  _withLock(mutator) {
    const deadline = Date.now() + this.lockTimeoutMs;
    let fd;
    while (fd === undefined) {
      try {
        fd = fs.openSync(this.lockPath, 'wx');
        try {
          fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, createdAt: new Date().toISOString() }));
        } catch (error) {
          try { fs.closeSync(fd); } catch {}
          fd = undefined;
          try { fs.unlinkSync(this.lockPath); } catch {}
          throw Object.assign(error, { nodlinkLockMetadataWriteFailed: true });
        }
      } catch (error) {
        if (error.nodlinkLockMetadataWriteFailed || error.code !== 'EEXIST') throw error;
        if (Date.now() >= deadline) throw new Error('nodlink_lock_timeout; inspect lock owner before removing: ' + this.lockPath);
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
      }
    }
    try {
      const state = this._readOrInitialize();
      const result = mutator(state);
      if (result && result.__write === true) {
        delete result.__write;
        result.revision = (state.revision || 0) + 1;
        this._write(result);
        return clone(result);
      }
      return clone(result === undefined ? state : result);
    } finally {
      try { fs.closeSync(fd); } catch {}
      try { fs.unlinkSync(this.lockPath); } catch {}
    }
  }

  _readOrInitialize() {
    if (!fs.existsSync(this.statePath)) {
      const state = { schema: SCHEMA, revision: 0, createdAt: new Date().toISOString(),
        nodes: clone(this.initial.nodes || []), links: clone(this.initial.links || []) };
      this._write(state);
      return state;
    }
    const state = JSON.parse(fs.readFileSync(this.statePath, 'utf8'));
    if (state.schema !== SCHEMA || !Array.isArray(state.nodes) || !Array.isArray(state.links) || !Number.isInteger(state.revision)) {
      throw new Error('nodlink_state_schema_invalid; refusing to overwrite');
    }
    return state;
  }

  _write(state) {
    const temporary = this.statePath + '.' + process.pid + '.' + Date.now() + '.tmp';
    try {
      fs.writeFileSync(temporary, JSON.stringify(state, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
      fs.renameSync(temporary, this.statePath);
    } finally {
      try { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); } catch {}
    }
  }

  snapshot() {
    return this._withLock(state => state);
  }

  setValve(linkId, end, valve, open) {
    if (typeof linkId !== 'string' || !linkId || !['a', 'b'].includes(end) ||
        !['ingress', 'egress'].includes(valve) || typeof open !== 'boolean') {
      throw new TypeError('linkId, end a|b, valve ingress|egress, and boolean open are required');
    }
    return this._withLock(state => {
      const link = state.links.find(item => item.id === linkId);
      if (!link) throw new Error('nodlink_not_found: ' + linkId);
      link.valves[end][valve] = open;
      state.updatedAt = new Date().toISOString();
      state.__write = true;
      return state;
    });
  }

  canFlow(link, from, to) {
    if (from === link.from && to === link.to) return link.valves.a.egress && link.valves.b.ingress;
    if (from === link.to && to === link.from) return link.valves.b.egress && link.valves.a.ingress;
    return false;
  }

  route(from, to, options = {}) {
    if (typeof from !== 'string' || typeof to !== 'string') throw new TypeError('from and to are required node IDs');
    const state = this.snapshot();
    const nodeIds = new Set(state.nodes.map(node => node.id));
    if (!nodeIds.has(from) || !nodeIds.has(to)) throw new Error('nodlink_route_endpoint_unknown');
    if (from === to) return { schema: 'heavenzfire.nodlink-route.v1', mode: 'LOCAL', from, to, nodes: [from], links: [], hops: 0 };
    const maxHops = options.maxHops ?? Math.min(64, state.nodes.length);
    if (!Number.isInteger(maxHops) || maxHops < 1 || maxHops > 64) throw new RangeError('maxHops must be 1..64');
    const queue = [{ node: from, nodes: [from], links: [] }];
    const visited = new Set([from]);
    while (queue.length) {
      const current = queue.shift();
      if (current.links.length >= maxHops) continue;
      const adjacent = [];
      for (const link of state.links) {
        if (this.canFlow(link, current.node, link.from === current.node ? link.to : link.from)) {
          const next = link.from === current.node ? link.to : link.from;
          if (!visited.has(next)) adjacent.push({ next, link });
        }
      }
      adjacent.sort((a, b) => a.link.lane.localeCompare(b.link.lane) || a.next.localeCompare(b.next) || a.link.id.localeCompare(b.link.id));
      for (const item of adjacent) {
        if (item.next === to) {
          return { schema: 'heavenzfire.nodlink-route.v1', mode: 'BRAIDED_OPEN_PATH',
            from, to, nodes: [...current.nodes, item.next], links: [...current.links, item.link.id],
            lanes: [...current.links.map(id => state.links.find(link => link.id === id).lane), item.link.lane],
            hops: current.links.length + 1 };
        }
        visited.add(item.next);
        queue.push({ node: item.next, nodes: [...current.nodes, item.next], links: [...current.links, item.link.id] });
      }
    }
    return { schema: 'heavenzfire.nodlink-route.v1', mode: 'BLOCKED', from, to, nodes: [], links: [], hops: null };
  }

  planRoleDag(roles) {
    const state = this.snapshot();
    const roleIndex = new Map(roles.map((role, index) => [role.id, index]));
    const routes = [];
    const blocked = [];
    for (const role of roles) {
      for (let depIndex = 0; depIndex < role.dependsOn.length; depIndex++) {
        const dependency = role.dependsOn[depIndex];
        const candidates = state.links.filter(link => link.kind === 'role-dependency' && link.from === dependency && link.to === role.id);
        const phase = RODIN_DOUBLING_LOOP[(roleIndex.get(role.id) + depIndex) % RODIN_DOUBLING_LOOP.length];
        const preferred = (phase + roleIndex.get(role.id) + depIndex) % BRAID_LANES.length;
        const order = [...candidates].sort((a, b) => {
          const ai = BRAID_LANES.indexOf(a.lane), bi = BRAID_LANES.indexOf(b.lane);
          const ar = (ai - preferred + BRAID_LANES.length) % BRAID_LANES.length;
          const br = (bi - preferred + BRAID_LANES.length) % BRAID_LANES.length;
          return ar - br || a.id.localeCompare(b.id);
        });
        const selected = order.find(link => this.canFlow(link, dependency, role.id));
        if (!selected) blocked.push({ from: dependency, to: role.id, availableLanes: candidates.map(link => link.lane).sort() });
        else routes.push({ from: dependency, to: role.id, linkId: selected.id, lane: selected.lane, phase });
      }
    }
    return {
      schema: 'heavenzfire.role-braid-plan.v1',
      mode: blocked.length ? 'BLOCKED' : 'BRAIDED_ROLE_DAG',
      ok: blocked.length === 0,
      roleCount: roles.length,
      dependencyCount: routes.length + blocked.length,
      routes,
      blocked,
      rodinPhaseSequence: RODIN_DOUBLING_LOOP
    };
  }

  rodinPlan(options = {}) {
    return {
      schema: 'heavenzfire.vortex-pipeline-plan.v1',
      mode: 'DISCRETE_TOPOLOGY_PLAN',
      doubling: rodinDoublingCycle(options.seed ?? 1, options.steps ?? 6),
      quadrupling: quadruplingCircuit(options.seed ?? 1),
      winding: toroidalWinding({ crossSection: options.crossSection ?? 12, toroidalTurns: options.toroidalTurns ?? 5 }),
      braidLanes: [...BRAID_LANES],
      limitations: ['All paths and node links are software routing structures.',
        'No claim of physical vortex energy, free energy, or quantum-field behavior is made.']
    };
  }
}

module.exports = {
  SCHEMA, BRAID_LANES, RODIN_DOUBLING_LOOP, digitalRoot9, rodinDoublingCycle,
  quadruplingCircuit, toroidalWinding, createRoleTopology, NodlinkNetwork
};
