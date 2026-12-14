export class PersonaCoordinator {
  #sequence = 0;
  #lease = null;

  acquire({ persona, taskHash, ttlMs = 60000, now = Date.now() }) {
    if (!['sophia', 'lucifer'].includes(persona)) throw new TypeError('UNKNOWN_PERSONA');
    if (this.#lease && this.#lease.expiresAt > now) {
      return { granted: false, code: 'TURN_ALREADY_LEASED', holder: this.#lease.persona };
    }
    this.#lease = {
      persona, taskHash, sequence: ++this.#sequence,
      expiresAt: now + Math.max(1000, Math.min(ttlMs, 120000))
    };
    return { granted: true, lease: { ...this.#lease } };
  }

  release({ persona, sequence }) {
    if (!this.#lease || this.#lease.persona !== persona || this.#lease.sequence !== sequence) {
      return { released: false, code: 'LEASE_MISMATCH' };
    }
    this.#lease = null;
    return { released: true };
  }

  resolveConflict({ safetyBlocked = false, verifiedEvidence = false, userDecision = false }) {
    if (safetyBlocked) return { decision: 'DENY', reason: 'SAFETY_POLICY' };
    if (verifiedEvidence) return { decision: 'EVIDENCE_WINS', reason: 'DETERMINISTIC_EVIDENCE' };
    if (userDecision) return { decision: 'USER_DECIDES', reason: 'EXPLICIT_USER_CHOICE' };
    return { decision: 'ABSTAIN', reason: 'UNRESOLVED_CONFLICT' };
  }
}
