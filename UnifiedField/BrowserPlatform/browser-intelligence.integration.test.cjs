'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');

const APP_ROOT = path.resolve(__dirname, '../BrowserBridge/intelligence');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

test('real Chromium coordinates two tabs through one SharedWorker and streams to both', { timeout: 60000 }, async t => {
  let inferenceRequests = 0;
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (req.method === 'POST' && url.pathname === '/api/inf') {
      inferenceRequests++;
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const payload = JSON.parse(raw);
      assert.equal(payload.messages[0].content, 'shared browser request');
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store' });
      await delay(250);
      res.write('data: {"choices":[{"delta":{"content":"hello "}}]}\n\n');
      await delay(80);
      res.write('data: {"choices":[{"delta":{"content":"world"}}]}\n\n');
      res.end('data: [DONE]\n\n');
      return;
    }
    const pathname = url.pathname === '/intelligence' || url.pathname === '/intelligence/'
      ? 'index.html'
      : url.pathname.startsWith('/intelligence/') ? decodeURIComponent(url.pathname.slice('/intelligence/'.length)) : null;
    if (pathname === null) { res.writeHead(404); return res.end('not found'); }
    const file = path.resolve(APP_ROOT, pathname);
    if (!file.startsWith(APP_ROOT + path.sep)) { res.writeHead(403); return res.end(); }
    try {
      const content = await fs.readFile(file);
      res.writeHead(200, {
        'content-type': (MIME[path.extname(file)] || 'application/octet-stream') + '; charset=utf-8',
        'cache-control': pathname === 'index.html' || pathname === 'sw.js' ? 'no-cache' : 'public, max-age=60'
      });
      res.end(content);
    } catch {
      res.writeHead(404);
      res.end('not found');
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port + '/intelligence/';
  const browser = await chromium.launch({ headless: true });
  t.after(async () => {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  });

  const context = await browser.newContext();
  const pages = [await context.newPage(), await context.newPage()];
  for (const page of pages) {
    await page.addInitScript(() => {
      window.__hfCrossTab = [];
      window.addEventListener('hf:cross-tab', event => window.__hfCrossTab.push(event.detail));
    });
    await page.goto(base);
    await page.waitForFunction(() => document.getElementById('runtime-state')?.textContent.includes('Coordinator ready'), null, { timeout: 10000 });
    await page.waitForFunction(() => window.__HF_INTELLIGENCE_UI_READY__ === true, null, { timeout: 10000 });
    assert.equal(await page.locator('#lcp-value').count(), 1);
    const aspect = await page.locator('#result-stage').evaluate(element => getComputedStyle(element).aspectRatio);
    assert.equal(aspect, '16 / 7');
    const initialCls = Number(await page.locator('#cls-value').textContent());
    assert.ok(Number.isFinite(initialCls) && initialCls <= 0.01, 'reserved app shell should remain at effectively zero CLS');
    const registration = await page.evaluate(() => navigator.serviceWorker.getRegistration().then(value => Boolean(value)));
    assert.equal(registration, true);
  }

  for (const page of pages) {
    await page.locator('#query').fill('shared browser request');
    await page.locator('#submit-query').click();
  }
  await Promise.all(pages.map(page => page.waitForFunction(
    () => document.getElementById('request-state')?.textContent === 'Completed',
    null,
    { timeout: 15000 }
  )));
  assert.equal(inferenceRequests, 1, 'identical payloads across tabs must share one inference fetch');
  assert.deepEqual(await Promise.all(pages.map(page => page.locator('#result').textContent())), ['hello world', 'hello world']);
  const finalCls = await Promise.all(pages.map(page => page.locator('#cls-value').textContent()));
  assert.ok(finalCls.every(value => Number(value) <= 0.01), 'streaming output must not introduce layout shift');
  await pages[1].waitForFunction(() => window.__hfCrossTab.some(event => event?.type === 'GENERATION_COMPLETE'), null, { timeout: 5000 });
  const cacheNames = await pages[0].evaluate(() => caches.keys());
  assert.ok(cacheNames.some(name => name === 'heavenzfire-browser-intelligence-v2'));
  await context.close();
});
