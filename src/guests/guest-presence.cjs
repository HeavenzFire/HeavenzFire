'use strict';

const crypto = require('node:crypto');

const ROLES = Object.freeze(['owner', 'moderator', 'presenter', 'guest', 'observer']);
const CONSENT_FIELDS = Object.freeze(['audio', 'video', 'recording']);
const DEFAULT_INVITE_TTL_MS = 15 * 60 * 1000;
const MAX_INVITES = 256;
const MAX_PARTICIPANTS = 64;
const MAX_EVENTS = 500;
const ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,79}$/;
const NAME_MAX = 80;

const CAPABILITIES = Object.freeze({
  owner: Object.freeze(['room:read', 'invite:create', 'participant:remove', 'participant:mute', 'role:assign', 'recording:control', 'room:close']),
  moderator: Object.freeze(['room:read', 'invite:create', 'participant:remove', 'participant:mute']),
  presenter: Object.freeze(['room:read', 'media:publish:audio', 'media:publish:video', 'screen:share']),
  guest: Object.freeze(['room:read', 'media:publish:audio', 'media:publish:video']),
  observer: Object.freeze(['room:read'])
});

function safeText(value, field, max = NAME_MAX) {
  if (typeof value !== 'string') throw new TypeError(field + '_invalid');
  const text = value.trim();
  if (!text || text.length > max || /[\u0000-\u001f\u007f]/.test(text)) throw new TypeError(field + '_invalid');
  return text;
}
function validId(value, field) {
  const id = safeText(value, field, 80);
  if (!ID_RE.test(id)) throw new TypeError(field + '_invalid');
  return id;
}
function digest(token) { return crypto.createHash('sha256').update(token, 'utf8').digest('hex'); }
function clone(value) { return JSON.parse(JSON.stringify(value)); }
function consentRecord(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('consent_invalid');
  if (Object.keys(input).some(key => !CONSENT_FIELDS.includes(key))) throw new Error('consent_unknown_field');
  const result = {};
  for (const field of CONSENT_FIELDS) {
    if (input[field] !== undefined && typeof input[field] !== 'boolean') throw new TypeError('consent_' + field + '_invalid');
    result[field] = input[field] === true;
  }
  return result;
}

function createGuestPresence(options = {}) {
  const now = typeof options.now === 'function' ? options.now : () => Date.now();
  const randomBytes = typeof options.randomBytes === 'function' ? options.randomBytes : crypto.randomBytes;
  const roomId = validId(options.roomId || 'main-room', 'room_id');
  const ownerId = validId(options.ownerId || 'host', 'owner_id');
  const ownerName = safeText(options.ownerName || 'Host', 'owner_name');
  const inviteTtlMs = options.inviteTtlMs === undefined ? DEFAULT_INVITE_TTL_MS : options.inviteTtlMs;
  if (!Number.isSafeInteger(inviteTtlMs) || inviteTtlMs < 1000 || inviteTtlMs > 24 * 60 * 60 * 1000) throw new RangeError('invite_ttl_invalid');

  const participants = new Map();
  const invites = new Map();
  const events = [];
  let sequence = 0;
  let closed = false;
  let recording = null;

  const owner = {
    participantId: ownerId, displayName: ownerName, role: 'owner', avatarId: null,
    joinedAt: new Date(now()).toISOString(), muted: false,
    consent: { audio: false, video: false, recording: false },
    consentUpdatedAt: null
  };
  participants.set(ownerId, owner);

  function emit(type, actorId, subjectId, detail = {}) {
    events.push({ sequence: ++sequence, at: new Date(now()).toISOString(), type, actorId: actorId || null, subjectId: subjectId || null, detail: clone(detail) });
    if (events.length > MAX_EVENTS) events.splice(0, events.length - MAX_EVENTS);
  }
  function participant(id) { return participants.get(id) || null; }
  function requireParticipant(id) {
    const actor = participant(validId(id, 'actor_id'));
    if (!actor) throw new Error('actor_not_in_room');
    return actor;
  }
  function requireCapability(actor, capability) {
    if (!CAPABILITIES[actor.role].includes(capability)) throw new Error('permission_denied');
  }
  function publicParticipant(item) {
    return {
      participantId: item.participantId, displayName: item.displayName, role: item.role,
      avatarId: item.avatarId, joinedAt: item.joinedAt, muted: item.muted,
      consent: clone(item.consent), consentUpdatedAt: item.consentUpdatedAt,
      capabilities: [...CAPABILITIES[item.role]]
    };
  }
  function recordingStatus() {
    const pending = [...participants.values()].filter(p => !p.consent.recording).map(p => p.participantId);
    return {
      active: Boolean(recording),
      indicator: recording ? 'RECORDING' : 'NOT_RECORDING',
      startedAt: recording ? recording.startedAt : null,
      startedBy: recording ? recording.startedBy : null,
      pendingConsentParticipantIds: pending,
      allParticipantsConsented: pending.length === 0
    };
  }
  function stopRecording(reason, actorId) {
    if (!recording) return false;
    const previous = recording;
    recording = null;
    emit('recording.stopped', actorId, null, { reason, startedAt: previous.startedAt });
    return true;
  }

  function createInvite(actorId, options = {}) {
    if (closed) throw new Error('room_closed');
    const actor = requireParticipant(actorId);
    requireCapability(actor, 'invite:create');
    for (const [hash, invite] of invites) {
      if (invite.consumed || invite.expiresAt <= now()) invites.delete(hash);
    }
    if (invites.size >= MAX_INVITES) throw new Error('invite_capacity_reached');
    const role = options.role || 'guest';
    if (!['presenter', 'guest', 'observer'].includes(role)) throw new Error('invite_role_not_assignable');
    if (actor.role === 'moderator' && role !== 'guest' && role !== 'observer') throw new Error('permission_denied');
    const ttlMs = options.ttlMs === undefined ? inviteTtlMs : options.ttlMs;
    if (!Number.isSafeInteger(ttlMs) || ttlMs < 1000 || ttlMs > inviteTtlMs) throw new RangeError('invite_ttl_invalid');
    const token = randomBytes(32).toString('base64url');
    const tokenHash = digest(token);
    const createdAt = now();
    invites.set(tokenHash, { role, createdBy: actor.participantId, createdAt, expiresAt: createdAt + ttlMs, consumed: false });
    emit('invite.created', actor.participantId, null, { role, expiresAt: new Date(createdAt + ttlMs).toISOString() });
    return { token, role, expiresAt: new Date(createdAt + ttlMs).toISOString() };
  }

  function join(token, input = {}) {
    if (closed) throw new Error('room_closed');
    if (typeof token !== 'string' || token.length < 32 || token.length > 128) throw new Error('invite_invalid');
    if (participants.size >= MAX_PARTICIPANTS) throw new Error('room_capacity_reached');
    const tokenHash = digest(token);
    const invite = invites.get(tokenHash);
    if (!invite || invite.consumed || invite.expiresAt <= now()) throw new Error('invite_invalid_or_expired');
    if (input.accepted !== true) throw new Error('guest_terms_not_accepted');
    const displayName = safeText(input.displayName, 'display_name');
    const participantId = validId(input.participantId || ('guest-' + randomBytes(9).toString('hex')), 'participant_id');
    if (participants.has(participantId)) throw new Error('participant_id_conflict');
    const avatarId = input.avatarId == null ? null : validId(input.avatarId, 'avatar_id');
    const at = new Date(now()).toISOString();
    const item = {
      participantId, displayName, role: invite.role, avatarId, joinedAt: at,
      muted: false, consent: { audio: false, video: false, recording: false }, consentUpdatedAt: null
    };
    invite.consumed = true;
    invites.delete(tokenHash);
    if (recording) stopRecording('participant_joined', participantId);
    participants.set(participantId, item);
    emit('participant.joined', participantId, participantId, { role: item.role, avatarAssigned: Boolean(avatarId) });
    return publicParticipant(item);
  }

  function setConsent(participantId, input) {
    const actor = requireParticipant(participantId);
    const next = consentRecord({ ...actor.consent, ...input });
    actor.consent = next;
    actor.consentUpdatedAt = new Date(now()).toISOString();
    emit('consent.updated', actor.participantId, actor.participantId, { ...next });
    if (recording && !next.recording) stopRecording('consent_revoked', actor.participantId);
    return publicParticipant(actor);
  }

  function setMuted(actorId, targetId, muted) {
    const actor = requireParticipant(actorId);
    requireCapability(actor, 'participant:mute');
    const target = participant(validId(targetId, 'participant_id'));
    if (!target) throw new Error('participant_not_found');
    if (target.role === 'owner' || (actor.role === 'moderator' && target.role === 'moderator')) throw new Error('moderation_target_protected');
    if (typeof muted !== 'boolean') throw new TypeError('muted_invalid');
    target.muted = muted;
    emit(muted ? 'participant.muted' : 'participant.unmuted', actor.participantId, target.participantId);
    return publicParticipant(target);
  }

  function removeParticipant(actorId, targetId, reason = 'moderator_removed') {
    const actor = requireParticipant(actorId);
    requireCapability(actor, 'participant:remove');
    const id = validId(targetId, 'participant_id');
    const target = participant(id);
    if (!target) throw new Error('participant_not_found');
    if (target.role === 'owner' || target.participantId === actor.participantId) throw new Error('moderation_target_protected');
    if (actor.role === 'moderator' && target.role !== 'guest' && target.role !== 'observer') throw new Error('moderation_target_protected');
    participants.delete(id);
    if (recording) stopRecording('participant_removed', actor.participantId);
    emit('participant.removed', actor.participantId, id, { reason: safeText(reason, 'reason', 160) });
    return { removed: true, participantId: id };
  }

  function assignRole(actorId, targetId, role) {
    const actor = requireParticipant(actorId);
    requireCapability(actor, 'role:assign');
    const target = participant(validId(targetId, 'participant_id'));
    if (!target) throw new Error('participant_not_found');
    if (!['moderator', 'presenter', 'guest', 'observer'].includes(role)) throw new Error('role_not_assignable');
    if (target.role === 'owner') throw new Error('owner_role_immutable');
    target.role = role;
    emit('participant.role_changed', actor.participantId, target.participantId, { role });
    return publicParticipant(target);
  }

  function startRecording(actorId) {
    const actor = requireParticipant(actorId);
    requireCapability(actor, 'recording:control');
    if (recording) return recordingStatus();
    const pending = [...participants.values()].filter(p => !p.consent.recording).map(p => p.participantId);
    if (pending.length) throw new Error('recording_consent_incomplete:' + pending.join(','));
    recording = { startedAt: new Date(now()).toISOString(), startedBy: actor.participantId };
    emit('recording.started', actor.participantId, null, { participantCount: participants.size });
    return recordingStatus();
  }
  function endRecording(actorId) {
    const actor = requireParticipant(actorId);
    if (actor.role !== 'owner' && actor.role !== 'moderator') throw new Error('permission_denied');
    stopRecording('operator_stopped', actor.participantId);
    return recordingStatus();
  }
  function leave(participantId) {
    const actor = requireParticipant(participantId);
    if (actor.role === 'owner') throw new Error('owner_cannot_leave_without_closing_room');
    participants.delete(actor.participantId);
    if (recording) stopRecording('participant_left', actor.participantId);
    emit('participant.left', actor.participantId, actor.participantId);
    return { left: true, participantId: actor.participantId };
  }
  function closeRoom(actorId) {
    const actor = requireParticipant(actorId);
    requireCapability(actor, 'room:close');
    closed = true;
    if (recording) stopRecording('room_closed', actor.participantId);
    invites.clear();
    emit('room.closed', actor.participantId, null);
    return snapshot();
  }
  function snapshot() {
    return {
      roomId, closed,
      participants: [...participants.values()].map(publicParticipant),
      recording: recordingStatus(),
      eventCursor: sequence
    };
  }
  function readEvents(actorId, after = 0) {
    const actor = requireParticipant(actorId);
    requireCapability(actor, 'room:read');
    if (!Number.isSafeInteger(after) || after < 0) throw new RangeError('event_cursor_invalid');
    return events.filter(event => event.sequence > after).map(clone);
  }

  emit('room.created', ownerId, null, { roomId });
  return Object.freeze({
    createInvite, join, setConsent, setMuted, removeParticipant, assignRole,
    startRecording, endRecording, leave, closeRoom, snapshot, readEvents,
    hasCapability(participantId, capability) {
      const actor = participant(participantId);
      return Boolean(actor && CAPABILITIES[actor.role].includes(capability));
    }
  });
}

module.exports = {
  ROLES, CAPABILITIES, CONSENT_FIELDS, DEFAULT_INVITE_TTL_MS,
  createGuestPresence
};
