'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createGuestPresence } = require('./guest-presence.cjs');
function fixture() {
  let time = 1_800_000_000_000;
  const room = createGuestPresence({ roomId: 'war-room', ownerId: 'host', ownerName: 'Host', now: () => time });
  const invite = (role = 'guest', actor = 'host') => room.createInvite(actor, { role });
  const join = (role = 'guest', actor = 'host', participantId = role + '-1') => {
    const issued = invite(role, actor);
    const participant = room.join(issued.token, { accepted: true, displayName: participantId, participantId, avatarId: 'avatar-' + participantId });
    return { issued, participant };
  };
  return { room, invite, join, advance: ms => { time += ms; } };
}
test('invite tokens are one-time, hashed in memory, role-bounded and expiry-bound', () => {
  const f = fixture(), issued = f.invite('guest');
  assert.equal(typeof issued.token, 'string');
  assert.throws(() => f.room.join(issued.token, { accepted: false, displayName: 'No' }), /guest_terms_not_accepted/);
  assert.equal(f.room.join(issued.token, { accepted: true, displayName: 'Visitor', participantId: 'visitor-1' }).role, 'guest');
  assert.throws(() => f.room.join(issued.token, { accepted: true, displayName: 'Replay', participantId: 'visitor-2' }), /invite_invalid_or_expired/);
  const expired = f.invite('observer'); f.advance(15 * 60 * 1000);
  assert.throws(() => f.room.join(expired.token, { accepted: true, displayName: 'Late', participantId: 'late-1' }), /invite_invalid_or_expired/);
});
test('moderators can invite guests/observers but cannot escalate or appoint moderators', () => {
  const f = fixture(); f.join('guest', 'host', 'mod-1'); f.room.assignRole('host', 'mod-1', 'moderator');
  assert.equal(f.room.createInvite('mod-1', { role: 'guest' }).role, 'guest');
  assert.equal(f.room.createInvite('mod-1', { role: 'observer' }).role, 'observer');
  assert.throws(() => f.room.createInvite('mod-1', { role: 'presenter' }), /permission_denied/);
  assert.throws(() => f.room.createInvite('mod-1', { role: 'moderator' }), /invite_role_not_assignable/);
});
test('consent starts false and recording cannot start until every active participant opts in', () => {
  const f = fixture(); f.join('guest', 'host', 'guest-1');
  assert.equal(f.room.snapshot().recording.indicator, 'NOT_RECORDING');
  assert.throws(() => f.room.startRecording('host'), /recording_consent_incomplete/);
  f.room.setConsent('host', { recording: true }); f.room.setConsent('guest-1', { recording: true });
  const status = f.room.startRecording('host');
  assert.equal(status.active, true); assert.equal(status.indicator, 'RECORDING');
});
test('revoking recording consent immediately stops recording and clears the indicator', () => {
  const f = fixture(); f.join('guest', 'host', 'guest-1');
  f.room.setConsent('host', { recording: true }); f.room.setConsent('guest-1', { recording: true });
  f.room.startRecording('host'); f.room.setConsent('guest-1', { audio: true, recording: false });
  const status = f.room.snapshot().recording;
  assert.equal(status.active, false); assert.equal(status.indicator, 'NOT_RECORDING');
  assert.ok(f.room.readEvents('host').some(event => event.type === 'recording.stopped' && event.detail.reason === 'consent_revoked'));
});
test('moderators can mute and remove guests but cannot affect owner, moderators, or presenters', () => {
  const f = fixture(); f.join('guest', 'host', 'mod-1'); f.room.assignRole('host', 'mod-1', 'moderator');
  f.join('guest', 'host', 'guest-1'); f.join('presenter', 'host', 'presenter-1');
  assert.equal(f.room.setMuted('mod-1', 'guest-1', true).muted, true);
  assert.throws(() => f.room.setMuted('mod-1', 'host', true), /moderation_target_protected/);
  assert.throws(() => f.room.removeParticipant('mod-1', 'mod-1'), /moderation_target_protected/);
  assert.throws(() => f.room.removeParticipant('mod-1', 'presenter-1'), /moderation_target_protected/);
  assert.deepEqual(f.room.removeParticipant('mod-1', 'guest-1'), { removed: true, participantId: 'guest-1' });
});
test('only owner can assign roles and moderator promotion is explicit', () => {
  const f = fixture(); f.join('guest', 'host', 'guest-1');
  assert.throws(() => f.room.assignRole('guest-1', 'host', 'moderator'), /permission_denied/);
  assert.equal(f.room.assignRole('host', 'guest-1', 'moderator').role, 'moderator');
  assert.throws(() => f.room.assignRole('host', 'host', 'guest'), /owner_role_immutable/);
});
test('guest leave and moderator kick stop an active recording', () => {
  const f = fixture(); f.join('guest', 'host', 'mod-1'); f.room.assignRole('host', 'mod-1', 'moderator');
  f.join('guest', 'host', 'guest-1');
  for (const id of ['host', 'mod-1', 'guest-1']) f.room.setConsent(id, { recording: true });
  f.room.startRecording('host'); f.room.removeParticipant('mod-1', 'guest-1', 'safety');
  assert.equal(f.room.snapshot().recording.active, false);
  assert.throws(() => f.room.leave('host'), /owner_cannot_leave/);
});
test('closed rooms reject invites and joins; close clears outstanding invites', () => {
  const f = fixture(), pending = f.invite('guest'), closed = f.room.closeRoom('host');
  assert.equal(closed.closed, true);
  assert.throws(() => f.room.createInvite('host'), /room_closed/);
  assert.throws(() => f.room.join(pending.token, { accepted: true, displayName: 'Late', participantId: 'late-1' }), /room_closed/);
});
test('public snapshots never expose invite tokens and consent changes are attributable', () => {
  const f = fixture(), issued = f.invite('observer'), snapshot = f.room.snapshot();
  assert.equal(JSON.stringify(snapshot).includes(issued.token), false);
  f.join('guest', 'host', 'guest-1'); f.room.setConsent('guest-1', { audio: true, video: false, recording: false });
  const event = f.room.readEvents('host').find(item => item.type === 'consent.updated');
  assert.equal(event.actorId, 'guest-1'); assert.equal(event.detail.audio, true);
});
test('input validation rejects unknown consent fields, invalid identities and role escalation', () => {
  const f = fixture();
  assert.throws(() => f.room.setConsent('host', { audio: true, tracking: true }), /consent_unknown_field/);
  assert.throws(() => f.room.join('not-a-token', { accepted: true, displayName: 'X' }), /invite_invalid/);
  const issued = f.invite('guest');
  assert.throws(() => f.room.join(issued.token, { accepted: true, displayName: 'X', participantId: 'bad id' }), /participant_id_invalid/);
  assert.throws(() => f.invite('owner'), /invite_role_not_assignable/);
});
test('event history is bounded and access is participant-authenticated', () => {
  const f = fixture();
  for (let i = 0; i < 180; i++) {
    const { participant } = f.join('observer', 'host', 'observer-' + i);
    f.room.setConsent(participant.participantId, { audio: false }); f.room.leave(participant.participantId);
  }
  assert.equal(f.room.readEvents('host').length, 500);
  assert.throws(() => f.room.readEvents('outsider'), /actor_not_in_room/);
});
test('media publishing capabilities require the participant’s own consent and respect mute state', () => {
  const f = fixture(); f.join('guest', 'host', 'guest-1');
  assert.equal(f.room.hasCapability('guest-1', 'media:publish:audio'), false);
  assert.equal(f.room.hasCapability('guest-1', 'media:publish:video'), false);
  f.room.setConsent('guest-1', { audio: true, video: true });
  assert.equal(f.room.hasCapability('guest-1', 'media:publish:audio'), true);
  assert.equal(f.room.hasCapability('guest-1', 'media:publish:video'), true);
  f.room.setMuted('host', 'guest-1', true);
  assert.equal(f.room.hasCapability('guest-1', 'media:publish:audio'), false);
  assert.equal(f.room.hasCapability('guest-1', 'media:publish:video'), true);
});
test('a new guest joining during recording immediately stops the recording state', () => {
  const f = fixture(); f.join('guest', 'host', 'guest-1');
  f.room.setConsent('host', { recording: true }); f.room.setConsent('guest-1', { recording: true });
  f.room.startRecording('host'); f.join('observer', 'host', 'observer-1');
  assert.equal(f.room.snapshot().recording.active, false);
  assert.ok(f.room.readEvents('host').some(event => event.type === 'recording.stopped' && event.detail.reason === 'participant_joined'));
});

test('moderators may stop an active recording as a safety action but cannot start one', () => {
  const f = fixture();
  f.join('guest', 'host', 'mod-1');
  f.room.assignRole('host', 'mod-1', 'moderator');
  f.join('guest', 'host', 'guest-1');
  for (const id of ['host', 'mod-1', 'guest-1']) f.room.setConsent(id, { recording: true });
  assert.throws(() => f.room.startRecording('mod-1'), /permission_denied/);
  f.room.startRecording('host');
  assert.equal(f.room.endRecording('mod-1').active, false);
});
