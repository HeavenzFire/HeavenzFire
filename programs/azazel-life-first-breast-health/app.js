'use strict';

(function () {
  const STORAGE_KEY = 'azazel-life-first.awareness-dates.v1';
  const evidenceByRef = Object.freeze({
    'cdc-nbccedp': ['CDC NBCCEDP screening locator, reviewed 2026-12-19'],
    'hrsa-health-centers': ['HRSA Find a Health Center, reviewed 2026-12-19'],
    'united-way-211': ['United Way 211 directory, reviewed 2026-12-19'],
    'ride-united': ['United Way Ride United, reviewed 2026-12-19'],
    'acs-road-to-recovery': ['American Cancer Society Road To Recovery, reviewed 2026-12-19'],
    'texas-bccs': ['Texas HHS Breast and Cervical Cancer Services, reviewed 2026-12-19']
  });
  const core = window.AzazelLifeFirstCore;
  const logStatus = document.getElementById('log-status');
  const dateList = document.getElementById('date-list');
  const gateStatus = document.getElementById('gate-status');

  function readDates() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      const dates = raw === null ? [] : JSON.parse(raw);
      if (!Array.isArray(dates) || dates.some(value => typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))) {
        throw new Error('Stored date list is invalid.');
      }
      return dates;
    } catch (_) {
      logStatus.textContent = 'Local storage is unavailable or invalid. No date was saved.';
      return null;
    }
  }

  function renderDates() {
    const dates = readDates();
    dateList.replaceChildren();
    if (dates === null) return;
    dates.forEach(date => {
      const item = document.createElement('li');
      item.textContent = date;
      dateList.appendChild(item);
    });
    if (dates.length === 0) logStatus.textContent = 'No dates saved on this device.';
  }

  document.getElementById('log-date').addEventListener('click', function () {
    const dates = readDates();
    if (dates === null) return;
    try {
      const updated = core.addAwarenessDate(dates, new Date());
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
      logStatus.textContent = 'Date saved locally on this device. No answers or notes were stored.';
      renderDates();
    } catch (_) {
      logStatus.textContent = 'Could not save locally. No information was sent.';
    }
  });

  document.getElementById('clear-dates').addEventListener('click', function () {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
      logStatus.textContent = 'Local dates cleared from this browser profile.';
      renderDates();
    } catch (_) {
      logStatus.textContent = 'Browser storage could not be changed.';
    }
  });

  document.addEventListener('click', function (event) {
    const link = event.target.closest('a.outbound');
    if (!link) return;
    event.preventDefault();
    const refs = evidenceByRef[link.dataset.ref];
    const result = core.evaluateOutboundStep({
      action: 'resource.navigate',
      destination: link.href,
      evidence: refs ? { status: 'verified', refs: refs } : { status: 'not_run', refs: [] },
      userApproved: true,
      containsPHI: false,
      payment: false
    });
    if (result.decision !== 1) {
      gateStatus.textContent = 'Navigation held or blocked by the outbound gate (' + result.decision + '). No data was sent.';
      return;
    }
    gateStatus.textContent = 'Verified official resource; opening only the selected public information page. No health details are included.';
    window.open(result.destination, '_blank', 'noopener,noreferrer');
  });

  renderDates();
  if (!core) {
    gateStatus.textContent = 'Safety gate unavailable. All outbound navigation remains blocked.';
    document.querySelectorAll('a.outbound').forEach(link => link.addEventListener('click', event => event.preventDefault()));
  }
}());
