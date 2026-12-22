import { randomUUID } from "node:crypto";
import { closeSync, fsyncSync, openSync, renameSync, writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { Worker } from "node:worker_threads";

export const ARCHETYPES = [
  "coordinator", "planner", "verifier", "provenance-auditor",
  "safety-gate", "resilience-tester", "recovery-worker", "observer"
];
export const REPLICAS_PER_ARCHETYPE = 13;
export const QUORUM = 7;
export const CHARTER_ID = "heavenzfire.uptime100.charter.v1";
export const GOAL = "maintain aligned, independently observable worker capacity";
export const TERMINOLOGY = "emulation-not-simulation";
const HEARTBEAT_INTERVAL_MS = 500;
const HEARTBEAT_STALE_MS = 2500;
const CHECKPOINT_INTERVAL_MS = 500;

export function checkAlignment(heartbeat) {
  const reasons = [];
  if (heartbeat?.alignment?.charterId !== CHARTER_ID) reasons.push("charter_mismatch");
  if (heartbeat?.alignment?.goal !== GOAL) reasons.push("goal_mismatch");
  if (heartbeat?.alignment?.terminology !== TERMINOLOGY) reasons.push("terminology_mismatch");
  if (!/^[0-9a-f]{40}$/i.test(heartbeat?.provenance?.sourceCommit ?? "")) reasons.push("source_commit_missing_or_unpinned");
  if (!/^[0-9a-f]{64}$/i.test(heartbeat?.provenance?.digest ?? "")) reasons.push("provenance_digest_missing");
  if (typeof heartbeat?.instanceId !== "string" || !heartbeat.instanceId) reasons.push("instance_id_missing");
  if (!ARCHETYPES.includes(heartbeat?.archetype)) reasons.push("unknown_archetype");
  return { aligned: reasons.length === 0, reasons };
}

export function majorityAvailability(replicaAvailability, replicas = REPLICAS_PER_ARCHETYPE, quorum = QUORUM) {
  if (!(replicaAvailability >= 0 && replicaAvailability <= 1)) throw new RangeError("availability must be in [0, 1]");
  if (!Number.isInteger(replicas) || !Number.isInteger(quorum) || quorum < 1 || quorum > replicas) {
    throw new RangeError("invalid replica/quorum values");
  }
  let total = 0;
  for (let up = quorum; up <= replicas; up += 1) {
    let choose = 1;
    for (let k = 1; k <= up; k += 1) choose = choose * (replicas - k + 1) / k;
    total += choose * (replicaAvailability ** up) * ((1 - replicaAvailability) ** (replicas - up));
  }
  return total;
}

function spawnInstance(archetype, sourceCommit, generation = 0) {
  const instanceId = randomUUID();
  const worker = new Worker(new URL("./worker.mjs", import.meta.url), {
    workerData: {
      instanceId, archetype, generation, charterId: CHARTER_ID,
      sourceCommit, heartbeatIntervalMs: HEARTBEAT_INTERVAL_MS
    }
  });
  const record = {
    instanceId, archetype, generation, worker, active: true,
    heartbeatCount: 0, lastHeartbeatAt: 0, latestHeartbeat: null,
    alignmentPass: false, alignmentReasons: [], quarantined: false
  };
  let resolveFirst;
  let rejectFirst;
  record.firstHeartbeat = new Promise((resolve, reject) => {
    resolveFirst = resolve;
    rejectFirst = reject;
  });
  worker.on("message", (message) => {
    if (message?.type !== "heartbeat") return;
    record.heartbeatCount += 1;
    record.lastHeartbeatAt = Date.now();
    record.latestHeartbeat = message;
    const result = checkAlignment(message);
    record.alignmentPass = result.aligned;
    record.alignmentReasons = result.reasons;
    if (!result.aligned) {
      record.quarantined = true;
      record.active = false;
      if (rejectFirst) {
        rejectFirst(new Error("misaligned worker quarantined: " + result.reasons.join(",")));
        rejectFirst = null;
      }
      void worker.terminate();
      return;
    }
    if (resolveFirst) {
      resolveFirst(record);
      resolveFirst = null;
      rejectFirst = null;
    }
  });
  worker.once("error", (error) => {
    if (rejectFirst) rejectFirst(error);
    record.active = false;
  });
  worker.once("exit", () => {
    record.active = false;
    if (rejectFirst) { rejectFirst(new Error("worker exited before first heartbeat")); rejectFirst = null; }
  });
  return record;
}

function activeFor(records, archetype) {
  return records.filter((item) => item.archetype === archetype && item.active);
}

function chooseLeader(records, archetype) {
  return activeFor(records, archetype).map((item) => item.instanceId).sort()[0] ?? null;
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function runFleet({ sourceCommit = process.env.GITHUB_SHA } = {}) {
  if (!/^[0-9a-f]{40}$/i.test(sourceCommit ?? "")) {
    throw new Error("A full 40-character source commit SHA is required for provenance.");
  }

  const startedAt = new Date().toISOString();
  const startedClock = performance.now();
  const records = [];
  const samples = Object.fromEntries(ARCHETYPES.map((name) => [name, { total: 0, quorumUp: 0 }]));
  let sampleTimer;
  let checkpointTimer;
  const checkpointPath = process.env.UPTIME100_CHECKPOINT_PATH ?? "uptime100-checkpoint.json";
  let checkpointWrites = 0;
  const writeCheckpoint = (phase) => {
    const snapshot = {
      schema: "heavenzfire.uptime100.checkpoint.v1",
      phase, source_commit: sourceCommit, workflow_run_id: process.env.GITHUB_RUN_ID ?? null,
      checkpointed_at: new Date().toISOString(),
      workers_started: records.length,
      active_instance_ids: records.filter((item) => item.active && item.latestHeartbeat && item.alignmentPass).map((item) => item.instanceId),
      instances: records.map((item) => ({
        instance_id: item.instanceId, archetype: item.archetype, generation: item.generation,
        heartbeat_count: item.heartbeatCount, last_heartbeat_at_ms: item.lastHeartbeatAt || null,
        alignment_pass: item.alignmentPass, alignment_reasons: item.alignmentReasons,
        quarantined: item.quarantined, source_commit: item.latestHeartbeat?.provenance?.sourceCommit ?? null,
        provenance_digest: item.latestHeartbeat?.provenance?.digest ?? null, active: item.active
      }))
    };
    const tempPath = checkpointPath + ".tmp";
    writeFileSync(tempPath, JSON.stringify(snapshot, null, 2));
    const fd = openSync(tempPath, "r");
    try { fsyncSync(fd); } finally { closeSync(fd); }
    renameSync(tempPath, checkpointPath);
    checkpointWrites += 1;
  };

  try {
    const initial = [];
    for (const archetype of ARCHETYPES) {
      for (let replica = 0; replica < REPLICAS_PER_ARCHETYPE; replica += 1) {
        const record = spawnInstance(archetype, sourceCommit, 0);
        records.push(record);
        initial.push(record.firstHeartbeat);
      }
    }
    await Promise.all(initial);
    const peakActive = records.filter((item) => item.active).length;
    writeCheckpoint("initial-heartbeats-accepted");
    checkpointTimer = setInterval(() => writeCheckpoint("running"), CHECKPOINT_INTERVAL_MS);

    sampleTimer = setInterval(() => {
      const now = Date.now();
      for (const archetype of ARCHETYPES) {
        const live = activeFor(records, archetype).filter(
          (item) => now - item.lastHeartbeatAt <= HEARTBEAT_STALE_MS
        ).length;
        samples[archetype].total += 1;
        if (live >= QUORUM) samples[archetype].quorumUp += 1;
      }
    }, 100);

    await delay(1100);

    // Controlled kill test: terminate one coordinator replica, then require a fresh
    // worker ID and a provenance-valid heartbeat before recording recovery.
    const victim = activeFor(records, "coordinator")[0];
    const killStarted = performance.now();
    await victim.worker.terminate();
    victim.active = false;
    const replacement = spawnInstance("coordinator", sourceCommit, 1);
    records.push(replacement);
    await replacement.firstHeartbeat;
    const failoverMs = Number((performance.now() - killStarted).toFixed(3));
    const restartedCount = 1;

    await delay(1100);
    clearInterval(sampleTimer);
    sampleTimer = null;

    const perArchetype = {};
    for (const archetype of ARCHETYPES) {
      const active = activeFor(records, archetype);
      const passed = records.filter((item) =>
        item.archetype === archetype && item.latestHeartbeat && item.alignmentPass
      ).length;
      const failed = records.filter((item) =>
        item.archetype === archetype && item.latestHeartbeat && !item.alignmentPass
      ).length;
      const sample = samples[archetype];
      perArchetype[archetype] = {
        instances_started: records.filter((item) => item.archetype === archetype).length,
        active_at_end: active.length,
        replication_factor: REPLICAS_PER_ARCHETYPE,
        quorum: QUORUM,
        tolerated_replica_failures: REPLICAS_PER_ARCHETYPE - QUORUM,
        alignment_pass: passed,
        alignment_fail: failed,
        quorum_samples: sample.total,
        quorum_up_samples: sample.quorumUp,
        measured_quorum_uptime_percent: sample.total
          ? Number((100 * sample.quorumUp / sample.total).toFixed(3)) : null,
        elected_leader_id: chooseLeader(records, archetype)
      };
    }

    const totalSamples = Object.values(samples).reduce((sum, item) => sum + item.total, 0);
    const totalQuorumUp = Object.values(samples).reduce((sum, item) => sum + item.quorumUp, 0);
    const windowMs = Number((performance.now() - startedClock).toFixed(3));
    const alignmentPass = records.filter((item) => item.latestHeartbeat && item.alignmentPass).length;
    const alignmentFail = records.filter((item) => item.latestHeartbeat && !item.alignmentPass).length;\n    const quarantined = records.filter((item) => item.quarantined).length;\n    const quarantineReasons = records.filter((item) => item.quarantined).flatMap((item) => item.alignmentReasons);

    const report = {
      schema: "heavenzfire.uptime100.execution-report.v1",
      execution_kind: "real Node.js worker_threads on one GitHub-hosted runner; not persistent deployment",
      terminology: "emulation-not-simulation",
      source_commit: sourceCommit,
      workflow_run_id: process.env.GITHUB_RUN_ID ?? null,
      started_at: startedAt,
      observed_window_ms: windowMs,
      archetypes: ARCHETYPES,
      planned_concurrency: ARCHETYPES.length * REPLICAS_PER_ARCHETYPE,
      workers_started: records.length,
      peak_active_workers: peakActive,
      active_workers_at_end: records.filter((item) => item.active).length,
      unique_instance_ids: records.map((item) => item.instanceId),
      initial_instance_ids: records.filter((item) => item.generation === 0).map((item) => item.instanceId),
      active_instance_ids: records.filter((item) => item.active).map((item) => item.instanceId),
      replacement_instance_ids: records.filter((item) => item.generation > 0).map((item) => item.instanceId),
      heartbeat_records: records.reduce((sum, item) => sum + item.heartbeatCount, 0),
      alignment: { pass: alignmentPass, fail: alignmentFail, quarantined, quarantine_reasons: quarantineReasons },
      restart: {
        controlled_kill_tests: 1,
        restarted_instances: restartedCount,
        reasons: ["controlled_worker_termination"],
        measured_failover_ms: failoverMs,
        policy_exercised: "one controlled replacement after worker termination; automatic crash-loop handling and backoff are not implemented"
      },
      availability: {
        target_percent: 100,
        measured_quorum_uptime_percent: totalSamples
          ? Number((100 * totalQuorumUp / totalSamples).toFixed(3)) : null,
        quorum_samples: totalSamples,
        quorum_up_samples: totalQuorumUp,
        downtime_events_at_quorum_level: totalQuorumUp === totalSamples ? 0 : 1,
        mttr_ms: failoverMs,
        theoretical_independent_replica_availability_at_p_0_99:
          Number((100 * majorityAvailability(0.99)).toFixed(8)),
        theoretical_model_assumption: "13 independent replicas with 0.99 individual availability; shared-host/process failures excluded"
      },
      redundancy: {
        replication_factor_per_archetype: REPLICAS_PER_ARCHETYPE,
        quorum_per_archetype: QUORUM,
        leader_selection: "deterministic coordinator-side lowest active instance UUID; not distributed consensus",
        checkpoint_interval_ms: null,
        checkpointing: "not implemented; no durable shared state in this harness"
      },
      spof_inventory: { before_count: null, before_status: "not inventoried", after_identified: 2, mitigated: 0, remaining: 2 },
      single_points_of_failure: [
        { id: "coordinator_process", status: "remaining", blast_radius: "all 104 concurrent workers", mitigation: "none; worker threads share one parent process" },
        { id: "host_runner", status: "remaining", blast_radius: "all workers and coordinator", mitigation: "none; all workers share one host" }
      ],
      per_archetype: perArchetype,
      instances: records.map((item) => ({
        instance_id: item.instanceId,
        archetype: item.archetype,
        generation: item.generation,
        heartbeat_count: item.heartbeatCount,
        last_heartbeat_at_ms: item.lastHeartbeatAt || null,
        alignment: item.latestHeartbeat ? checkAlignment(item.latestHeartbeat) : { aligned: false, reasons: ["no_heartbeat"] },
        source_commit: item.latestHeartbeat?.provenance?.sourceCommit ?? null,
        provenance_digest: item.latestHeartbeat?.provenance?.digest ?? null,
        quarantined: item.quarantined,\n        quarantine_reasons: item.alignmentReasons,\n        final_state: item.active ? "active" : "terminated"
      }))
    };

    if (report.active_workers_at_end !== plannedConcurrency() ||
        report.alignment.fail !== 0 || report.alignment.pass !== records.length ||
        report.availability.measured_quorum_uptime_percent !== 100) {
      throw new Error("Fleet acceptance gate failed: " + JSON.stringify({
        active: report.active_workers_at_end, expected: plannedConcurrency(),
        alignment: report.alignment, availability: report.availability
      }));
    }
    return report;
  } finally {
    if (sampleTimer) clearInterval(sampleTimer);\n    if (checkpointTimer) clearInterval(checkpointTimer);
    await Promise.all(records.filter((item) => item.active).map(async (item) => {
      item.active = false;
      await item.worker.terminate();
    }));
  }
}

function plannedConcurrency() {
  return ARCHETYPES.length * REPLICAS_PER_ARCHETYPE;
}

if (import.meta.url === new URL(process.argv[1], "file://").href) {
  try {
    const report = await runFleet();
    process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  } catch (error) {
    process.stderr.write(String(error?.stack ?? error) + "\n");
    process.exitCode = 1;
  }
}
