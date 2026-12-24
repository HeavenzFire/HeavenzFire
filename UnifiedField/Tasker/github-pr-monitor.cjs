'use strict';

const crypto = require('node:crypto');

function validatePrTarget(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new TypeError('github_pr_payload_required');
  if (typeof payload.repository !== 'string' || !/^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/.test(payload.repository)) {
    throw new TypeError('repository_must_be_owner_slash_name');
  }
  if (!Number.isInteger(payload.pullNumber) || payload.pullNumber < 1) throw new TypeError('pullNumber_must_be_positive_integer');
  return { owner: payload.repository.split('/')[0], repo: payload.repository.split('/')[1], pullNumber: payload.pullNumber };
}

function createGitHubPrMonitorHandler(options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  const token = options.token === undefined ? process.env.HF_TASKER_GITHUB_TOKEN || '' : options.token;
  const timeoutMs = options.timeoutMs === undefined ? 12000 : options.timeoutMs;
  if (typeof token !== 'string') throw new TypeError('github_token_must_be_a_string');
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 30000) throw new RangeError('github_timeout_must_be_1000_to_30000');

  async function getJson(url) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const headers = {
      accept: 'application/vnd.github+json',
      'user-agent': 'HeavenzFire-Tasker/0.1',
      'x-github-api-version': '2022-11-28'
    };
    if (token) headers.authorization = 'Bearer ' + token;
    try {
      const response = await fetchImpl(url, { method: 'GET', headers, redirect: 'error', signal: controller.signal });
      if (!response.ok) throw new Error('github_api_http_' + response.status);
      return await response.json();
    } catch (error) {
      if (error.name === 'AbortError') throw new Error('github_api_timeout');
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  return async function githubPrMonitor(payload, context = {}) {
    const target = validatePrTarget(payload);
    const root = 'https://api.github.com/repos/' + encodeURIComponent(target.owner) + '/' + encodeURIComponent(target.repo);
    const pull = await getJson(root + '/pulls/' + target.pullNumber);
    if (!pull || pull.number !== target.pullNumber || !pull.head || !pull.base) throw new Error('github_pr_response_invalid');

    const [reviews, comments, workflowData] = await Promise.all([
      getJson(root + '/pulls/' + target.pullNumber + '/reviews?per_page=100'),
      getJson(root + '/issues/' + target.pullNumber + '/comments?per_page=100'),
      getJson(root + '/actions/runs?head_sha=' + encodeURIComponent(pull.head.sha) + '&per_page=20')
    ]);
    if (!Array.isArray(reviews) || !Array.isArray(comments) || !workflowData || !Array.isArray(workflowData.workflow_runs)) {
      throw new Error('github_pr_activity_response_invalid');
    }

    const snapshot = {
      repository: target.owner + '/' + target.repo,
      pullNumber: target.pullNumber,
      state: pull.state,
      draft: Boolean(pull.draft),
      merged: Boolean(pull.merged),
      updatedAt: pull.updated_at || null,
      headSha: pull.head.sha,
      baseSha: pull.base.sha,
      reviews: reviews.map(item => ({
        id: item.id,
        user: item.user && item.user.login || null,
        state: item.state || null,
        submittedAt: item.submitted_at || null,
        commitId: item.commit_id || null
      })).sort((a, b) => a.id - b.id),
      comments: comments.map(item => ({
        id: item.id,
        user: item.user && item.user.login || null,
        createdAt: item.created_at || null,
        updatedAt: item.updated_at || null
      })).sort((a, b) => a.id - b.id),
      workflowRuns: workflowData.workflow_runs.map(item => ({
        id: item.id,
        name: item.name || null,
        status: item.status || null,
        conclusion: item.conclusion || null,
        updatedAt: item.updated_at || null
      })).sort((a, b) => a.id - b.id)
    };
    const fingerprint = crypto.createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');
    const previous = context.previousResult;
    const baselineEstablished = !previous || typeof previous.fingerprint !== 'string';
    return {
      ...snapshot,
      fingerprint,
      baselineEstablished,
      changed: baselineEstablished ? false : previous.fingerprint !== fingerprint,
      observedAt: new Date().toISOString()
    };
  };
}

module.exports = { createGitHubPrMonitorHandler, validatePrTarget };
