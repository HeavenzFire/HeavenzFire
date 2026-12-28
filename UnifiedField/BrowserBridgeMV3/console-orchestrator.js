'use strict';
(function (root) {
  const API = 'http://127.0.0.1:18799';
  const LEASE_MS = 120000;
  const HEARTBEAT_ALARM = 'hf-console-heartbeat';
  const POLL_ALARM = 'hf-console-poll';
  const ACTIVE_KEY = 'hfConsoleLease';
  const RESULTS_KEY = 'hfConsoleResults';
  const WORKER_ID = 'hf-browser-console';
  const SCHEMA = 'heavenzfire.browser.console-access.v1';

  function supportedOrigin(value) {
    try {
      const url = new URL(value);
      return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && url.origin === value ? url.origin : null;
    } catch { return null; }
  }
  function redact(value) {
    return String(value || '')
      .replace(/(bearer\\s+)[A-Za-z0-9._~+\\/-]+=*/gi, '$1[REDACTED]')
      .replace(/(token|api[_-]?key|password|passwd|secret|authorization|cookie)\\s*[:=]\\s*["']?[^,\\s"']+/gi, '$1=[REDACTED]')
      .replace(/\\beyJ[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}\\b/g, '[REDACTED_JWT]')
      .replace(/\\bAKIA[0-9A-Z]{16}\\b/g, '[REDACTED_AWS_KEY]')
      .slice(0, 1000);
  }
  function validateTask(task, now, workerId) {
    if (!task || task.type !== 'browser_console' || task.status !== 'leased' ||
        task.approved !== true || !task.approval || typeof task.approval.signature !== 'string' ||
        !task.approval.signature || !Number.isSafeInteger(task.approval.expiresAt) || task.approval.expiresAt <= now ||
        task.workerId !== workerId || !Number.isSafeInteger(task.leaseGeneration) || task.leaseGeneration < 1 ||
        task.maxRetries !== 0) return { ok: false, reason: 'dots_owner_approval_or_lease_invalid' };
    const spec = task.input && task.input.consoleAccess;
    if (!spec || spec.schema !== SCHEMA || spec.capability !== 'console.read' ||
        !Array.isArray(spec.operations) || spec.operations.length !== 1 || spec.operations[0] !== 'console.read' ||
        !Number.isSafeInteger(spec.tabId) || spec.tabId < 0 || !supportedOrigin(spec.origin) ||
        !Number.isSafeInteger(spec.issuedAt) || spec.issuedAt > now + 5000 ||
        !Number.isSafeInteger(spec.expiresAt) || spec.expiresAt <= now || spec.expiresAt > now + 900000 ||
        !Number.isSafeInteger(spec.durationMs) || spec.durationMs < 1000 || spec.durationMs > 120000 ||
        spec.expiresAt - spec.issuedAt > spec.durationMs + 1000 ||
        !Number.isSafeInteger(spec.maxEvents) || spec.maxEvents < 1 || spec.maxEvents > 50) {
      return { ok: false, reason: 'console_capability_scope_invalid' };
    }
    return { ok: true, spec };
  }
  function eventText(args) {
    if (!Array.isArray(args)) return '';
    return args.slice(0, 8).map(arg => {
      if (!arg || typeof arg !== 'object') return '';
      if (typeof arg.value === 'string') return arg.value;
      if (typeof arg.value === 'number' || typeof arg.value === 'boolean') return String(arg.value);
      if (arg.type === 'undefined') return 'undefined';
      return '';
    }).filter(Boolean).join(' ').slice(0, 1000);
  }

  function createConsoleOrchestrator(options) {
    const chrome = options.chrome;
    const fetchImpl = options.fetch || root.fetch.bind(root);
    const now = options.now || Date.now;
    const workerId = options.workerId || WORKER_ID;
    const storage = chrome.storage;
    let enabled = false;
    let active = null;
    let state = { status: 'DISABLED', reason: 'owner_disabled' };
    let polling = false;
    let finishing = false;
    let restoring = false;

    async function sessionGet(key) {
      const result = await storage.session.get(key);
      return result || {};
    }
    async function api(route, body) {
      const config = await sessionGet('dotsApiToken');
      const token = config.dotsApiToken;
      if (typeof token !== 'string' || token.length < 32) {
        const error = new Error('dots_token_missing'); error.code = 'DOTS_TOKEN_MISSING'; throw error;
      }
      const response = await fetchImpl(API + route, {
        method: 'POST',
        headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
        body: JSON.stringify(body || {}),
        cache: 'no-store',
        credentials: 'omit',
        signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(5000) : undefined
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.ok !== true) {
        const error = new Error(String(data.message || data.error || 'dots_api_rejected').slice(0, 180));
        error.code = data.error || 'DOTS_API_REJECTED'; error.status = response.status; throw error;
      }
      return data;
    }
    async function saveActive() {
      if (active) await storage.session.set({ [ACTIVE_KEY]: active });
      else await storage.session.remove(ACTIVE_KEY);
    }
    async function setResults(value) {
      await storage.session.set({ [RESULTS_KEY]: value });
    }
    async function detach(tabId) {
      if (!Number.isSafeInteger(tabId)) return;
      try { await chrome.debugger.detach({ tabId }); } catch {}
    }
    function setState(status, reason, extra) {
      state = Object.assign({ status, reason: reason || null, at: now() }, extra || {});
      if (typeof options.onState === 'function') options.onState(state);
      return state;
    }
    async function failTask(task, reason) {
      try {
        await api('/v1/tasks/' + encodeURIComponent(task.id) + '/fail', {
          workerId, leaseGeneration: task.leaseGeneration,
          error: reason, retryable: false
        });
      } catch {}
    }
    async function releaseTask(task, reason, delayMs) {
      try {
        await api('/v1/leases/release', {
          taskId: task.id, workerId, leaseGeneration: task.leaseGeneration,
          reason, delayMs: Math.max(0, Math.min(Number(delayMs || 0), 120000))
        });
      } catch {}
    }
    async function handleEvent(source, method, params) {
      if (!active || !source || source.tabId !== active.spec.tabId) return;
      if (now() >= active.spec.expiresAt) { await finish('completed', 'authorization_expired'); return; }
      let level = 'log', text = '';
      if (method === 'Runtime.consoleAPICalled') {
        level = String(params && params.type || 'log').slice(0, 24);
        text = eventText(params && params.args);
      } else if (method === 'Runtime.exceptionThrown') {
        level = 'exception';
        const details = params && params.exceptionDetails || {};
        const exception = details.exception || {};
        text = redact([details.text, typeof exception.value === 'string' ? exception.value : ''].filter(Boolean).join(': '));
      } else return;
      const event = { at: now(), level, text: redact(text) };
      active.events.push(event);
      if (active.events.length > active.spec.maxEvents) active.events = active.events.slice(-active.spec.maxEvents);
      await saveActive();
      if (typeof options.onEvent === 'function') options.onEvent(event);
      if (active.events.length >= active.spec.maxEvents) await finish('completed', 'max_events_reached');
    }
    async function attachLease(lease) {
      const tab = await chrome.tabs.get(lease.spec.tabId);
      let currentOrigin = null;
      try { currentOrigin = new URL(tab.url).origin; } catch {}
      if (currentOrigin !== lease.spec.origin) throw Object.assign(new Error('console_tab_origin_mismatch'), { code: 'CONSOLE_ORIGIN_MISMATCH' });
      await chrome.debugger.attach({ tabId: lease.spec.tabId }, '1.3');
      await chrome.debugger.sendCommand({ tabId: lease.spec.tabId }, 'Runtime.enable');
      active = lease;
      await saveActive();
      setState('ACTIVE', null, { taskId: lease.task.id, tabId: lease.spec.tabId, origin: lease.spec.origin, eventCount: lease.events.length, expiresAt: lease.spec.expiresAt });
    }
    async function tick() {
      if (!enabled || active || polling) return state;
      polling = true;
      try {
        const result = await api('/v1/leases/claim', { workerId, types: ['browser_console'] });
        const task = result.task;
        if (!task) { setState('IDLE', 'no_approved_console_task'); return state; }
        const checked = validateTask(task, now(), workerId);
        if (!checked.ok) {
          await failTask(task, checked.reason);
          setState('ABSTAIN', checked.reason, { taskId: task.id });
          return state;
        }
        const lease = { task, spec: checked.spec, events: [], startedAt: now(), workerId };
        try { await attachLease(lease); }
        catch (error) {
          await detach(checked.spec.tabId);
          await releaseTask(task, String(error.code || 'debugger_attach_failed'), 30000);
          setState('ABSTAIN', String(error.code || error.message || 'debugger_attach_failed').slice(0, 160), { taskId: task.id });
        }
      } catch (error) {
        setState('ABSTAIN', String(error.code || 'dots_unavailable').slice(0, 160));
      } finally { polling = false; }
      return state;
    }
    async function heartbeat() {
      if (!active || finishing) return state;
      if (now() >= active.spec.expiresAt) { await finish('completed', 'authorization_expired'); return state; }
      try {
        const result = await api('/v1/leases/heartbeat', {
          taskId: active.task.id, workerId, leaseGeneration: active.task.leaseGeneration, leaseMs: LEASE_MS
        });
        const task = result.task;
        if (!task || task.status !== 'leased' || task.workerId !== workerId ||
            task.leaseGeneration !== active.task.leaseGeneration) throw Object.assign(new Error('lease_fencing_mismatch'), { code: 'LEASE_FENCING_MISMATCH' });
        active.task = task;
        await saveActive();
        setState('ACTIVE', null, { taskId: task.id, tabId: active.spec.tabId, origin: active.spec.origin, eventCount: active.events.length, expiresAt: active.spec.expiresAt, leaseUntil: task.leaseUntil });
      } catch (error) {
        const tabId = active.spec.tabId;
        await detach(tabId);
        active = null;
        await saveActive();
        setState('ABSTAIN', String(error.code || 'heartbeat_unverified').slice(0, 160));
      }
      return state;
    }
    async function finish(resultStatus, reason) {
      if (!active || finishing) return state;
      finishing = true;
      const lease = active;
      await detach(lease.spec.tabId);
      try {
        await api('/v1/tasks/' + encodeURIComponent(lease.task.id) + '/complete', {
          workerId, leaseGeneration: lease.task.leaseGeneration,
          result: {
            schema: 'heavenzfire.browser.console-result.v1',
            status: resultStatus,
            reason: String(reason || '').slice(0, 120),
            eventCount: lease.events.length,
            startedAt: lease.startedAt,
            finishedAt: now()
          }
        });
        await setResults({ taskId: lease.task.id, status: resultStatus, reason: reason || null, events: lease.events.slice(0, lease.spec.maxEvents), capturedAt: now() });
        active = null;
        await saveActive();
        setState(resultStatus === 'revoked' ? 'REVOKED' : 'COMPLETED', reason, { taskId: lease.task.id, eventCount: lease.events.length });
      } catch (error) {
        active = null;
        await saveActive();
        setState('ABSTAIN', String(error.code || 'dots_completion_unverified').slice(0, 160), { taskId: lease.task.id });
      } finally { finishing = false; }
      return state;
    }
    async function restore() {
      if (restoring || active) return state;
      restoring = true;
      try {
        const stored = await sessionGet(ACTIVE_KEY);
        const lease = stored[ACTIVE_KEY];
        if (!lease) return tick();
        const checked = validateTask(lease.task, now(), workerId);
        if (!checked.ok || lease.spec.expiresAt <= now()) {
          await detach(lease.spec && lease.spec.tabId);
          active = null; await saveActive();
          setState('ABSTAIN', checked.reason || 'restored_console_authorization_expired');
          return state;
        }
        lease.spec = checked.spec;
        active = lease;
        const result = await api('/v1/leases/heartbeat', {
          taskId: lease.task.id, workerId, leaseGeneration: lease.task.leaseGeneration, leaseMs: LEASE_MS
        });
        if (!result.task || result.task.status !== 'leased' || result.task.workerId !== workerId ||
            result.task.leaseGeneration !== lease.task.leaseGeneration) throw Object.assign(new Error('lease_fencing_mismatch'), { code: 'LEASE_FENCING_MISMATCH' });
        lease.task = result.task;
        await attachLease(lease);
      } catch (error) {
        if (active) await detach(active.spec.tabId);
        active = null; await saveActive();
        setState('ABSTAIN', String(error.code || 'reconnect_unverified').slice(0, 160));
      } finally { restoring = false; }
      return state;
    }
    async function configure() {
      const config = await sessionGet(['consoleAccessEnabled', 'dotsApiToken']);
      enabled = config.consoleAccessEnabled === true && typeof config.dotsApiToken === 'string' && config.dotsApiToken.length >= 32;
      if (!enabled) {
        if (active) await finish('revoked', 'owner_disabled_console_access');
        else setState('DISABLED', 'owner_disabled_or_token_missing');
        return state;
      }
      return restore();
    }
    async function revoke(reason) {
      enabled = false;
      await storage.session.set({ consoleAccessEnabled: false });
      if (active) return finish('revoked', reason || 'owner_revoked_console_access');
      setState('REVOKED', reason || 'owner_revoked_console_access');
      return state;
    }
    async function clear() {
      const stored = await sessionGet(ACTIVE_KEY);
      if (active) { active.events = []; await saveActive(); }
      await storage.session.remove(RESULTS_KEY);
      return { ok: true, activeEventCount: active ? active.events.length : 0, hadStoredLease: !!stored[ACTIVE_KEY] };
    }
    async function status() {
      return Object.assign({}, state, { enabled, active: !!active, taskId: active ? active.task.id : state.taskId || null, eventCount: active ? active.events.length : state.eventCount || 0 });
    }
    async function results() {
      if (active) return { taskId: active.task.id, status: 'ACTIVE', events: active.events.slice(0, active.spec.maxEvents) };
      const stored = await sessionGet(RESULTS_KEY);
      return stored[RESULTS_KEY] || { status: state.status, events: [] };
    }
    chrome.debugger.onEvent.addListener((source, method, params) => { handleEvent(source, method, params).catch(() => {}); });
    chrome.debugger.onDetach.addListener(source => {
      if (active && source && source.tabId === active.spec.tabId && !finishing) {
        const lease = active;
        active = null;
        saveActive().catch(() => {});
        releaseTask(lease.task, 'debugger_detached', 30000).catch(() => {});
        setState('ABSTAIN', 'debugger_detached', { taskId: lease.task.id });
      }
    });
    async function start() {
      if (chrome.alarms && chrome.alarms.create) {
        chrome.alarms.create(POLL_ALARM, { periodInMinutes: 0.5 });
        chrome.alarms.create(HEARTBEAT_ALARM, { periodInMinutes: 0.5 });
      }
      return configure();
    }
    return Object.freeze({ start, configure, tick, heartbeat, restore, revoke, clear, status, results, handleEvent, finish });
  }

  root.createConsoleOrchestrator = createConsoleOrchestrator;
  root.HFConsoleOrchestratorPolicy = Object.freeze({ validateTask, redact, supportedOrigin, SCHEMA });
  if (typeof module !== 'undefined' && module.exports) module.exports = { createConsoleOrchestrator, validateTask, redact, supportedOrigin, SCHEMA };
})(typeof globalThis !== 'undefined' ? globalThis : this);
