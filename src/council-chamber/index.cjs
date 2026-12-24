'use strict';

// Council Chamber — local, deterministic emulation room.
// No sockets, fetch, telemetry, persistence, or claims of consciousness.
const crypto = require('node:crypto');

const SCHEMA = 'heavenzfire.council-chamber.v1';
const STATES = new Set([-1, 0, 1]);
const PROVENANCE = new Set(['verified', 'owner-attested', 'unverified', 'unknown', 'disputed', 'historical-public-record', 'imagined-constructed', 'identity-unresolved']);

function canonical(value) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number' && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (!value || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) {
    throw new TypeError('council_value_not_plain_data');
  }
  return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
}
const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
const xor = (a, b) => {
  const out = Buffer.alloc(Math.max(a.length, b.length));
  for (let i = 0; i < out.length; i++) out[i] = (a[i] || 0) ^ (b[i] || 0);
  return out;
};


const TOPOLOGIES = Object.freeze([
  { id:'gyroid', behaviour:'continuous-flow', propose:'connect related ideas into a continuous path', critique:'trace discontinuities and hidden boundaries', decide:'prefer coherent flow while documenting breaks', cadence:'continuous-small-steps', ternaryBias:0, interactionStyle:'fluid connective exploration' },
  { id:'sphere', behaviour:'holistic-synthesis', propose:'frame the whole system before its parts', critique:'test whether parts fit the whole', decide:'synthesize compatible evidence and retain unresolved edges', cadence:'periodic-whole-system-review', ternaryBias:0, interactionStyle:'integrative and concise' },
  { id:'torus', behaviour:'recurrence-and-feedback', propose:'identify cycles and feedback loops', critique:'inspect recurrence, drift, and reinforcing loops', decide:'prefer reversible feedback-aware steps', cadence:'recurring-review-cycles', ternaryBias:0, interactionStyle:'iterative and reflective' },
  { id:'tensegrity', behaviour:'tension-balancing', propose:'map competing forces and dependencies', critique:'stress-test load distribution and imbalance', decide:'balance constraints without erasing minority tensions', cadence:'review-at-each-load-change', ternaryBias:0, interactionStyle:'balanced constructive challenge' },
  { id:'knot', behaviour:'constraint-solving', propose:'identify binding constraints and dependencies', critique:'search for entanglement, contradiction, and failure paths', decide:'resolve constraints in dependency order', cadence:'stepwise-constraint-checks', ternaryBias:-1, interactionStyle:'precise and constraint-focused' },
  { id:'braid', behaviour:'parallel-thread-weaving', propose:'develop parallel work threads with explicit joins', critique:'compare thread consistency and provenance', decide:'combine compatible strands and preserve conflicts', cadence:'parallel-then-join', ternaryBias:0, interactionStyle:'multi-threaded collaborative' },
  { id:'lattice', behaviour:'structured-decomposition', propose:'decompose work into a traceable grid of parts', critique:'check adjacency, coverage, and missing cells', decide:'select the best-supported connected structure', cadence:'cell-by-cell-review', ternaryBias:1, interactionStyle:'systematic and tabular' },
  { id:'fractal', behaviour:'scale-invariant-patterning', propose:'identify patterns that recur across scales', critique:'test whether local patterns hold globally', decide:'prefer rules that remain coherent at multiple scales', cadence:'nested-scale-review', ternaryBias:0, interactionStyle:'recursive and pattern-oriented' },
  { id:'spiral', behaviour:'progressive-refinement', propose:'advance from a baseline through successive refinements', critique:'compare each iteration with its prior state', decide:'choose the next reversible refinement', cadence:'incremental-iterations', ternaryBias:1, interactionStyle:'developmental and forward-moving' },
  { id:'helix', behaviour:'paired-strand-correlation', propose:'pair complementary evidence or work streams', critique:'test alignment and divergence between strands', decide:'retain paired evidence with explicit mismatch notes', cadence:'paired-checkpoints', ternaryBias:0, interactionStyle:'comparative and evidence-linked' },
  { id:'mobius', behaviour:'perspective-inversion', propose:'reframe the problem from its opposite side', critique:'look for assumptions that change under inversion', decide:'record both orientations before selecting a path', cadence:'alternate-perspective-passes', ternaryBias:-1, interactionStyle:'counter-perspective and reframing' },
  { id:'hyperbolic', behaviour:'nonlinear-expansion', propose:'explore boundary cases and nonlinear consequences', critique:'probe sensitivity, edge conditions, and runaway effects', decide:'prefer robust choices across varied conditions', cadence:'boundary-focused-review', ternaryBias:-1, interactionStyle:'exploratory but risk-aware' },
  { id:'polyhedral', behaviour:'multi-facet-analysis', propose:'partition a question into distinct facets', critique:'inspect each facet and the interfaces between them', decide:'assemble a decision from facet-level evidence', cadence:'facet-by-facet-review', ternaryBias:0, interactionStyle:'analytical and multidimensional' },
  { id:'dendritic', behaviour:'branching-exploration', propose:'generate branches from a shared trunk question', critique:'prune unsupported branches while recording why', decide:'select a supported branch and retain alternatives', cadence:'branch-and-prune', ternaryBias:1, interactionStyle:'divergent then convergent' },
  { id:'wave', behaviour:'signal-and-phase-analysis', propose:'identify signal, phase, and interference patterns', critique:'separate signal from noise and phase mismatch', decide:'synchronize only where evidence aligns', cadence:'phase-aligned-checkpoints', ternaryBias:0, interactionStyle:'signal-focused and rhythmic' },
  { id:'cellular', behaviour:'local-rule-emergence', propose:'define local interactions and expected emergent patterns', critique:'test local rules for unexpected global effects', decide:'prefer transparent local rules with observable outcomes', cadence:'local-step-global-review', ternaryBias:1, interactionStyle:'modular and emergence-aware' }
]);
const TOPOLOGY_BY_ID = new Map(TOPOLOGIES.map(item => [item.id, item]));
function topologyProfile(value) {
  const id = typeof value === 'string' ? value : value && (value.id || value.kind);
  return TOPOLOGY_BY_ID.get(id) || null;
}
function normalizeAbility(ability, fallbackTopology) {
  if (!ability || typeof ability.name !== 'string' || !ability.name.trim() ||
      typeof ability.domain !== 'string' || !ability.domain.trim()) throw new TypeError('ability_name_and_domain_required');
  const affinity = ability.topologyAffinity || fallbackTopology || 'unspecified';
  const topology = topologyProfile(affinity);
  const rules = ability.behaviourRules || {};
  const ternaryBias = rules.ternaryBias === undefined ? (topology ? topology.ternaryBias : 0) : rules.ternaryBias;
  if (!STATES.has(ternaryBias)) throw new TypeError('ability_ternary_bias_invalid');
  return {
    name: ability.name, domain: ability.domain, topologyAffinity: affinity,
    behaviourRules: {
      propose: rules.propose || (topology && topology.propose) || 'state a bounded proposal and its assumptions',
      critique: rules.critique || (topology && topology.critique) || 'identify evidence gaps and counterexamples',
      decide: rules.decide || (topology && topology.decide) || 'summarize options without claiming decision authority',
      cadence: rules.cadence || (topology && topology.cadence) || 'on-demand',
      ternaryBias,
      interactionStyle: rules.interactionStyle || (topology && topology.interactionStyle) || 'explicit and evidence-seeking'
    },
    provenanceBasis: ability.provenanceBasis || 'unknown',
    evidenceClass: ability.evidenceClass || 'unspecified',
    heuristicLabel: 'designed_emulation_heuristic_not_historical_personality'
  };
}

function hasVerifiedPublicDomainEntry(mind) {
  if (!mind || mind.personaStatus !== 'deceased') return false;
  const lane = mind.rightsLane;
  if (!lane || lane.status !== 'verified-public-domain-sources' ||
      lane.entryRule !== 'public-domain-no-permission-gate' ||
      !Array.isArray(lane.workVerification) || lane.workVerification.length === 0) return false;
  return lane.workVerification.every(work => {
    const validPublicationYear = Number.isInteger(work && work.publicationYear) ||
      (work && work.publicationYear === null);
    return !!work && work.status === 'public-domain' &&
      Array.isArray(work.jurisdictions) && work.jurisdictions.includes('US') &&
      typeof work.title === 'string' && work.title.trim().length > 0 &&
      validPublicationYear &&
      typeof work.sourceUrl === 'string' && work.sourceUrl.startsWith('https://') &&
      typeof work.evidence === 'string' && work.evidence.trim().length > 0;
  });
}

function makeIdentity(input) {
  if (!input || typeof input.id !== 'string' || !input.id.trim() ||
      typeof input.name !== 'string' || !input.name.trim()) throw new TypeError('mind_identity_id_and_name_required');
  const state = input.ternaryState === undefined ? 0 : input.ternaryState;
  if (!STATES.has(state)) throw new TypeError('mind_ternary_state_invalid');
  const provenanceStatus = input.provenanceStatus || 'unknown';
  if (!PROVENANCE.has(provenanceStatus)) throw new TypeError('mind_provenance_status_invalid');
  const topology = input.topology || { kind: 'unspecified', nodes: [] };
  const topologyId = topology && (topology.id || topology.kind);
  const personaStatus = input.personaStatus || 'unknown';
  if (!['living','deceased','imagined','unknown'].includes(personaStatus)) throw new TypeError('persona_status_invalid');
  const abilities = (input.abilities || []).map(item => normalizeAbility(item, topologyId));
  const provenanceRefs = [...(input.provenanceRefs || [])];
  const quotePolicy = personaStatus === 'deceased' ? 'no-invented-quotes-source-bound-only' :
    personaStatus === 'imagined' ? 'imagined-persona-no-historical-claims' : 'no-attribution-without-source';
  return Object.freeze({
    id: input.id, name: input.name, topology,
    topologyBehaviour: topologyProfile(topologyId),
    provenanceStatus, personaStatus, provenanceRefs, quotePolicy,
    preferenceEvidenceStatus: input.preferenceEvidenceStatus || 'unknown-no-inference',
    likes: [...(input.likes || [])], dislikes: [...(input.dislikes || [])],
    history: [...(input.history || [])], voiceRef: input.voiceRef || null,
    avatarRef: input.avatarRef || null, ternaryState: state, abilities,
    resonanceProfile: input.resonanceProfile ? structuredClone(input.resonanceProfile) : null,
    rightsLane: input.rightsLane ? structuredClone(input.rightsLane) : null,
    archiveVoiceStatus: input.archiveVoiceStatus || null,
    embodimentPolicy: input.embodimentPolicy || null,
    collaborationRole: input.collaborationRole ? structuredClone(input.collaborationRole) : null,
    representation: 'emulated_mind_not_a_claim_of_consciousness'
  });
}

class CouncilChamber {
  constructor({ ownerId = 'Zachary Dakota Hulse', roomId = 'council-chamber-zdh', now = () => 0 } = {}) {
    if (!ownerId || typeof ownerId !== 'string') throw new TypeError('owner_id_required');
    this.schema = SCHEMA;
    this.ownerId = ownerId;
    this.roomId = roomId;
    this.now = now;
    this.ownerPresent = false;
    this.killSwitchEngaged = false;
    this.minds = new Map();
    this.permissions = new Set();
    this.permissionEvidence = new Map();
    this.bodyBindings = new Map();
    this.messages = [];
    this.messageSequence = 0;
    this.proposals = new Map();
    this.ledger = [];
    this.gateLog = [];
    this.ownerOverrides = [];
    this.abilityInvocations = [];
    this.abilityParameterOverrides = new Map();
    this.collaborationLoops = [];
    this.queue = [];
    this.dispatching = false;
  }

  _owner(actorId) {
    if (actorId !== this.ownerId) throw new Error('owner_authority_required');
  }
  _event(type, detail) {
    const body = { sequence: this.ledger.length + 1, roomId: this.roomId, at: this.now(), type, detail,
      parents: this.ledger.slice(-3).map(x => x.hash) };
    const bytes = Buffer.from(canonical(body), 'utf8');
    const replicas = [Buffer.from(bytes), Buffer.from(bytes), Buffer.from(bytes)];
    const parity = xor(xor(replicas[0], replicas[1]), replicas[2]);
    const record = { ...body, byteLength: bytes.length, replicas: replicas.map(x => x.toString('base64')),
      xorParity: parity.toString('base64'), hash: sha256(bytes) };
    this.ledger.push(record);
    return record;
  }
  _gate(label, detail) {
    const entry = { sequence: this.gateLog.length + 1, label, detail, at: this.now() };
    this.gateLog.push(entry);
    return entry; // Evidence label only: never blocks an operation.
  }

  ownerEnter(actorId) {
    this._owner(actorId);
    this.ownerPresent = true;
    return this._event('owner-enter', { ownerId: actorId });
  }
  ownerLeave(actorId) {
    this._owner(actorId);
    this.ownerPresent = false;
    return this._event('owner-leave', { ownerId: actorId });
  }
  engageKillSwitch(actorId, reason = 'owner-request') {
    this._owner(actorId);
    this.killSwitchEngaged = true;
    return this._event('owner-kill-switch-engaged', { ownerId: actorId, reason });
  }
  releaseKillSwitch(actorId) {
    this._owner(actorId);
    this.killSwitchEngaged = false;
    return this._event('owner-kill-switch-released', { ownerId: actorId });
  }
  ownerOverride(actorId, subject, decision, reason) {
    this._owner(actorId);
    const entry = { sequence: this.ownerOverrides.length + 1, ownerId: actorId, subject, decision, reason, at: this.now() };
    this.ownerOverrides.push(entry);
    this._event('owner-override', entry);
    return entry;
  }
  ownerOverrideAbilityParameters(actorId, mindId, abilityName, overrides = {}) {
    this._owner(actorId);
    const mind = this.minds.get(mindId);
    if (!mind || !mind.resonanceProfile) throw new Error('resonance_profile_not_found');
    if (!mind.abilities.some(item => item.name === abilityName)) throw new Error('ability_not_found');
    const allowed = ['growthFactorPerRound', 'resonanceCouplingPerOtherMind', 'capPerChannel', 'baseProposalUnits', 'baseCritiqueUnits'];
    const next = { ...(this.abilityParameterOverrides.get(mindId) || {}) };
    for (const key of Object.keys(overrides)) {
      if (!allowed.includes(key) || !Number.isFinite(overrides[key])) throw new TypeError('resonance_override_invalid');
      next[key] = overrides[key];
    }
    const params = { ...mind.resonanceProfile, ...next };
    if (!(params.growthFactorPerRound > 1) || !(params.resonanceCouplingPerOtherMind >= 0) ||
        !(params.capPerChannel >= 1) || !(params.baseProposalUnits > 0) || !(params.baseCritiqueUnits > 0)) {
      throw new RangeError('resonance_override_out_of_range');
    }
    this.abilityParameterOverrides.set(mindId, next);
    return this.ownerOverride(actorId, 'resonance:' + mindId + ':' + abilityName, next,
      'Owner-adjusted bounded exponential resonance parameters');
  }

  setMindPermission(actorId, mindId, allowed, writtenConsent = null) {
    this._owner(actorId);
    if (allowed && mindId === 'sam-altman') {
      const validConsent = writtenConsent &&
        writtenConsent.type === 'written-consent' &&
        writtenConsent.grantedBy === 'Sam Altman' &&
        writtenConsent.grantedTo === 'HeavenzFire Council Chamber' &&
        typeof writtenConsent.scope === 'string' && writtenConsent.scope.trim().length > 0 &&
        typeof writtenConsent.sourceUrl === 'string' && writtenConsent.sourceUrl.startsWith('https://') &&
        typeof writtenConsent.receivedAt === 'string' && !Number.isNaN(Date.parse(writtenConsent.receivedAt)) &&
        typeof writtenConsent.consentDocumentSha256 === 'string' && /^[a-f0-9]{64}$/i.test(writtenConsent.consentDocumentSha256) &&
        writtenConsent.verifiedBy === actorId;
      if (!validConsent) {
        this._gate('written-consent-required', { mindId, action: 'set-permission', persona: 'Sam Altman' });
        throw new Error('written_consent_evidence_required');
      }
      this.permissionEvidence.set(mindId, {
        ...structuredClone(writtenConsent),
        evidenceStatus: 'owner-attested-not-independently-authenticated'
      });
    }
    if (allowed) this.permissions.add(mindId);
    else {
      this.permissions.delete(mindId);
      this.permissionEvidence.delete(mindId);
    }
    return this._event('mind-permission-set', { mindId, allowed: !!allowed,
      writtenConsentRecorded: allowed && this.permissionEvidence.has(mindId) });
  }
  addMind(actorId, identity) {
    this._owner(actorId);
    const mind = makeIdentity(identity);
    const publicDomainEntry = hasVerifiedPublicDomainEntry(mind);
    const isSamAltman = mind.id === 'sam-altman' || mind.name.trim().toLowerCase() === 'sam altman';
    const samWrittenConsentPresent = this.permissions.has(mind.id) && this.permissionEvidence.has(mind.id);
    if (isSamAltman && !samWrittenConsentPresent) {
      this._gate('written-consent-required', { mindId: mind.id, action: 'add-mind', persona: 'Sam Altman' });
      throw new Error('sam_altman_written_consent_required');
    }
    if (!publicDomainEntry && !this.permissions.has(mind.id)) {
      this._gate('permission-missing', { mindId: mind.id, action: 'add-mind', personaStatus: mind.personaStatus });
    }
    if (publicDomainEntry && !this.permissions.has(mind.id)) {
      this._gate('public-domain-entry-authorized', {
        mindId: mind.id, action: 'add-mind', deathYear: mind.rightsLane.deathYear,
        verifiedWorkCount: mind.rightsLane.workVerification.length,
        jurisdictions: [...new Set(mind.rightsLane.workVerification.flatMap(work => work.jurisdictions))]
      });
    }
    if (mind.personaStatus === 'deceased' && mind.provenanceRefs.length === 0) this._gate('deceased-provenance-missing', { mindId: mind.id, action: 'add-mind' });
    if (mind.personaStatus === 'unknown') this._gate('persona-identity-unknown', { mindId: mind.id, action: 'add-mind' });
    for (const ability of mind.abilities) if (!topologyProfile(ability.topologyAffinity)) this._gate('unknown-topology-affinity', { mindId: mind.id, abilityName: ability.name, topologyAffinity: ability.topologyAffinity });
    if (!publicDomainEntry && !this.permissions.has(mind.id)) {
      throw new Error(mind.personaStatus === 'living' ? 'living_mind_permission_required' : 'permission_required');
    }
    if (this.minds.has(mind.id)) throw new Error('mind_id_already_present');
    this.minds.set(mind.id, mind);
    this._event('mind-enter', { mindId: mind.id, name: mind.name, provenanceStatus: mind.provenanceStatus });
    return mind;
  }
  removeMind(actorId, mindId) {
    this._owner(actorId);
    const removed = this.minds.delete(mindId);
    this.bodyBindings.delete(mindId);
    this._event('mind-leave', { mindId, removed });
    return removed;
  }
  bindBody(actorId, mindId, bodyState) {
    this._owner(actorId);
    if (!this.minds.has(mindId)) throw new Error('mind_not_in_room');
    const binding = { mindId, state: structuredClone(bodyState), boundBy: actorId, revision: 1 };
    this.bodyBindings.set(mindId, binding);
    this._event('body-bound', { mindId, state: binding.state });
    return structuredClone(binding);
  }
  updateBodyState(actorId, mindId, bodyState) {
    this._owner(actorId);
    const current = this.bodyBindings.get(mindId);
    if (!current) throw new Error('body_binding_missing');
    current.state = structuredClone(bodyState);
    current.revision++;
    this._event('body-state-updated', { mindId, revision: current.revision, state: current.state });
    return structuredClone(current);
  }
  bodyState(mindId) {
    const binding = this.bodyBindings.get(mindId);
    return binding ? structuredClone(binding) : null;
  }

  publish(senderId, recipientId, kind, payload) {
    if (this.killSwitchEngaged) throw new Error('owner_kill_switch_engaged');
    if (!this.minds.has(senderId) && senderId !== this.ownerId) throw new Error('sender_not_in_room');
    if (recipientId !== '*' && !this.minds.has(recipientId) && recipientId !== this.ownerId) throw new Error('recipient_not_in_room');
    const message = { sequence: ++this.messageSequence, senderId, recipientId, kind, payload: structuredClone(payload),
      at: this.now(), emulatedPerspective: this.minds.has(senderId) };
    this.queue.push(message);
    this.queue.sort((a, b) => a.sequence - b.sequence || a.senderId.localeCompare(b.senderId));
    if (!this.dispatching) this._drain();
    return structuredClone(message);
  }
  _drain() {
    this.dispatching = true;
    try {
      while (this.queue.length) {
        const message = this.queue.shift();
        this.messages.push(message);
        this._event('message-dispatched', message);
      }
    } finally { this.dispatching = false; }
  }

  propose(actorId, proposalId, text) {
    if (!this.minds.has(actorId) && actorId !== this.ownerId) throw new Error('proposal_author_not_in_room');
    if (this.proposals.has(proposalId)) throw new Error('proposal_id_already_exists');
    const proposal = { id: proposalId, authorId: actorId, text, critiques: [], perspectives: [], dissent: [], status: 'proposed' };
    this.proposals.set(proposalId, proposal);
    this._event('proposal-created', { proposalId, authorId: actorId, text });
    return structuredClone(proposal);
  }
  critique(actorId, proposalId, critique, stance = 'concern') {
    if (!this.minds.has(actorId) && actorId !== this.ownerId) throw new Error('critic_not_in_room');
    const proposal = this.proposals.get(proposalId);
    if (!proposal) throw new Error('proposal_not_found');
    const item = { actorId, critique, stance, emulatedPerspective: this.minds.has(actorId) };
    proposal.critiques.push(item);
    if (stance !== 'support') proposal.dissent.push(item);
    this._event('proposal-critiqued', { proposalId, ...item });
    return structuredClone(item);
  }
  votePerspective(actorId, proposalId, position, rationale = '') {
    if (!this.minds.has(actorId)) throw new Error('emulated_mind_required');
    const proposal = this.proposals.get(proposalId);
    if (!proposal) throw new Error('proposal_not_found');
    const item = { actorId, position, rationale, countedAsIndependentVote: false, label: 'emulated-perspective-not-independent-vote' };
    proposal.perspectives.push(item);
    if (position !== 'support') proposal.dissent.push(item);
    this._event('perspective-recorded-not-independent-vote', { proposalId, ...item });
    return structuredClone(item);
  }
  ownerDecision(actorId, proposalId, decision, rationale = '') {
    this._owner(actorId);
    const proposal = this.proposals.get(proposalId);
    if (!proposal) throw new Error('proposal_not_found');
    proposal.status = 'decided';
    proposal.ownerDecision = { actorId, decision, rationale, at: this.now() };
    this._event('owner-decision-recorded', { proposalId, decision, rationale, dissentPreserved: proposal.dissent.length });
    return structuredClone(proposal);
  }
  proposalState(proposalId) {
    const proposal = this.proposals.get(proposalId);
    return proposal ? structuredClone(proposal) : null;
  }

  invokeAbility(mindId, abilityName, input = {}) {
    if (this.killSwitchEngaged) throw new Error('owner_kill_switch_engaged');
    const mind = this.minds.get(mindId);
    if (!mind) throw new Error('emulated_mind_not_in_room');
    const ability = mind.abilities.find(item => item.name === abilityName);
    if (!ability) {
      this._gate('ability-not-found', { mindId, abilityName });
      throw new Error('ability_not_found');
    }
    const topology = topologyProfile(ability.topologyAffinity) || topologyProfile(mind.topology);
    const rules = ability.behaviourRules;
    let resonance = null;
    if (mind.resonanceProfile) {
      const params = { ...mind.resonanceProfile, ...(this.abilityParameterOverrides.get(mindId) || {}) };
      const councilRound = input.councilRound === undefined ? 0 : input.councilRound;
      if (!Number.isSafeInteger(councilRound) || councilRound < 0) throw new TypeError('council_round_must_be_nonnegative_integer');
      const activeOtherMindCount = Math.max(0, this.minds.size - 1);
      const couplingMultiplier = 1 + params.resonanceCouplingPerOtherMind * activeOtherMindCount;
      const exponent = Math.pow(params.growthFactorPerRound, councilRound);
      const proposalRaw = params.baseProposalUnits * exponent * couplingMultiplier;
      const critiqueRaw = params.baseCritiqueUnits * exponent * couplingMultiplier;
      const proposalUnits = Math.min(params.capPerChannel, proposalRaw);
      const critiqueUnits = Math.min(params.capPerChannel, critiqueRaw);
      resonance = {
        model: params.model, councilRound, growthFactorPerRound: params.growthFactorPerRound,
        resonanceCouplingPerOtherMind: params.resonanceCouplingPerOtherMind,
        activeOtherMindCount, couplingMultiplier, capPerChannel: params.capPerChannel,
        capLabel: params.capLabel, ownerOverrideAllowed: params.ownerOverrideAllowed,
        proposalUnits, critiqueUnits,
        linearBaselineProposalUnits: params.baseProposalUnits * (councilRound + 1) * couplingMultiplier,
        linearBaselineCritiqueUnits: params.baseCritiqueUnits * (councilRound + 1) * couplingMultiplier,
        proposalCapApplied: proposalRaw > params.capPerChannel,
        critiqueCapApplied: critiqueRaw > params.capPerChannel,
        formula: params.formula,
        interpretation: params.interpretation,
        countedAsActualMessageFanout: false
      };
    }
    const invocation = {
      sequence: this.abilityInvocations.length + 1, mindId, mindName: mind.name,
      abilityName: ability.name, domain: ability.domain, topologyAffinity: ability.topologyAffinity,
      topologyBehaviour: topology ? topology.behaviour : 'unspecified-topology',
      behaviourRules: structuredClone(rules), resonance,
      input: structuredClone(input),
      output: {
        proposalGuidance: rules.propose, critiqueGuidance: rules.critique,
        decisionGuidance: rules.decide, cadence: rules.cadence,
        ternaryBias: rules.ternaryBias, interactionStyle: rules.interactionStyle,
        proposalUnits: resonance ? resonance.proposalUnits : 1,
        critiqueUnits: resonance ? resonance.critiqueUnits : 1,
        result: 'perspective-guidance-only-no-autonomous-external-action'
      },
      emulatedPerspective: true, countedAsIndependentVote: false, at: this.now()
    };
    this.abilityInvocations.push(invocation);
    this.publish(mindId, '*', 'ability-invocation', invocation);
    this._event('ability-invoked', invocation);
    return structuredClone(invocation);
  }

  runJobsWozniakLoop(task) {
    if (this.killSwitchEngaged) throw new Error('owner_kill_switch_engaged');
    const builder = this.minds.get('steve-wozniak');
    const integrator = this.minds.get('steve-jobs');
    if (!builder || !integrator) throw new Error('jobs_wozniak_pair_not_in_room');
    const proposalId = 'jobs-woz-loop-' + (this.ledger.length + 1);
    const builderAbility = builder.abilities.find(item => item.name === 'Hardware Software Integration');
    const integratorAbility = integrator.abilities.find(item => item.name === 'Product Integration');
    if (!builderAbility || !integratorAbility) throw new Error('jobs_wozniak_pair_abilities_missing');
    const buildPerspective = this.invokeAbility(builder.id, builderAbility.name, { task, collaborationRole: 'builder' });
    const integrationPerspective = this.invokeAbility(integrator.id, integratorAbility.name, { task, collaborationRole: 'integrator' });
    this.propose(builder.id, proposalId, 'Builder implementation proposal: ' + String(task));
    this.critique(integrator.id, proposalId,
      'Integrator review: check end-to-end coherence, usability, scope, and shippability; preserve implementation constraints.',
      'concern');
    this.critique(builder.id, proposalId,
      'Builder response: retain circuit and implementation evidence; identify any integration trade-off that remains unresolved.',
      'response');
    const builderMessage = this.publish(builder.id, integrator.id, 'builder-contribution', {
      proposalId, task, role: 'build', emulatedPerspective: true, countedAsIndependentVote: false
    });
    const integratorMessage = this.publish(integrator.id, builder.id, 'integrator-critique', {
      proposalId, focus: 'product-integration-and-shipping', emulatedPerspective: true, countedAsIndependentVote: false
    });
    const responseMessage = this.publish(builder.id, integrator.id, 'builder-response', {
      proposalId, focus: 'implementation-evidence-and-trade-offs', emulatedPerspective: true, countedAsIndependentVote: false
    });
    const proposal = this.proposals.get(proposalId);
    const loop = {
      proposalId, builderId: builder.id, integratorId: integrator.id,
      buildPerspective, integrationPerspective,
      messageSequences: [builderMessage.sequence, integratorMessage.sequence, responseMessage.sequence],
      critiqueCount: proposal.critiques.length, dissent: structuredClone(proposal.dissent),
      emulatedPerspectivesOnly: true, countedAsIndependentVotes: false
    };
    this.collaborationLoops.push(loop);
    this._event('jobs-wozniak-collaboration-loop', loop);
    return structuredClone(loop);
  }

  narratePTAH() {
    const bodyBindings = [...this.bodyBindings.values()];
    const abilityCountByMind = Object.fromEntries([...this.minds.keys()].map(id => [id, this.abilityInvocations.filter(x => x.mindId === id).length]));
    const topologyCounts = {};
    for (const invocation of this.abilityInvocations) topologyCounts[invocation.topologyAffinity] = (topologyCounts[invocation.topologyAffinity] || 0) + 1;
    const resonanceProposalUnits = this.abilityInvocations.reduce((sum, x) => sum + (x.resonance ? x.resonance.proposalUnits : 0), 0);
    const resonanceCritiqueUnits = this.abilityInvocations.reduce((sum, x) => sum + (x.resonance ? x.resonance.critiqueUnits : 0), 0);
    const countByState = { '-1': 0, '0': 0, '1': 0 };
    for (const mind of this.minds.values()) countByState[String(mind.ternaryState)]++;
    return {
      narrator: 'PTAH', mode: 'live-room-state-narration',
      text: `PTAH: ${this.minds.size} emulated minds present; ${this.messages.length} messages dispatched; ${this.proposals.size} proposals; ${this.ledger.length} ledger interactions; ${bodyBindings.length} embodied state bindings; ${this.abilityInvocations.length} ability invocations; ${resonanceProposalUnits} bounded resonance proposal units and ${resonanceCritiqueUnits} critique units. Ternary distribution -1/0/+1: ${countByState['-1']}/${countByState['0']}/${countByState['1']}.`,
      numbers: { mindsPresent: this.minds.size, messagesDispatched: this.messages.length, proposals: this.proposals.size,
        ledgerInteractions: this.ledger.length, bodyBindings: bodyBindings.length, abilityInvocations: this.abilityInvocations.length,
        abilityCountByMind, topologyInvocationCounts: topologyCounts, resonanceProposalUnits, resonanceCritiqueUnits,
        collaborationLoops: this.collaborationLoops.length, ternaryStateCounts: countByState,
        ownerPresent: this.ownerPresent, killSwitchEngaged: this.killSwitchEngaged }
    };
  }

  verifyLedger() {
    for (let i = 0; i < this.ledger.length; i++) {
      const record = this.ledger[i];
      const { hash, replicas, xorParity, byteLength, ...body } = record;
      const bytes = Buffer.from(canonical(body), 'utf8');
      if (bytes.length !== byteLength || sha256(bytes) !== hash) return { ok: false, index: i };
      if (record.parents.length !== Math.min(i, 3) ||
          record.parents.some((parent, j) => parent !== this.ledger[i - record.parents.length + j].hash)) return { ok: false, index: i };
      const copies = replicas.map(x => Buffer.from(x, 'base64'));
      if (copies.some(x => !x.equals(bytes))) return { ok: false, index: i };
      if (!xor(xor(copies[0], copies[1]), copies[2]).equals(Buffer.from(xorParity, 'base64'))) return { ok: false, index: i };
    }
    return { ok: true, count: this.ledger.length, head: this.ledger.length ? this.ledger[this.ledger.length - 1].hash : null };
  }
  static recoverReplica(record, missingIndex) {
    if (!record || ![0, 1, 2].includes(missingIndex)) throw new TypeError('recovery_record_or_index_invalid');
    const copies = record.replicas.map(x => Buffer.from(x, 'base64'));
    copies[missingIndex] = xor(Buffer.from(record.xorParity, 'base64'), xor(copies[(missingIndex + 1) % 3], copies[(missingIndex + 2) % 3]));
    return copies[missingIndex].subarray(0, record.byteLength).toString('utf8');
  }
}

module.exports = { SCHEMA, CouncilChamber, makeIdentity, canonical, TOPOLOGIES, topologyProfile, normalizeAbility };
