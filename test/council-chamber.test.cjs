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
test('seed personas are ten entries and Howard remains unresolved without inferred abilities', () => {
  assert.equal(SEED_PERSONAS.length, 10);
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
