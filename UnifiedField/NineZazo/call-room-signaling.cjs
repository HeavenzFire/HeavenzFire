'use strict';

function fail(code, message) {
  const error = new Error(message);
  error.code = code;
  throw error;
}
function safe(value, field) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(value)) fail('INVALID_' + field.toUpperCase(), field + ' must be a bounded identifier');
  return value;
}

class CallRoomSignaling {
  constructor({ ownerId, polite = false, maxIceCandidates = 128 } = {}) {
    this.ownerId = safe(ownerId, 'ownerId');
    if (typeof polite !== 'boolean') throw new TypeError('polite must be boolean');
    if (!Number.isInteger(maxIceCandidates) || maxIceCandidates < 1 || maxIceCandidates > 1024) throw new TypeError('maxIceCandidates must be 1..1024');
    this.polite = polite;
    this.maxIceCandidates = maxIceCandidates;
    this.state = 'idle';
    this.negotiationId = null;
    this.localOfferId = null;
    this.remoteOfferId = null;
    this.remoteDescriptionSet = false;
    this.pendingIce = [];
    this.appliedIce = [];
    this.revocation = null;
  }

  _usable() {
    if (this.state === 'revoked') fail('OWNER_REVOKED', 'owner revoked this Call Room session');
    if (this.state === 'closed') fail('CALL_CLOSED', 'Call Room session is closed');
  }
  _flushIce() {
    const seen = new Set(this.appliedIce);
    for (const candidate of this.pendingIce) if (!seen.has(candidate)) {
      this.appliedIce.push(candidate);
      seen.add(candidate);
    }
    this.pendingIce = [];
  }

  beginOffer({ actorId, offerId }) {
    this._usable();
    if (safe(actorId, 'actorId') !== this.ownerId) fail('OWNER_REQUIRED', 'only the owner may initiate a Call Room negotiation');
    safe(offerId, 'offerId');
    if (this.state !== 'idle' && this.state !== 'stable') fail('INVALID_STATE', 'offer can begin only from idle or stable');
    this.state = 'have-local-offer';
    this.negotiationId = offerId;
    this.localOfferId = offerId;
    this.remoteOfferId = null;
    this.remoteDescriptionSet = false;
    this.pendingIce = [];
    this.appliedIce = [];
    return { state: this.state, negotiationId: this.negotiationId, action: 'create-local-offer' };
  }

  receiveOffer({ from, offerId }) {
    this._usable();
    safe(from, 'from');
    safe(offerId, 'offerId');
    if (this.state === 'have-local-offer') {
      if (!this.polite) return { state: this.state, action: 'ignore-glare-offer', ignored: true };
      this.localOfferId = null;
      this.remoteOfferId = offerId;
      this.negotiationId = offerId;
      this.state = 'have-remote-offer';
      this.remoteDescriptionSet = true;
      this._flushIce();
      return { state: this.state, action: 'rollback-local-and-accept-remote', ignored: false };
    }
    if (this.state !== 'idle' && this.state !== 'stable') fail('INVALID_STATE', 'remote offer cannot be accepted in current state');
    this.negotiationId = offerId;
    this.remoteOfferId = offerId;
    this.localOfferId = null;
    this.remoteDescriptionSet = true;
    this.pendingIce = [];
    this.appliedIce = [];
    this.state = 'have-remote-offer';
    this._flushIce();
    return { state: this.state, action: 'accept-remote-offer', ignored: false };
  }

  createAnswer({ actorId, answerId }) {
    this._usable();
    safe(actorId, 'actorId');
    safe(answerId, 'answerId');
    if (this.state !== 'have-remote-offer') fail('INVALID_STATE', 'answer requires an accepted remote offer');
    this.state = 'stable';
    return { state: this.state, negotiationId: this.negotiationId, answerId, action: 'send-answer' };
  }

  receiveAnswer({ from, offerId, answerId }) {
    this._usable();
    safe(from, 'from');
    safe(offerId, 'offerId');
    safe(answerId, 'answerId');
    if (this.state !== 'have-local-offer' || this.localOfferId !== offerId || this.negotiationId !== offerId) {
      fail('ANSWER_MISMATCH', 'answer does not match the active local offer');
    }
    this.state = 'stable';
    this.remoteDescriptionSet = true;
    this._flushIce();
    return { state: this.state, negotiationId: offerId, action: 'accept-answer' };
  }

  addIceCandidate({ negotiationId, candidate }) {
    this._usable();
    safe(negotiationId, 'negotiationId');
    if (typeof candidate !== 'string' || !candidate.trim() || candidate.length > 2048) fail('INVALID_ICE', 'candidate must be non-empty text up to 2048 characters');
    if (!this.negotiationId || negotiationId !== this.negotiationId) return { accepted: false, reason: 'stale-negotiation' };
    if (this.appliedIce.includes(candidate) || this.pendingIce.includes(candidate)) return { accepted: true, duplicate: true };
    if (this.pendingIce.length + this.appliedIce.length >= this.maxIceCandidates) fail('ICE_LIMIT', 'candidate limit reached');
    if (!this.remoteDescriptionSet) {
      this.pendingIce.push(candidate);
      return { accepted: true, queued: true };
    }
    this.appliedIce.push(candidate);
    return { accepted: true, queued: false };
  }

  revokeOwner({ actorId, reason = 'owner-revoked' }) {
    this._usable();
    if (safe(actorId, 'actorId') !== this.ownerId) fail('OWNER_REQUIRED', 'only the owner may revoke the Call Room session');
    if (typeof reason !== 'string' || reason.length > 256) fail('INVALID_REASON', 'reason must be text up to 256 characters');
    this.state = 'revoked';
    this.revocation = { ownerId: this.ownerId, reason };
    this.negotiationId = null;
    this.localOfferId = null;
    this.remoteOfferId = null;
    this.remoteDescriptionSet = false;
    this.pendingIce = [];
    this.appliedIce = [];
    return { state: this.state, revoked: true, ownerId: this.ownerId };
  }

  close({ actorId }) {
    this._usable();
    if (safe(actorId, 'actorId') !== this.ownerId) fail('OWNER_REQUIRED', 'only the owner may close the Call Room session');
    this.state = 'closed';
    this.pendingIce = [];
    this.appliedIce = [];
    return { state: this.state, closed: true };
  }

  snapshot() {
    return Object.freeze({
      state: this.state,
      negotiationId: this.negotiationId,
      remoteDescriptionSet: this.remoteDescriptionSet,
      pendingIceCount: this.pendingIce.length,
      appliedIceCount: this.appliedIce.length,
      revocation: this.revocation && { ...this.revocation }
    });
  }
}

module.exports = { CallRoomSignaling };
