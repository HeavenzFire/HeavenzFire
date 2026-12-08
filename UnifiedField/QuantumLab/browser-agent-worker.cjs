const { chromium } = require('playwright-core');
const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const path = require('path');

function findChromeExecutable() {
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
  ];
  return candidates.find((p) => fs.existsSync(p));
}

function isPortOpen(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const sock = net.createConnection({ port, host });
    sock.setTimeout(200);
    sock.on('connect', () => { sock.destroy(); resolve(true); });
    sock.on('timeout', () => { sock.destroy(); resolve(false); });
    sock.on('error', () => { sock.destroy(); resolve(false); });
  });
}

async function runBrowserTask(job) {
  const start = Date.now();
  const stage = (name) => console.error(JSON.stringify({ event: "HF_BROWSER_STAGE", pid: process.pid, elapsed_ms: Date.now() - start, stage: name }));
  stage('worker.started');
  const executablePath = findChromeExecutable();
  if (!executablePath) throw new Error('Chrome/Edge executable not found on host');

  stage('port.check.start');
  const cdpReady = await isPortOpen(9222);
  stage(`port.check.done cdpReady=${cdpReady}`);
  let browser;
  if (cdpReady) {
    stage('cdp.connect.start');
    browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
    stage('cdp.connect.done');
  } else {
    stage('browser.launch.start');
    browser = await chromium.launch({
      executablePath,
      headless: job.headless !== false,
      args: [
        '--disable-gpu',
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-extensions',
        '--disable-background-networking',
        '--disable-blink-features=AutomationControlled'
      ]
    });
  }

  stage('browser.ready');
  stage('context.create.start');
  const context = cdpReady && browser.contexts()[0]
    ? browser.contexts()[0]
    : await browser.newContext({ viewport: { width: 1280, height: 800 } });
  stage('context.create.done');
  context.setDefaultTimeout(0);
  context.setDefaultNavigationTimeout(0);

  stage('page.create.start');
  const page = await context.newPage();
  stage('page.create.done');
  page.setDefaultTimeout(0);
  page.setDefaultNavigationTimeout(0);

  const stepLogs = [];
  const extracted = {};

  try {
    if (job.url) {
      stage('navigation.commit.start');
      await page.goto(job.url, { waitUntil: 'commit' });
      stage('navigation.commit.done');
      stage('navigation.domcontentloaded.start');
      await page.waitForLoadState('domcontentloaded');
      stage('navigation.domcontentloaded.done');
      const navigationTitle = await page.title();
      console.error(JSON.stringify({
        event: 'HF_BROWSER_NAVIGATED',
        pid: process.pid,
        url: page.url(),
        title: navigationTitle
      }));
      stepLogs.push({ action: 'goto', url: page.url(), title: navigationTitle });
    }

    for (const step of (job.actions || [])) {
      if (step.type === 'click') {
        await page.click(step.selector);
        stepLogs.push({ action: 'click', selector: step.selector });
      } else if (step.type === 'fill') {
        await page.fill(step.selector, String(step.value ?? ''));
        stepLogs.push({ action: 'fill', selector: step.selector });
      } else if (step.type === 'press') {
        await page.press(step.selector || 'body', step.key || 'Enter');
        stepLogs.push({ action: 'press', key: step.key || 'Enter' });
      } else if (step.type === 'wait') {
        if (step.selector) await page.waitForSelector(step.selector);
        else await new Promise((r) => setTimeout(r, Number(step.ms || 500)));
        stepLogs.push({ action: 'wait', target: step.selector || step.ms });
      } else if (step.type === 'extract_text') {
        stage('extract.text.start');
        const selector = step.selector || 'body';
        console.error(JSON.stringify({
          event: 'HF_BROWSER_PAGE',
          pid: process.pid,
          url: page.url(),
          selector
        }));
        let text;
        try {
          text = await page.locator(selector).innerText({ timeout: 0 });
        } catch (err) {
          console.error(JSON.stringify({
            event: 'HF_BROWSER_EXTRACT_ERROR',
            pid: process.pid,
            url: page.url(),
            selector,
            error: err.stack || err.message
          }));
          throw err;
        }
        stage('extract.text.done');
        extracted[step.key || step.selector || 'body'] = text.slice(0, 8000);
        stepLogs.push({ action: 'extract_text', key: step.key || 'body', chars: text.length });
      } else if (step.type === 'extract_links') {
        const links = await page.$$eval('a[href]', (els) =>
          els.slice(0, 50).map((a) => ({ text: (a.innerText || '').trim(), href: a.href }))
        );
        stage('extract.links.done');
        extracted[step.key || 'links'] = links;
        stepLogs.push({ action: 'extract_links', count: links.length });
      } else if (step.type === 'eval') {
        const val = await page.evaluate(step.script);
        extracted[step.key || 'eval'] = val;
        stepLogs.push({ action: 'eval', key: step.key || 'eval' });
      }
    }

    let screenshotPath = null;
    if (job.screenshot) {
      const shotDir = path.join(__dirname, 'reports', 'screenshots');
      fs.mkdirSync(shotDir, { recursive: true });
      screenshotPath = path.join(shotDir, `browser-${Date.now()}.png`);
      stage('screenshot.start');
      await page.screenshot({ path: screenshotPath, fullPage: Boolean(job.fullPage) });
      stage('screenshot.done');
    }

    const finalUrl = page.url();
    const finalTitle = await page.title();
    const payloadHash = crypto
      .createHash('sha256')
      .update(JSON.stringify({ finalUrl, finalTitle, extracted, stepLogs }))
      .digest('hex');

    return {
      worker_id: job.worker_id || 'WORKER-BROWSER-AGENT',
      mode: 'browser-task',
      pid: process.pid,
      attached_cdp: cdpReady,
      duration_ms: Date.now() - start,
      final_url: finalUrl,
      final_title: finalTitle,
      steps_executed: stepLogs,
      extracted,
      screenshot_path: screenshotPath,
      manifest_sha256: payloadHash
    };
  } finally {
    stage('cleanup.page.start');
    await page.close().catch(() => {});
    stage('cleanup.page.done');
    stage('cleanup.browser.start');
    if (!cdpReady) await browser.close().catch(() => {});
    stage('cleanup.browser.done');
  }
}

if (require.main === module) {
  const rawArg = process.argv[2];
  const job = rawArg ? JSON.parse(Buffer.from(rawArg, 'base64').toString('utf8')) : {};
  runBrowserTask(job)
    .then((res) => {
      if (process.send) process.send(res);
      else console.log(JSON.stringify(res, null, 2));
      process.exit(0);
    })
    .catch((err) => {
      const fail = { worker_id: 'WORKER-BROWSER-AGENT', mode: 'browser-task', error: err.message };
      if (process.send) process.send(fail);
      else console.error(JSON.stringify(fail));
      process.exit(1);
    });
}

module.exports = { runBrowserTask };