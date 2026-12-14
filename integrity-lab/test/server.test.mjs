import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "../server.mjs";

let server;
let origin;

test.before(async () => {
  server = createServer();
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  await new Promise((resolve, reject) =>
    server.close(error => error ? reject(error) : resolve())
  );
});

test("health endpoint is a real 200 response", async () => {
  const response = await fetch(origin + "/api/health");
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    ok: true,
    service: "integrity-lab"
  });
});

test("legitimate profile API remains reachable", async () => {
  const response = await fetch(origin + "/api/profile-test");
  assert.equal(response.status, 200);
  assert.equal((await response.json()).test, true);
});

test("legitimate POST echo preserves request body", async () => {
  const response = await fetch(origin + "/api/echo", {
    method: "POST",
    body: "negative-control"
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    received: "negative-control"
  });
});

test("telemetry collector records an actual arrival", async () => {
  await fetch(origin + "/__test/reset", { method: "POST" });
  const response = await fetch(origin + "/telemetry/flush", {
    method: "POST",
    body: "collector-control"
  });
  assert.equal(response.status, 204);
  const arrivals = await (await fetch(origin + "/__test/arrivals")).json();
  assert.equal(arrivals.length, 1);
  assert.equal(arrivals[0].path, "/telemetry/flush");
});

test("SSE endpoint emits a real event stream", async () => {
  const response = await fetch(origin + "/events");
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /text\/event-stream/);
  const body = await response.text();
  assert.match(body, /data: integrity-lab/);
});
