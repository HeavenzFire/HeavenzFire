import test from "node:test";
import assert from "node:assert/strict";
import { SovereignAvatarRuntime } from "./runtime.mjs";

class Vector3 {}
class Mixer {
  constructor(root) { this.root = root; this.actions = []; }
  clipAction(clip) {
    const action = {
      clip, reset() { return this; }, setDuration(v) { this.duration = v; return this; },
      setEffectiveWeight(v) { this.weight = v; return this; },
      setLoop(mode, count) { this.loop = [mode, count]; return this; },
      play() { this.playing = true; return this; },
      crossFadeTo(next) { this.crossFade = next; return this; }
    };
    this.actions.push(action);
    return action;
  }
  update() {}
  stopAllAction() { this.stopped = true; }
  uncacheRoot() {}
}
const THREE = { AnimationMixer: Mixer, Vector3, LoopOnce: 2200 };
const makeRoot = () => {
  const bone = { isBone: true, name: "Head", getWorldPosition: v => Object.assign(v, { x: 1, y: 2, z: 3 }) };
  const mesh = { isMesh: true, morphTargetDictionary: { smile: 0 }, morphTargetInfluences: [0] };
  return { traverse(fn) { fn(bone); fn(mesh); }, bone, mesh };
};
class Loader {
  async loadAsync() {
    return { scene: makeRoot(), animations: [{ name: "Gesture_Wave", duration: 1 }] };
  }
}
const manifest = {
  sophia: { requiredBones: ["Head"], requiredMorphTargets: ["smile"], expressions: { warm: { smile: 0.8 } } },
  lucifer: { requiredBones: ["Head"], requiredMorphTargets: ["smile"], expressions: { warm: { smile: 0.4 } } }
};
const setup = () => {
  const scene = { children: [], add(x) { this.children.push(x); }, remove(x) { this.children = this.children.filter(y => y !== x); } };
  const renderer = { calls: 0, render() { this.calls++; } };
  const runtime = new SovereignAvatarRuntime({
    THREE, GLTFLoader: Loader, scene, camera: {}, renderer, rigManifests: manifest
  });
  return { runtime, scene, renderer };
};
const cmd = (actor = "sophia") => ({
  actor, gesture: "wave", intensity: 0.7, duration_ms: 1400,
  target: "camera", expression: "warm", idempotency_key: "i-1", trace_id: "t-1"
});

test("loads two isolated actors and keeps separate mixers", async () => {
  const { runtime, scene } = setup();
  await runtime.loadActor("sophia", "/assets/sophia.glb");
  await runtime.loadActor("lucifer", "/assets/lucifer.glb");
  assert.equal(scene.children.length, 2);
  assert.notEqual(runtime.actors.get("sophia").mixer, runtime.actors.get("lucifer").mixer);
});
test("requires semantic target resolution and uses bounded gesture duration", async () => {
  const { runtime } = setup();
  await runtime.loadActor("sophia", "/assets/sophia.glb");
  assert.deepEqual(runtime.perform(cmd()), { accepted: false, errors: ["TARGET_RESOLVER_UNAVAILABLE"] });
  const result = runtime.perform(cmd(), { targetResolver: name => name === "camera" ? { id: name } : null });
  assert.equal(result.accepted, true);
  assert.equal(runtime.actors.get("sophia").activeAction.duration, 1.4);
});
test("rejects a gesture when emergency stop is active", async () => {
  const { runtime } = setup();
  await runtime.loadActor("sophia", "/assets/sophia.glb");
  runtime.emergencyStop();
  assert.equal(runtime.perform(cmd(), { targetResolver: () => ({}) }).accepted, false);
});
test("expression morph targets are applied only to the selected actor", async () => {
  const { runtime } = setup();
  await runtime.loadActor("sophia", "/assets/sophia.glb");
  await runtime.loadActor("lucifer", "/assets/lucifer.glb");
  runtime.setExpression("sophia", "warm", 0.5);
  assert.equal(runtime.actors.get("sophia").morphTargets.get("smile").mesh.morphTargetInfluences[0], 0.4);
  assert.equal(runtime.actors.get("lucifer").morphTargets.get("smile").mesh.morphTargetInfluences[0], 0);
});
test("tick renders and dispose removes actors", async () => {
  const { runtime, scene, renderer } = setup();
  await runtime.loadActor("sophia", "/assets/sophia.glb");
  runtime.tick(1 / 60);
  assert.equal(renderer.calls, 1);
  runtime.dispose();
  assert.equal(scene.children.length, 0);
});
