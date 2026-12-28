'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');

function expiration(entry) {
  const value = entry.expiresAt ?? entry.expires_at;
  if (typeof value === 'number' && Number.isFinite(value)) return value < 1e12 ? value * 1000 : value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function pruneState(state, now = Date.now()) {
  if (!state || typeof state !== 'object' || Array.isArray(state) || !Array.isArray(state.accessTokens)) {
    const error = new Error('oauth_state_corrupt_schema');
    error.code = 'corrupt_schema';
    throw error;
  }
  const valid = [];
  let removed = 0;
  for (const entry of state.accessTokens) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      const error = new Error('oauth_state_corrupt_entry');
      error.code = 'corrupt_entry';
      throw error;
    }
    const expires = expiration(entry);
    if (expires === null) {
      const error = new Error('oauth_state_corrupt_expiry');
      error.code = 'corrupt_expiry';
      throw error;
    }
    if (expires <= now) removed++;
    else valid.push(entry);
  }
  return { state: { ...state, accessTokens: valid }, removed };
}

async function pruneOAuthAccessTokens(filePath, now = Date.now()) {
  const resolved = path.resolve(filePath);
  let state;
  try {
    state = JSON.parse(await fs.readFile(resolved, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return { status: 'missing', removed: 0 };
    if (error instanceof SyntaxError) {
      const corrupt = new Error('oauth_state_corrupt_json');
      corrupt.code = 'corrupt_json';
      throw corrupt;
    }
    throw error;
  }
  const result = pruneState(state, now);
  if (result.removed) {
    const temporary = resolved + '.' + process.pid + '.tmp';
    await fs.writeFile(temporary, JSON.stringify(result.state), { mode: 0o600, flag: 'wx' });
    try { await fs.rename(temporary, resolved); }
    catch (error) {
      await fs.rm(temporary, { force: true });
      throw error;
    }
  }
  return { status: result.removed ? 'expired_pruned' : 'valid', removed: result.removed };
}

module.exports = { pruneState, pruneOAuthAccessTokens };
