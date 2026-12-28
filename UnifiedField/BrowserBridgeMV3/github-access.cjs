'use strict';
function classifyGitHubRepositoryResponse(response, options = {}) {
  const expected = String(options.expectedFullName || '').toLowerCase();
  const status = Number(response && response.status);
  const body = response && response.body;
  if (!Number.isInteger(status) || status < 100 || status > 599) return { status: 'abstain', reason: 'http_status_unavailable' };
  if (status === 404) return { status: 'not_found', accessible: false, authenticated: !!options.authenticated, reason: 'github_404_not_found_or_private' };
  if (status === 401) return { status: 'unauthenticated', accessible: false, authenticated: false, reason: 'github_401' };
  if (status === 403) return { status: 'forbidden', accessible: false, authenticated: !!options.authenticated, reason: 'github_403_or_rate_limited' };
  if (status !== 200) return { status: 'abstain', accessible: false, authenticated: !!options.authenticated, reason: 'github_http_' + status };
  if (!expected || !body || typeof body.full_name !== 'string' || body.full_name.toLowerCase() !== expected) {
    return { status: 'abstain', accessible: false, authenticated: !!options.authenticated, reason: 'repository_identity_mismatch' };
  }
  return { status: 'accessible', accessible: true, authenticated: !!options.authenticated, repository: body.full_name };
}
module.exports = { classifyGitHubRepositoryResponse };
