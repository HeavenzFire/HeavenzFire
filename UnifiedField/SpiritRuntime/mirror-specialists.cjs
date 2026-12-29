'use strict';
const TIERS = Object.freeze(['READ', 'PREPARE', 'COMMIT', 'FORBIDDEN']);
const KINDS = Object.freeze(['login', 'checkout', 'bot-challenge', 'research', 'file-operation']);
class SpecialistRegistry {
  constructor(options = {}) { this.contracts = new Map(); this.verifyApproval = options.verifyApproval || null; }
  register(contract) {
    if (!contract || typeof contract.id !== 'string' || !contract.id || !KINDS.includes(contract.kind) || !TIERS.includes(contract.permission) || !Array.isArray(contract.actions) || !contract.actions.length) throw new TypeError('SPECIALIST_CONTRACT_INVALID');
    if (this.contracts.has(contract.id)) throw new Error('SPECIALIST_CONTRACT_EXISTS');
    const safe = Object.freeze({ ...contract, actions: Object.freeze([...contract.actions]) });
    this.contracts.set(safe.id, safe); return safe;
  }
  authorize({ contractId, action, permission, approval }) {
    const c = this.contracts.get(contractId);
    if (!c) return { allowed: false, reason: 'UNKNOWN_SPECIALIST' };
    if (!c.actions.includes(action)) return { allowed: false, reason: 'ACTION_NOT_REGISTERED' };
    if (!TIERS.includes(permission) || permission === 'FORBIDDEN' || c.permission === 'FORBIDDEN') return { allowed: false, reason: 'FORBIDDEN' };
    if (permission !== c.permission) return { allowed: false, reason: 'PERMISSION_MISMATCH' };
    if (permission === 'COMMIT') {
      if (typeof this.verifyApproval !== 'function') return { allowed: false, reason: 'APPROVAL_REQUIRED' };
      const verified = this.verifyApproval(approval, { contractId, action });
      if (!verified || verified.valid !== true) return { allowed: false, reason: 'APPROVAL_INVALID' };
    }
    return { allowed: true, reason: 'AUTHORIZED' };
  }
}
function createDefaultSpecialists(options) {
  const r = new SpecialistRegistry(options);
  for (const c of [
    { id: 'login-read', specialist: 'login', kind: 'login', permission: 'READ', actions: ['inspect-login-state'] },
    { id: 'login-prepare', specialist: 'login', kind: 'login', permission: 'PREPARE', actions: ['prepare-login-form'] },
    { id: 'checkout-prepare', specialist: 'checkout', kind: 'checkout', permission: 'PREPARE', actions: ['prepare-cart', 'calculate-total'] },
    { id: 'checkout-commit', specialist: 'checkout', kind: 'checkout', permission: 'COMMIT', actions: ['submit-order'] },
    { id: 'bot-challenge-observe', specialist: 'challenge-observer', kind: 'bot-challenge', permission: 'READ', actions: ['inspect-challenge'] },
    { id: 'research-read', specialist: 'research', kind: 'research', permission: 'READ', actions: ['search', 'summarize'] },
    { id: 'file-prepare', specialist: 'file-operation', kind: 'file-operation', permission: 'PREPARE', actions: ['propose-write'] },
    { id: 'file-commit', specialist: 'file-operation', kind: 'file-operation', permission: 'COMMIT', actions: ['apply-approved-write'] },
    { id: 'challenge-forbidden', specialist: 'challenge-observer', kind: 'bot-challenge', permission: 'FORBIDDEN', actions: ['bypass-challenge', 'automate-human-verification'] }
  ]) r.register(c);
  return r;
}
module.exports = { TIERS, SpecialistRegistry, createDefaultSpecialists };
