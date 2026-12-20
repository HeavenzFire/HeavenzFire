'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { CouncilChamber, makeIdentity, TOPOLOGIES, topologyProfile } = require('../src/council-chamber/index.cjs');
const { SEED_PERSONAS, seedPersona } = require('../src/council-chamber/personas.cjs');

const OWNER = 'Zachary Dakota Hulse';
let clock = 10;
function room() { return new CouncilChamber({ ownerId: OWNER, now: () => ++clock }); }
function identity(id, extra = {}) {
  return { id, name: id, topology: { kind: 'braid', nodes: [id] }, provenanceStatus: 'owner-attested',
    likes: ['careful reasoning'], dislikes: ['fabricated certainty'], history: ['created for test'],
    voiceRef: null, avatarRef: null, ternaryState: 0, ...extra };
}

test('identity package retains provenance, preferences, topology and ternary state', () => {
  const mind = makeIdentity(identity('ptah', { ternaryState: -1 }));
  assert.equal(mind.ternaryState, -1);
  assert.deepEqual(mind.likes, ['careful reasoning']);
  assert.equal(mind.representation, 'emulated_mind_not_a_claim_of_consciousness');
});
test('identity rejects invalid ternary state', () => assert.throws(() => makeIdentity(identity('bad', { ternaryState: 2 }))));
test('living mind entry requires owner-granted permission', () => {
  const r = room();
  assert.throws(() => r.addMind(OWNER, identity('mind-a')), /permission_required/);
  r.setMindPermission(OWNER, 'mind-a', true);
  assert.equal(r.addMind(OWNER, identity('mind-a')).id, 'mind-a');
});
test('owner-only room controls reject other actors', () => {
  const r = room();
  assert.throws(() => r.ownerEnter('intruder'), /owner_authority_required/);
  assert.throws(() => r.engageKillSwitch('intruder'), /owner_authority_required/);
});
test('owner can enter and leave the room', () => {
  const r = room();
  r.ownerEnter(OWNER); assert.equal(r.ownerPresent, true);
  r.ownerLeave(OWNER); assert.equal(r.ownerPresent, false);
});
test('owner-only kill switch pauses message dispatch and can be released', () => {
  const r = room();
  r.setMindPermission(OWNER, 'm', true); r.addMind(OWNER, identity('m'));
  r.engageKillSwitch(OWNER);
  assert.throws(() => r.publish('m', OWNER, 'note', {}), /kill_switch_engaged/);
  r.releaseKillSwitch(OWNER);
  assert.equal(r.publish('m', OWNER, 'note', {}).sequence, 1);
});
test('message bus preserves deterministic sequence order and logs each dispatch', () => {
  const r = room();
  r.setMindPermission(OWNER, 'a', true); r.addMind(OWNER, identity('a'));
  r.setMindPermission(OWNER, 'b', true); r.addMind(OWNER, identity('b'));
  r.publish('b', '*', 'note', { n: 1 }); r.publish('a', '*', 'note', { n: 2 });
  assert.deepEqual(r.messages.map(x => x.sequence), [1, 2]);
  assert.equal(r.verifyLedger().ok, true);
});
test('proposal critique and emulated perspectives preserve dissent without independent votes', () => {
  const r = room();
  r.setMindPermission(OWNER, 'm', true); r.addMind(OWNER, identity('m'));
  r.propose(OWNER, 'p1', 'Test proposal');
  r.critique('m', 'p1', 'Needs a recovery proof', 'concern');
  const perspective = r.votePerspective('m', 'p1', 'oppose', 'Evidence is incomplete');
  assert.equal(perspective.countedAsIndependentVote, false);
  assert.equal(r.proposalState('p1').dissent.length, 2);
  r.ownerDecision(OWNER, 'p1', 'defer', 'Preserve concerns');
  assert.equal(r.proposalState('p1').dissent.length, 2);
});
test('body binding follows an emulated mind and revisions are recorded', () => {
  const r = room();
  r.setMindPermission(OWNER, 'm', true); r.addMind(OWNER, identity('m'));
  r.bindBody(OWNER, 'm', { posture: 'seated', gesture: 'listening' });
  const updated = r.updateBodyState(OWNER, 'm', { posture: 'standing', gesture: 'speaking' });
  assert.equal(updated.revision, 2);
  assert.equal(r.bodyState('m').state.gesture, 'speaking');
});
test('PTAH narration derives its counts from current room state', () => {
  const r = room();
  r.setMindPermission(OWNER, 'm', true); r.addMind(OWNER, identity('m', { ternaryState: 1 }));
  r.bindBody(OWNER, 'm', { posture: 'seated' });
  const narration = r.narratePTAH();
  assert.equal(narration.numbers.mindsPresent, 1);
  assert.equal(narration.numbers.bodyBindings, 1);
  assert.equal(narration.numbers.ternaryStateCounts['1'], 1);
});
test('three-parent interaction ledger verifies and detects tampering', () => {
  const r = room();
  r.ownerEnter(OWNER); r.ownerLeave(OWNER); r.ownerEnter(OWNER); r.ownerLeave(OWNER);
  assert.equal(r.ledger[3].parents.length, 3);
  assert.equal(r.verifyLedger().ok, true);
  r.ledger[0].type = 'altered';
  assert.equal(r.verifyLedger().ok, false);
});
test('XOR parity reconstructs each exact replica', () => {
  const r = room(); r.ownerEnter(OWNER);
  const record = r.ledger[0];
  for (const missing of [0, 1, 2]) {
    const recovered = CouncilChamber.recoverReplica(record, missing);
    assert.equal(recovered, Buffer.from(record.replicas[0], 'base64').toString('utf8'));
  }
});
test('gates label and log evidence without blocking owner override', () => {
  const r = room();
  r._gate('review-needed', { topic: 'provenance' });
  assert.equal(r.gateLog.length, 1);
  const override = r.ownerOverride(OWNER, 'provenance', 'proceed-with-review', 'Human review accepted');
  assert.equal(override.ownerId, OWNER);
  assert.equal(r.ownerOverrides.length, 1);
});
test('removing a mind removes its body binding', () => {
  const r = room();
  r.setMindPermission(OWNER, 'm', true); r.addMind(OWNER, identity('m'));
  r.bindBody(OWNER, 'm', { posture: 'seated' });
  assert.equal(r.removeMind(OWNER, 'm'), true);
  assert.equal(r.bodyState('m'), null);
});

function addSeed(r, id) {
  const persona = seedPersona(id);
  r.setMindPermission(OWNER, persona.id, true);
  return r.addMind(OWNER, persona);
}

test('all sixteen topology profiles are defined with distinct behaviour rules', () => {
  assert.equal(TOPOLOGIES.length, 16);
  assert.equal(new Set(TOPOLOGIES.map(x => x.id)).size, 16);
  assert.equal(new Set(TOPOLOGIES.map(x => x.behaviour)).size, 16);
  for (const item of TOPOLOGIES) {
    assert.equal(topologyProfile(item.id).id, item.id);
    assert.ok(item.propose && item.critique && item.decide && item.cadence && item.interactionStyle);
    assert.ok([-1, 0, 1].includes(item.ternaryBias));
  }
});
test('seed personas include eighteen entries and Howard remains unresolved without inferred abilities', () => {
  assert.equal(SEED_PERSONAS.length, 19);
  const howard = seedPersona('howard-unresolved');
  assert.equal(howard.personaStatus, 'unknown');
  assert.equal(howard.provenanceStatus, 'identity-unresolved');
  assert.deepEqual(howard.abilities, []);
});
test('imagined persona is explicitly labeled and not presented as historical', () => {
  const mind = makeIdentity(seedPersona('sophia-imagined'));
  assert.equal(mind.personaStatus, 'imagined');
  assert.equal(mind.quotePolicy, 'imagined-persona-no-historical-claims');
  assert.equal(mind.provenanceStatus, 'imagined-constructed');
});
test('deceased persona carries source references and no-invented-quotes policy', () => {
  const mind = makeIdentity(seedPersona('ada-lovelace'));
  assert.equal(mind.personaStatus, 'deceased');
  assert.ok(mind.provenanceRefs.length > 0);
  assert.equal(mind.quotePolicy, 'no-invented-quotes-source-bound-only');
});
test('living persona remains permission-gated', () => {
  const r = room();
  const living = { id: 'living-test', name: 'Living test participant', personaStatus: 'living', provenanceStatus: 'owner-attested' };
  assert.throws(() => r.addMind(OWNER, living), /permission_required/);
  r.setMindPermission(OWNER, 'living-test', true);
  assert.equal(r.addMind(OWNER, living).personaStatus, 'living');
});
test('persona abilities include domain, topology affinity and six behaviour dimensions', () => {
  const mind = makeIdentity(seedPersona('nikola-tesla'));
  assert.ok(mind.abilities.length >= 2);
  for (const ability of mind.abilities) {
    assert.ok(ability.name && ability.domain && ability.topologyAffinity);
    assert.ok(ability.behaviourRules.propose && ability.behaviourRules.critique && ability.behaviourRules.decide);
    assert.ok(ability.behaviourRules.cadence && ability.behaviourRules.interactionStyle);
    assert.ok([-1, 0, 1].includes(ability.behaviourRules.ternaryBias));
  }
});
test('ability invocation publishes on the room bus and records ledger recovery evidence', () => {
  const r = room();
  addSeed(r, 'ada-lovelace');
  const before = r.ledger.length;
  const result = r.invokeAbility('ada-lovelace', 'Algorithmic Procedure Design', { task: 'decompose a calculation' });
  assert.equal(result.topologyAffinity, 'lattice');
  assert.equal(result.countedAsIndependentVote, false);
  assert.equal(r.messages.at(-1).kind, 'ability-invocation');
  assert.equal(r.abilityInvocations.length, 1);
  assert.ok(r.ledger.length >= before + 2);
  assert.equal(r.verifyLedger().ok, true);
});
test('ability invocation uses topology-derived rules when no custom rule overrides exist', () => {
  const r = room();
  r.setMindPermission(OWNER, 'sphere-mind', true);
  r.addMind(OWNER, { id: 'sphere-mind', name: 'Sphere Mind', topology: { kind: 'sphere' },
    abilities: [{ name: 'Synthesis', domain: 'systems synthesis', topologyAffinity: 'sphere' }] });
  const result = r.invokeAbility('sphere-mind', 'Synthesis');
  assert.equal(result.topologyBehaviour, 'holistic-synthesis');
  assert.equal(result.behaviourRules.propose, topologyProfile('sphere').propose);
});
test('ability invocation is stopped by the owner kill switch', () => {
  const r = room();
  addSeed(r, 'albert-einstein');
  r.engageKillSwitch(OWNER);
  assert.throws(() => r.invokeAbility('albert-einstein', 'Thought Experiment Construction'), /kill_switch_engaged/);
  assert.equal(r.abilityInvocations.length, 0);
});
test('PTAH narration reports live ability counts and topology usage', () => {
  const r = room();
  addSeed(r, 'marie-curie');
  r.invokeAbility('marie-curie', 'Experimental Measurement Discipline');
  r.invokeAbility('marie-curie', 'Evidence Chain Review');
  const narration = r.narratePTAH();
  assert.equal(narration.numbers.abilityInvocations, 2);
  assert.equal(narration.numbers.abilityCountByMind['marie-curie'], 2);
  assert.equal(narration.numbers.topologyInvocationCounts.helix, 1);
  assert.equal(narration.numbers.topologyInvocationCounts.lattice, 1);
  assert.match(narration.text, /2 ability invocations/);
});
test('ability definitions reject invalid ternary bias', () => {
  assert.throws(() => makeIdentity({ id: 'invalid-ability', name: 'Invalid Ability',
    abilities: [{ name: 'bad', domain: 'test', behaviourRules: { ternaryBias: 7 } }] }), /ability_ternary_bias_invalid/);
});
test('unknown persona provenance is logged without inventing identity or abilities', () => {
  const r = room();
  addSeed(r, 'howard-unresolved');
  assert.equal(r.minds.get('howard-unresolved').abilities.length, 0);
  assert.ok(r.gateLog.some(x => x.label === 'persona-identity-unknown'));
});
test('ability invocation preserves existing proposal dissent and is never an independent vote', () => {
  const r = room();
  addSeed(r, 'cleopatra-vii');
  r.propose(OWNER, 'p-ability', 'Evaluate a historical-source claim');
  r.critique('cleopatra-vii', 'p-ability', 'Ancient accounts are retrospective', 'concern');
  const dissentBefore = r.proposalState('p-ability').dissent.length;
  const result = r.invokeAbility('cleopatra-vii', 'Historical Source Comparison', { claim: 'test' });
  assert.equal(result.countedAsIndependentVote, false);
  assert.equal(r.proposalState('p-ability').dissent.length, dissentBefore);
});

test('seeded persona ability names are distinct across the seed catalogue', () => {
  const names = SEED_PERSONAS.flatMap(persona => persona.abilities.map(ability => ability.name));
  assert.equal(new Set(names).size, names.length);
  assert.ok(SEED_PERSONAS.filter(persona => persona.id !== 'howard-unresolved').every(persona => persona.abilities.length >= 2));
});

test('Tesla has eleven provenance-labeled engineering domains and exponential resonance metadata', () => {
  const tesla = seedPersona('nikola-tesla');
  assert.equal(tesla.abilities.length, 11);
  const domains = tesla.abilities.map(x => x.domain);
  for (const expected of ['alternating current', 'induction motors', 'polyphase', 'wireless transmission',
    'Q factor', 'high-voltage', 'Tesla coil', 'radio-frequency', 'bladeless turbine',
    'mechanical oscillation', 'energy and frequency']) {
    assert.ok(domains.some(domain => domain.toLowerCase().includes(expected.toLowerCase())), expected);
  }
  assert.ok(tesla.abilities.every(x => x.provenanceBasis && x.evidenceClass));
  assert.equal(tesla.resonanceProfile.growthFactorPerRound, 2);
  assert.equal(tesla.resonanceProfile.resonanceCouplingPerOtherMind, 0.25);
  assert.equal(tesla.resonanceProfile.capPerChannel, 64);
  assert.match(tesla.resonanceProfile.capLabel, /ASSUMPTION/);
});
test('Tesla rights lane records death date, expired historical patents, scoped public-domain sources and no impersonation', () => {
  const tesla = seedPersona('nikola-tesla');
  assert.equal(tesla.rightsLane.deathDate, '1943-01-07');
  assert.match(tesla.rightsLane.patentStatus, /expired/);
  assert.match(tesla.rightsLane.writingsStatus, /before 1931/);
  assert.match(tesla.rightsLane.voiceAndLikenessPolicy, /no impersonation/);
  assert.match(tesla.rightsLane.quotePolicy, /No invented quotations/);
});
test('Tesla resonance follows an exponential curve and exceeds a linear baseline before cap', () => {
  const r = room();
  addSeed(r, 'nikola-tesla');
  const curve = [];
  const linear = [];
  for (let round = 0; round <= 5; round++) {
    const result = r.invokeAbility('nikola-tesla', 'Alternating Current Systems', { councilRound: round });
    curve.push(result.resonance.proposalUnits);
    linear.push(result.resonance.linearBaselineProposalUnits);
  }
  assert.deepEqual(curve, [1, 2, 4, 8, 16, 32]);
  assert.deepEqual(linear, [1, 2, 3, 4, 5, 6]);
  assert.ok(curve[5] > linear[5]);
});
test('Tesla resonance couples to other minds and reports the live coupling count', () => {
  const r = room();
  addSeed(r, 'nikola-tesla');
  addSeed(r, 'sophia-imagined');
  const result = r.invokeAbility('nikola-tesla', 'Resonance and Q-Factor Analysis', { councilRound: 1 });
  assert.equal(result.resonance.activeOtherMindCount, 1);
  assert.equal(result.resonance.couplingMultiplier, 1.25);
  assert.equal(result.resonance.proposalUnits, 2.5);
});
test('Tesla resonance cap is explicit and prevents unbounded work-unit expansion', () => {
  const r = room();
  addSeed(r, 'nikola-tesla');
  const result = r.invokeAbility('nikola-tesla', 'Tesla Coil Systems', { councilRound: 7 });
  assert.equal(result.resonance.proposalUnits, 64);
  assert.equal(result.resonance.critiqueUnits, 64);
  assert.equal(result.resonance.proposalCapApplied, true);
  assert.equal(result.resonance.countedAsActualMessageFanout, false);
});
test('only Zachary Dakota Hulse can override Tesla resonance parameters', () => {
  const r = room();
  addSeed(r, 'nikola-tesla');
  assert.throws(() => r.ownerOverrideAbilityParameters('not-owner', 'nikola-tesla',
    'Alternating Current Systems', { growthFactorPerRound: 3 }), /owner_authority_required/);
  r.ownerOverrideAbilityParameters(OWNER, 'nikola-tesla', 'Alternating Current Systems',
    { growthFactorPerRound: 3, capPerChannel: 10 });
  const result = r.invokeAbility('nikola-tesla', 'Alternating Current Systems', { councilRound: 3 });
  assert.equal(result.resonance.proposalUnits, 10);
  assert.equal(result.resonance.growthFactorPerRound, 3);
});
test('Wozniak living persona remains permission-gated', () => {
  const r = room();
  const woz = seedPersona('steve-wozniak');
  assert.equal(woz.personaStatus, 'living');
  assert.throws(() => r.addMind(OWNER, woz), /living_mind_permission_required/);
  r.setMindPermission(OWNER, woz.id, true);
  assert.equal(r.addMind(OWNER, woz).personaStatus, 'living');
});
test('Jobs profile honors Archive voice decline and makes no voice or likeness claim', () => {
  const jobs = makeIdentity(seedPersona('steve-jobs'));
  assert.equal(jobs.archiveVoiceStatus, 'declined');
  assert.equal(jobs.voiceRef, null);
  assert.equal(jobs.avatarRef, null);
  assert.match(jobs.embodimentPolicy, /no-voice-or-likeness-claim/);
  assert.equal(jobs.collaborationRole.role, 'integrator-and-shipper');
});
test('Wozniak builds and Jobs integrates in a ledger-recorded critique loop with dissent preserved', () => {
  const r = room();
  addSeed(r, 'steve-wozniak');
  addSeed(r, 'steve-jobs');
  const result = r.runJobsWozniakLoop('build a compact personal computer prototype');
  assert.equal(result.builderId, 'steve-wozniak');
  assert.equal(result.integratorId, 'steve-jobs');
  assert.equal(result.critiqueCount, 2);
  assert.ok(result.dissent.length >= 2);
  assert.equal(result.emulatedPerspectivesOnly, true);
  assert.equal(result.countedAsIndependentVotes, false);
  assert.deepEqual(result.messageSequences, [...result.messageSequences].sort((a, b) => a - b));
  assert.ok(r.ledger.some(x => x.type === 'jobs-wozniak-collaboration-loop'));
  assert.equal(r.verifyLedger().ok, true);
});
test('PTAH narrates Tesla resonance units and Jobs-Wozniak collaboration from live room state', () => {
  const r = room();
  addSeed(r, 'nikola-tesla');
  addSeed(r, 'steve-wozniak');
  addSeed(r, 'steve-jobs');
  r.invokeAbility('nikola-tesla', 'Alternating Current Systems', { councilRound: 2 });
  r.runJobsWozniakLoop('test a product integration cycle');
  const narration = r.narratePTAH();
  assert.equal(narration.numbers.resonanceProposalUnits, 6);
  assert.equal(narration.numbers.collaborationLoops, 1);
  assert.match(narration.text, /6 bounded resonance proposal units/);
});

test('verified public-domain source packages enter without a permission grant and emit a rights audit label', () => {
  const ids = [
    'nikola-tesla', 'ada-lovelace', 'marie-curie', 'leonardo-da-vinci',
    'aristotle', 'cleopatra-vii', 'isaac-newton', 'james-clerk-maxwell',
    'michael-faraday', 'charles-darwin', 'hypatia', 'ibn-al-haytham'
  ];
  for (const id of ids) {
    const r = room();
    const mind = seedPersona(id);
    assert.ok(mind.rightsLane, id + ': rights lane missing');
    assert.equal(mind.rightsLane.entryRule, 'public-domain-no-permission-gate', id);
    assert.equal(r.permissions.has(id), false);
    assert.equal(r.addMind(OWNER, mind).id, id);
    assert.equal(r.permissions.has(id), false, id + ': permission must not be silently granted');
    assert.ok(r.gateLog.some(entry => entry.label === 'public-domain-entry-authorized' && entry.detail.mindId === id), id);
  }
});
test('public-domain entry requires every cited work record to be explicitly verified in the US lane', () => {
  const r = room();
  const mind = seedPersona('isaac-newton');
  mind.rightsLane.workVerification[0].jurisdictions = ['EU-EEA'];
  assert.throws(() => r.addMind(OWNER, mind), /permission_required/);
  assert.ok(r.gateLog.some(entry => entry.label === 'permission-missing'));
});
test('Jobs, Einstein, and Turing remain provenance/permission restricted', () => {
  for (const id of ['steve-jobs', 'albert-einstein', 'alan-turing']) {
    const r = room();
    const mind = seedPersona(id);
    assert.ok(mind.rightsLane, id + ': explicit rights lane missing');
    assert.equal(mind.rightsLane.entryRule, 'permission-required', id);
    assert.notEqual(mind.rightsLane.status, 'verified-public-domain-sources', id);
    assert.throws(() => r.addMind(OWNER, mind), /permission_required/);
    r.setMindPermission(OWNER, id, true);
    assert.equal(r.addMind(OWNER, mind).id, id);
  }
});

test('every seeded profile has an explicit rights lane and the expected classification counts', () => {
  const profiles = SEED_PERSONAS.map(persona => seedPersona(persona.id));
  assert.equal(profiles.length, 19);
  assert.ok(profiles.every(profile => profile.rightsLane), 'every profile must state a rights lane');
  assert.equal(profiles.filter(profile => profile.rightsLane.status === 'verified-public-domain-sources').length, 12);
  assert.equal(profiles.filter(profile => profile.personaStatus === 'deceased' &&
    profile.rightsLane.entryRule === 'permission-required').length, 3);
  assert.equal(profiles.filter(profile => profile.personaStatus === 'living').length, 2);
  assert.equal(profiles.filter(profile => profile.personaStatus === 'imagined').length, 1);
  assert.equal(profiles.filter(profile => profile.personaStatus === 'unknown').length, 1);
});
test('all public-domain packages state death year, jurisdiction limits, work evidence, and unknown preferences', () => {
  const ids = [
    'nikola-tesla', 'ada-lovelace', 'marie-curie', 'leonardo-da-vinci',
    'aristotle', 'cleopatra-vii', 'isaac-newton', 'james-clerk-maxwell',
    'michael-faraday', 'charles-darwin', 'hypatia', 'ibn-al-haytham'
  ];
  for (const id of ids) {
    const mind = seedPersona(id);
    assert.ok(Number.isInteger(mind.rightsLane.deathYear), id);
    assert.ok(mind.rightsLane.jurisdictionNotes && mind.rightsLane.jurisdictionNotes.US, id);
    assert.ok(mind.rightsLane.workVerification.length > 0, id);
    assert.ok(mind.rightsLane.workVerification.every(work =>
      work.status === 'public-domain' && work.sourceUrl.startsWith('https://') && work.evidence
    ), id);
    assert.equal(mind.preferenceEvidenceStatus, 'unknown-no-inference', id);
    assert.deepEqual(mind.likes, [], id);
    assert.deepEqual(mind.dislikes, [], id);
    assert.equal(mind.representation, undefined, 'seed template is normalized by makeIdentity');
  }
});
test('Curie, Leonardo, Cleopatra, and ancient-source profiles retain explicit reproduction and translation limits', () => {
  assert.match(seedPersona('marie-curie').rightsLane.jurisdictionNotes.France, /EXPLICIT REVIEW NOTE/);
  assert.match(seedPersona('leonardo-da-vinci').rightsLane.jurisdictionNotes.UK, /EXPLICIT EXCLUSION/);
  assert.ok(seedPersona('cleopatra-vii').rightsLane.scopeLimitations.some(x => /museum photographs/i.test(x)));
  assert.ok(seedPersona('hypatia').rightsLane.scopeLimitations.some(x => /No Hypatia-authored/i.test(x)));
  assert.ok(seedPersona('ibn-al-haytham').rightsLane.scopeLimitations.some(x => /modern translations/i.test(x)));
});
test('all historical profiles retain no-invented-quotation and no-consciousness representation after normalization', () => {
  for (const id of ['nikola-tesla', 'ada-lovelace', 'leonardo-da-vinci', 'aristotle',
    'cleopatra-vii', 'marie-curie', 'isaac-newton', 'james-clerk-maxwell',
    'michael-faraday', 'charles-darwin', 'hypatia', 'ibn-al-haytham', 'alan-turing']) {
    const mind = makeIdentity(seedPersona(id));
    assert.match(mind.quotePolicy, /no-invented-quotes-source-bound-only/);
    assert.equal(mind.representation, 'emulated_mind_not_a_claim_of_consciousness');
    assert.equal(mind.preferenceEvidenceStatus, 'unknown-no-inference');
    assert.equal(mind.likes.length, 0);
    assert.equal(mind.dislikes.length, 0);
  }
});

test('Sam Altman seed profile is living, provenance-labeled, text-only, and leaves preferences unknown', () => {
  const sam = seedPersona('sam-altman');
  assert.equal(sam.personaStatus, 'living');
  assert.equal(sam.preferenceEvidenceStatus, 'unknown-no-inference');
  assert.deepEqual(sam.likes, []);
  assert.deepEqual(sam.dislikes, []);
  assert.equal(sam.voiceRef, null);
  assert.equal(sam.avatarRef, null);
  assert.match(sam.embodimentPolicy, /explicit written consent required/);
  assert.equal(sam.abilities.length, 5);
  assert.ok(sam.abilities.every(x => x.provenanceBasis && x.evidenceClass === 'documented-public-record'));
  assert.ok(sam.provenanceRefs.some(x => x.includes('Y Combinator')));
});
test('Sam Altman cannot enter or receive permission without explicit written-consent evidence', () => {
  const r = room();
  const sam = seedPersona('sam-altman');
  assert.throws(() => r.addMind(OWNER, sam), /sam_altman_written_consent_required/);
  assert.throws(() => r.setMindPermission(OWNER, 'sam-altman', true), /written_consent_evidence_required/);
  assert.throws(() => r.addMind(OWNER, sam), /sam_altman_written_consent_required/);
  assert.equal(r.minds.has('sam-altman'), false);
  assert.ok(r.gateLog.filter(x => x.label === 'written-consent-required').length >= 2);
});
test('Sam Altman entry accepts an owner-attested written-consent record but labels authentication limits', () => {
  const r = room();
  const sam = seedPersona('sam-altman');
  r.setMindPermission(OWNER, 'sam-altman', true, {
    type: 'written-consent', grantedBy: 'Sam Altman', grantedTo: 'HeavenzFire Council Chamber',
    scope: 'Text-only, provenance-labeled Council Chamber profile; no voice, likeness, impersonation, or endorsement.',
    sourceUrl: 'https://example.org/consent-record',
    receivedAt: '2026-12-19T12:00:00Z',
    consentDocumentSha256: 'a'.repeat(64),
    verifiedBy: OWNER
  });
  assert.equal(r.addMind(OWNER, sam).id, 'sam-altman');
  assert.equal(r.permissionEvidence.get('sam-altman').evidenceStatus, 'owner-attested-not-independently-authenticated');
});

test('Sam Altman scaling abilities are consent-gated and each invocation is ledger-recorded emulation only', () => {
  const r = room();
  const sam = seedPersona('sam-altman');
  assert.throws(() => r.addMind(OWNER, sam), /sam_altman_written_consent_required/);
  assert.equal(r.abilityInvocations.length, 0);
  // Synthetic fixture only: this is not real consent and never authorizes production entry.
  r.setMindPermission(OWNER, 'sam-altman', true, {
    type: 'written-consent', grantedBy: 'Sam Altman', grantedTo: 'HeavenzFire Council Chamber',
    scope: 'TEST FIXTURE ONLY; text-only analytical profile.',
    sourceUrl: 'https://example.org/synthetic-test-fixture',
    receivedAt: '2026-12-19T12:00:00Z',
    consentDocumentSha256: 'b'.repeat(64), verifiedBy: OWNER
  });
  r.addMind(OWNER, sam);
  const expected = [
    'AI Deployment and Scaling Strategy',
    'OpenAI Leadership and Organizational Strategy',
    'Startup Acceleration and Founder Support',
    'Capital Formation and Compute Economics',
    'AGI Governance and Public-Interest Framing'
  ];
  for (const name of expected) {
    const invocation = r.invokeAbility('sam-altman', name, { task: 'evaluate a bounded HeavenzFire scaling decision', mode: 'emulation' });
    assert.equal(invocation.emulatedPerspective, true);
    assert.equal(invocation.countedAsIndependentVote, false);
    assert.equal(invocation.output.result, 'perspective-guidance-only-no-autonomous-external-action');
  }
  const events = r.ledger.filter(x => x.type === 'ability-invoked' && x.detail.mindId === 'sam-altman');
  assert.equal(events.length, 5);
  assert.equal(r.abilityInvocations.length, 5);
  assert.equal(r.verifyLedger().ok, true);
});
