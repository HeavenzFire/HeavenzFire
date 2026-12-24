import { createHash } from "node:crypto";
import { parentPort, workerData } from "node:worker_threads";

const {
  instanceId, archetype, charterId, sourceCommit, heartbeatIntervalMs
} = workerData;

const goal = "maintain aligned, independently observable worker capacity";
const terminology = "emulation-not-simulation";
const provenanceDigest = createHash("sha256")
  .update([instanceId, archetype, charterId, sourceCommit, goal, terminology].join("|"))
  .digest("hex");

let sequence = 0;
const heartbeat = () => {
  sequence += 1;
  parentPort.postMessage({
    type: "heartbeat",
    instanceId,
    archetype,
    sequence,
    observedAt: Date.now(),
    alignment: { charterId, goal, terminology },
    provenance: { sourceCommit, digest: provenanceDigest }
  });
};

parentPort.postMessage({ type: "ready", instanceId, archetype });
heartbeat();
const timer = setInterval(heartbeat, heartbeatIntervalMs);

parentPort.on("message", (message) => {
  if (message?.type === "stop") {
    clearInterval(timer);
    parentPort.postMessage({ type: "stopped", instanceId });
    parentPort.close();
  }
});
