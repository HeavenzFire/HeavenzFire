import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFile, mkdir, writeFile, appendFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = process.cwd();
const harnessPath = resolve(root, "tests/integrity-gatekeeper/1.3.0/harness.html");
const userscriptPath = resolve(root, "userscripts/integrity-gatekeeper/1.3.0/heavenzfire-integrity-gatekeeper.user.js");
const resultsDir = resolve(root, "test-results/gatekeeper-v1.3.0");
await mkdir(resultsDir, { recursive: true });

const server = createServer(async (req, res) => {
  if (req.url?.startsWith("/__gatekeeper_privacy_test")) {
    res.writeHead(204, { "cache-control": "no-store" });
    res.end();
    return;
  }
  if (req.url === "/__gatekeeper_health") {
    res.writeHead(200, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
    res.end("native-fetch-ok");
    return;
  }
  if (req.url === "/" || req.url === "/harness.html") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    res.end(await readFile(harnessPath));
    return;
  }
  res.writeHead(404); res.end("not found");
});
await new Promise(resolveListen => server.listen(4173, "127.0.0.1", resolveListen));

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext();
let mockedFacebookRouteHits = 0;
await context.route("https://www.facebook.com/tr/**", async route => {
  mockedFacebookRouteHits++;
  await route.fulfill({ status: 200, contentType: "text/plain", headers: { "access-control-allow-origin": "*" }, body: "route-intercepted" });
});
await context.route("http://127.0.0.1:4174/**", async route => {
  await route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>cross-origin fixture</title>" });
});
const page = await context.newPage();
const consoleErrors = [];
const pageErrors = [];
page.on("console", msg => { if (msg.type() === "error") consoleErrors.push(msg.text()); });
page.on("pageerror", error => pageErrors.push(String(error)));
try {
  await page.addInitScript({ path: userscriptPath });
  await page.goto("http://127.0.0.1:4173/harness.html", { waitUntil: "domcontentloaded" });
  await page.locator("#run").click();
  await page.waitForFunction(() => {
    const text = document.querySelector("#report")?.textContent || "";
    return text.includes('"passed"') && text.includes('"total"');
  }, null, { timeout: 15000 });
  const harness = JSON.parse(await page.locator("#report").textContent());
  const routeHitsBeforeToggle = mockedFacebookRouteHits;
  const nativeStatus = await page.evaluate(async () => {
    window.__HF_IGK__.disable("playwright-kill-switch-acceptance");
    const response = await fetch("https://www.facebook.com/tr/?id=kill-switch");
    return response.status;
  });
  const routeHitsAfterDisabledRequest = mockedFacebookRouteHits;
  const blockedStatus = await page.evaluate(async () => {
    window.__HF_IGK__.enable();
    const response = await fetch("https://www.facebook.com/tr/?id=reenabled");
    return response.status;
  });
  const routeHitsAfterReenabledRequest = mockedFacebookRouteHits;
  const killSwitch = { nativeStatus, blockedStatus };
  const routeEvidence = {
    disabledRequestReachedPlaywrightRoute: routeHitsAfterDisabledRequest === routeHitsBeforeToggle + 1,
    reenabledSyntheticResponseBypassedPlaywrightRoute: routeHitsAfterReenabledRequest === routeHitsAfterDisabledRequest,
    boundary: "PLAYWRIGHT_ROUTE_INTERCEPTION_ONLY"
  };
  const killSwitchPassed = killSwitch.nativeStatus === 200 &&
    killSwitch.blockedStatus === 204 &&
    routeEvidence.disabledRequestReachedPlaywrightRoute &&
    routeEvidence.reenabledSyntheticResponseBypassedPlaywrightRoute;
  const report = {
    suite: "Gatekeeper v1.3.0 Chromium acceptance",
    browser: await browser.version(),
    harnessPassed: harness.passed,
    harnessTotal: harness.total,
    harnessTests: harness,
    killSwitch,
    killSwitchPassed,
    routeEvidence,
    mockedFacebookRouteHits,
    networkBoundary: "PLAYWRIGHT_ROUTE_INTERCEPTION_ONLY",
    zeroTelemetryProof: "NOT_ESTABLISHED",
    consoleErrors,
    pageErrors,
    result: harness.passed === harness.total && killSwitchPassed && pageErrors.length === 0 ? "PASS" : "FAIL",
    measuredAt: new Date().toISOString()
  };
  const json = JSON.stringify(report, null, 2);
  await writeFile(resolve(resultsDir, "acceptance-results.json"), json);
  await page.screenshot({ path: resolve(resultsDir, "acceptance-harness.png"), fullPage: true });
  console.log(json);
  if (process.env.GITHUB_STEP_SUMMARY) {
    await appendFile(process.env.GITHUB_STEP_SUMMARY,
      "\n## Gatekeeper v1.3.0 Chromium acceptance\n\n" +
      "- Result: **" + report.result + "**\n- Harness: **" + harness.passed + "/" + harness.total + "**\n" +
      "- Kill switch: **" + (killSwitchPassed ? "PASS" : "FAIL") + "** (disabled fetch " + killSwitch.nativeStatus + ", re-enabled fetch " + killSwitch.blockedStatus + ")\n" +
      "- Page errors: **" + pageErrors.length + "**\n");
  }
  if (report.result !== "PASS") process.exitCode = 1;
} finally {
  await browser.close();
  await new Promise(resolveClose => server.close(resolveClose));
}