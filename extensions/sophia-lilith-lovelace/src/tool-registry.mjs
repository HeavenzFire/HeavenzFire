import { redactObject } from './redaction.mjs';

const NAME = /^[a-z][a-z0-9._-]{1,63}$/;

export class ToolRegistry {
  #tools = new Map();
  constructor({ cryptoImpl = crypto } = {}) { this.crypto = cryptoImpl; }

  register({ name, description, inputSchema, execute, requiresApproval = true }) {
    if (!NAME.test(name) || typeof execute !== 'function') throw new TypeError('INVALID_TOOL_REGISTRATION');
    if (this.#tools.has(name)) throw new Error('DUPLICATE_TOOL');
    this.#tools.set(name, { name, description: String(description || '').slice(0, 500), inputSchema, execute, requiresApproval });
  }

  list() {
    return [...this.#tools.values()].map(({ name, description, inputSchema, requiresApproval }) => ({
      name, description, inputSchema, requiresApproval
    }));
  }

  async propose(name, args) {
    const tool = this.#tools.get(name);
    if (!tool) throw new Error('TOOL_NOT_FOUND');
    const safeArgs = redactObject(args);
    const canonical = JSON.stringify({ name, args: safeArgs });
    const digest = await this.crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
    const proposalHash = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
    return { proposalId: this.crypto.randomUUID(), name, args: safeArgs, proposalHash, requiresApproval: tool.requiresApproval, state: 'PROPOSED' };
  }

  async execute(proposal, approval) {
    const tool = this.#tools.get(proposal?.name);
    if (!tool) throw new Error('TOOL_NOT_FOUND');
    if (tool.requiresApproval) {
      if (approval?.source !== 'sidepanel' || approval?.userInitiated !== true || approval?.proposalHash !== proposal.proposalHash) {
        throw new Error('EXPLICIT_APPROVAL_REQUIRED');
      }
    }
    const current = await this.propose(proposal.name, proposal.args);
    if (current.proposalHash !== proposal.proposalHash) throw new Error('PROPOSAL_HASH_MISMATCH');
    return tool.execute(proposal.args);
  }
}
