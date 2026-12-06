'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = __dirname;
const studioDir = path.join(root, 'invocation-studio');
const html = fs.readFileSync(path.join(studioDir, 'index.html'), 'utf8');
const server = fs.readFileSync(path.join(root, '..', 'UnifiedField-Dashboard-Server.cjs'), 'utf8');
const dashboard = fs.readFileSync(path.join(root, '..', 'UnifiedField-Dashboard.html'), 'utf8');
const registry = require('./registry.json');
const atlas = require('./profiles.json');

function scriptSource() {
  const match = html.match(/<script>([\s\S]*?)<\/script>/i);
  assert.ok(match, 'Invocation Studio script must exist');
  return match[1];
}

class Element {
  constructor(tag = 'div') {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.listeners = {};
    this.attributes = {};
    this.style = {};
    this.value = '';
    this.textContent = '';
    this.disabled = false;
    this.className = '';
    this.download = '';
    this.href = '';
  }
  append(...items) { this.children.push(...items); }
  replaceChildren(...items) { this.children = [...items]; }
  setAttribute(key, value) { this.attributes[key] = String(value); }
  addEventListener(name, callback) {
    (this.listeners[name] ||= []).push(callback);
  }
  dispatch(name) {
    for (const callback of this.listeners[name] || []) callback({ target: this });
  }
  click() { this.dispatch('click'); }
  select() {}
}

function createHarness() {
  const elements = new Map();
  const document = {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, new Element());
      return elements.get(id);
    },
    createElement(tag) { return new Element(tag); },
    execCommand() { return true; }
  };
  const writes = [];
  const downloads = [];
  const sandbox = {
    document,
    navigator: { clipboard: { writeText: async text => writes.push(text) } },
    fetch: async url => {
      if (url === './registry.json') return { ok: true, json: async () => registry };
      if (url === './profiles.json') return { ok: true, json: async () => atlas };
      throw new Error('Unexpected fetch: ' + url);
    },
    Blob: class BlobMock { constructor(parts, options) { this.parts = parts; this.options = options; } },
    URL: {
      createObjectURL(blob) { downloads.push(blob); return 'blob:invocation-test'; },
      revokeObjectURL() {}
    },
    setTimeout() {},
    console
  };
  return { elements, writes, downloads, sandbox };
}

test('Invocation Studio is mounted through the loopback dashboard with an explicit navigation link', () => {
  assert.match(dashboard, /href="\/invocation-studio\/"/);
  assert.match(server, /\/invocation-studio\/index\.html/);
  assert.match(server, /\/invocation-studio\/registry\.json/);
  assert.match(server, /\/invocation-studio\/profiles\.json/);
  assert.match(server, /X-Content-Type-Options/);
  assert.match(server, /frame-ancestors 'self'/);
});

test('static page has no third-party scripts, remote API calls, or network submission controls', () => {
  assert.doesNotMatch(html, /<script[^>]+src=/i);
  assert.doesNotMatch(html, /https?:\/\/(?!127\.0\.0\.1)/i);
  assert.doesNotMatch(html, /\bXMLHttpRequest\b|\bWebSocket\b|sendBeacon|fetch\(['"]https?:/i);
  assert.match(html, /does not summon, contact, command, bind/i);
});

test('embedded client JavaScript parses', () => {
  assert.doesNotThrow(() => new vm.Script(scriptSource()));
});

test('loads all 72 records and displays a source-indexed first profile', async () => {
  const h = createHarness();
  vm.runInNewContext(scriptSource(), h.sandbox);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.elements.get('roster').children.length, 72);
  assert.equal(h.elements.get('name').textContent, registry.records[0].name);
  assert.equal(h.elements.get('number').textContent, '01');
  assert.match(h.elements.get('description').textContent, /Composite cat/);
  assert.equal(h.elements.get('rank').children.length > 1, true);
});

test('search and rank filters narrow the catalogue without losing the selected profile', async () => {
  const h = createHarness();
  vm.runInNewContext(scriptSource(), h.sandbox);
  await new Promise(resolve => setImmediate(resolve));
  const search = h.elements.get('search');
  search.value = 'Agares';
  search.dispatch('input');
  assert.equal(h.elements.get('roster').children.length, 1);
  assert.match(h.elements.get('roster').children[0].children[0].textContent, /Agares/);
  search.value = '';
  search.dispatch('input');
  const rank = h.elements.get('rank');
  rank.value = 'King';
  rank.dispatch('change');
  assert.equal(h.elements.get('roster').children.length, 9);
});

test('selection composes reflective, poetic, and source-study text; copy and save actions work', async () => {
  const h = createHarness();
  vm.runInNewContext(scriptSource(), h.sandbox);
  await new Promise(resolve => setImmediate(resolve));
  h.sandbox.document.getElementById('intent').value = 'patience and clear thinking';
  h.sandbox.document.getElementById('boundary').value = 'I will act without coercion or harm.';
  h.elements.get('compose').click();
  assert.match(h.elements.get('output').value, /patience and clear thinking/);
  assert.match(h.elements.get('output').value, /responsibility/);
  h.elements.get('copy').click();
  await Promise.resolve();
  assert.equal(h.writes.length, 1);
  assert.match(h.writes[0], /patience and clear thinking/);
  h.sandbox.document.getElementById('voice').value = 'poetic';
  h.elements.get('compose').click();
  assert.match(h.elements.get('output').value, /mirror, not a master/);
  h.sandbox.document.getElementById('voice').value = 'study';
  h.elements.get('compose').click();
  assert.match(h.elements.get('output').value, /SOURCE NOTE/);
  h.elements.get('download').click();
  assert.equal(h.downloads.length, 1);
  assert.equal(h.downloads[0].options.type, 'text/plain;charset=utf-8');
});

test('all profiles are matched by stable identifier and contain interpretation boundaries', () => {
  assert.equal(atlas.records.length, 72);
  for (const record of registry.records) {
    const profile = atlas.records.find(item => item.id === record.id);
    assert.ok(profile, record.id);
    assert.ok(profile.interpretationBoundary.includes('No operational ritual'));
  }
});
