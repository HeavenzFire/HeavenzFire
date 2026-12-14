# Azazel Motor Engine (W4-7)

Deterministic virtual motor-control layer for the Azazel embodied-rig stack.

## Scope and honest capability boundary

This package computes movement intent and rig state. It does **not** drive motors, send commands to hardware, capture sensors, render a 3D avatar, or claim biological/physical embodiment. `physicalActuationEnabled` is permanently false in this implementation. A future device adapter must be a separate reviewed module with independent emergency-stop, watchdog, force/velocity limits, operator consent, and hardware-in-the-loop evidence.

## Modules

- **Gesture DSL 1.0:** declarative JSON steps; allowlisted `hand`, `face`, `gaze`, `locomotion`, and `ik` operations; no eval, scripts, network, or arbitrary tool invocation.
- **IK:** 3D FABRIK position solver, fixed root, bounded iterations, explicit residual/reachability result.
- **Locomotion:** deterministic gait phase and paired-leg targets; normalized virtual joint outputs.
- **Hands:** five fingers × four normalized joint channels per hand.
- **Face/lip sync:** composable facial action-unit channels, jaw blend, gaze weighting, and viseme stream labels (not a phoneme recognizer or audio renderer).
- **Balance:** center-of-mass check against support-polygon bounds and bounded correction suggestion. This is a conservative controller primitive, not validated whole-body dynamics.
- **Agent API:** in-process capability API with command allowlist, rate limit, pause/resume/cancel, state and event snapshots.
- **Latency:** explicit target budgets in milliseconds. Runtime measurements are reported; budgets are targets, not claimed benchmark results.

## Gesture example

```json
{
  "version": "1.0",
  "name": "greet",
  "steps": [
    {"op":"hand","params":{"side":"right","pose":{
      "thumb":[0.1,0.1,0,0],"index":[0.8,0.8,0.8,0.6],
      "middle":[0.8,0.8,0.8,0.6],"ring":[0.8,0.8,0.8,0.6],
      "little":[0.8,0.8,0.8,0.6]
    }}},
    {"op":"face","params":{"units":{"AU12":0.7,"AU06":0.3},"viseme":"sil"}},
    {"op":"gaze","params":{"yaw":8,"pitch":-2}}
  ]
}
```

## Latency targets

| Stage | Target |
|---|---:|
| Command validation | 2 ms |
| Gesture dispatch | 4 ms |
| IK solve | 8 ms |
| Balance update | 4 ms |
| State snapshot | 2 ms |
| End-to-end command | 16 ms |

These are design budgets for local execution, not measured guarantees. Use the returned `elapsedMs` and an external benchmark harness to establish p50/p95/p99 on target hardware.

## Run tests

Node.js 18+ (built-ins only):

```powershell
node --check .\UnifiedField\AvatarBody\MotorEngine\motor-engine.cjs
node --test .\UnifiedField\AvatarBody\MotorEngine\motor-engine.test.cjs
```

## Integration contract

Use `createMotorEngine()` and expose only `agentApi` to trusted in-process orchestration. Do not bind a network listener directly to this object. Validate identity, authorization, consent, command sequence, and replay protection at the transport boundary. The engine is designed to be consumed by the body rig, Sophia/Azazel expression layer, and a separately reviewed animation/render adapter.
