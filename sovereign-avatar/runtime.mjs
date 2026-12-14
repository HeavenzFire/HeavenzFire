/**
 * Renderer adapter for a Zach-owned Three.js room.
 * Three.js and GLTFLoader are injected by the host application so this
 * contract does not silently fetch a CDN dependency or own global state.
 */
import { validateGestureCommand } from "./contracts.mjs";

const CLIP_BY_GESTURE = Object.freeze({
  wave: "Gesture_Wave", greet: "Gesture_Greet", nod: "Gesture_Nod",
  shake_head: "Gesture_ShakeHead", open_palm: "Gesture_OpenPalm",
  point_soft: "Gesture_PointSoft", explain: "Gesture_Explain",
  think: "Gesture_Think", listen: "Gesture_Listen", idle: "Idle",
  sit: "Sit", stand: "Stand"
});
const ACTORS = new Set(["sophia", "lucifer"]);

export class SovereignAvatarRuntime {
  constructor({ THREE, GLTFLoader, scene, camera, renderer, rigManifests,
    ikSolver = null, onEvent = () => {}, clock = () => new Date().toISOString() }) {
    if (!THREE || !GLTFLoader || !scene || !camera || !renderer || !rigManifests)
      throw new TypeError("RUNTIME_DEPENDENCIES_REQUIRED");
    this.THREE = THREE;
    this.loader = new GLTFLoader();
    this.scene = scene;
    this.camera = camera;
    this.renderer = renderer;
    this.rigManifests = rigManifests;
    this.ikSolver = ikSolver;
    this.onEvent = onEvent;
    this.clock = clock;
    this.actors = new Map();
    this.stopped = false;
    this.disposed = false;
    this.sequence = 0;
  }

  emit(actor, eventType, payload, traceId = "runtime") {
    this.onEvent({
      schema_version: "heavenzfire.event.v1",
      event_id: `avatar-${++this.sequence}`,
      event_type: eventType,
      occurred_at: this.clock(),
      actor_id: actor,
      source: "sovereign-avatar-runtime",
      trace_id: traceId,
      consent: { camera: "not_requested", microphone: "not_requested", sensor_processing: "granted" },
      payload
    });
  }

  async loadActor(actor, url) {
    if (this.disposed) throw new Error("RUNTIME_DISPOSED");
    if (!ACTORS.has(actor) || typeof url !== "string" || !url.trim())
      throw new TypeError("INVALID_ACTOR_OR_ASSET_URL");
    if (this.actors.has(actor)) throw new Error("ACTOR_ALREADY_LOADED");
    const manifest = this.rigManifests[actor];
    if (!manifest) throw new Error("RIG_MANIFEST_MISSING:" + actor);
    const gltf = await this.loader.loadAsync(url);
    const root = gltf.scene;
    if (!root) throw new Error("GLTF_SCENE_MISSING:" + actor);

    const bones = new Map();
    const morphTargets = new Map();
    root.traverse(node => {
      if (node.isBone) bones.set(node.name, node);
      if (node.isMesh && node.morphTargetDictionary && node.morphTargetInfluences)
        for (const [name, index] of Object.entries(node.morphTargetDictionary))
          morphTargets.set(name, { mesh: node, index });
    });
    for (const name of manifest.requiredBones ?? [])
      if (!bones.has(name)) throw new Error("REQUIRED_BONE_MISSING:" + actor + ":" + name);
    for (const name of manifest.requiredMorphTargets ?? [])
      if (!morphTargets.has(name)) throw new Error("REQUIRED_MORPH_MISSING:" + actor + ":" + name);
    if (!gltf.animations?.length) throw new Error("ANIMATION_CLIPS_MISSING:" + actor);

    const mixer = new this.THREE.AnimationMixer(root);
    this.scene.add(root);
    const clips = new Map(gltf.animations.map(clip => [clip.name, clip]));
    const state = { root, bones, morphTargets, mixer, clips, manifest,
      activeAction: null, lastBonePositions: new Map(), lastClip: null };
    this.actors.set(actor, state);
    this.emit(actor, "avatar.actor.loaded", {
      bone_count: bones.size, morph_target_count: morphTargets.size,
      animation_count: clips.size
    });
    return { actor, boneCount: bones.size, morphTargetCount: morphTargets.size, animationCount: clips.size };
  }

  perform(command, options = {}) {
    if (this.disposed) return { accepted: false, errors: ["RUNTIME_DISPOSED"] };
    const check = validateGestureCommand(command, {
      stopped: this.stopped, grantedActors: [...this.actors.keys()]
    });
    if (!check.valid) {
      this.emit(ACTORS.has(command?.actor) ? command.actor : "system",
        "avatar.gesture.rejected", { errors: check.errors }, command?.trace_id);
      return { accepted: false, errors: check.errors };
    }
    const state = this.actors.get(command.actor);
    const clipName = state.manifest.gestureClips?.[command.gesture] ?? CLIP_BY_GESTURE[command.gesture];
    const clip = state.clips.get(clipName);
    if (!clip) {
      const errors = ["GESTURE_CLIP_NOT_FOUND:" + clipName];
      this.emit(command.actor, "avatar.gesture.rejected", { errors }, command.trace_id);
      return { accepted: false, errors };
    }
    if (command.target) {
      if (typeof options.targetResolver !== "function") return { accepted: false, errors: ["TARGET_RESOLVER_UNAVAILABLE"] };
      const target = options.targetResolver(command.target);
      if (!target) return { accepted: false, errors: ["TARGET_UNAVAILABLE"] };
      const ik = state.manifest.gestureIK?.[command.gesture];
      if (ik && !this.ikSolver) return { accepted: false, errors: ["IK_SOLVER_UNAVAILABLE"] };
      if (ik) this.ikSolver.solve({ actor: command.actor, state, target, chain: ik, limits: state.manifest.jointLimits });
    }
    const action = state.mixer.clipAction(clip);
    action.reset();
    action.setDuration(command.duration_ms / 1000);
    action.setEffectiveWeight(command.intensity);
    action.setLoop(this.THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    if (state.activeAction && state.activeAction !== action) {
      state.activeAction.crossFadeTo(action, Math.min(0.25, command.duration_ms / 10_000), false);
    }
    action.play();
    state.activeAction = action;
    state.lastClip = clipName;
    this.emit(command.actor, "avatar.gesture.started", {
      gesture: command.gesture, clip: clipName, intensity: command.intensity,
      duration_ms: command.duration_ms, status: "started"
    }, command.trace_id);
    return { accepted: true, actor: command.actor, clip: clipName };
  }

  setExpression(actor, expression, weight = 1) {
    const state = this.actors.get(actor);
    if (!state || !Number.isFinite(weight) || weight < 0 || weight > 1)
      return { accepted: false, errors: ["INVALID_ACTOR_OR_WEIGHT"] };
    const mapping = state.manifest.expressions?.[expression];
    if (!mapping) return { accepted: false, errors: ["UNKNOWN_EXPRESSION"] };
    for (const [name, value] of Object.entries(mapping)) {
      const target = state.morphTargets.get(name);
      if (!target || !Number.isFinite(value)) return { accepted: false, errors: ["MORPH_MAPPING_INVALID:" + name] };
      target.mesh.morphTargetInfluences[target.index] = Math.max(0, Math.min(1, value * weight));
    }
    return { accepted: true, actor, expression };
  }

  sampleProprioception(actor) {
    const state = this.actors.get(actor);
    if (!state) throw new Error("ACTOR_NOT_LOADED");
    const samples = [];
    for (const [name, bone] of state.bones) {
      const p = bone.getWorldPosition(new this.THREE.Vector3());
      const previous = state.lastBonePositions.get(name);
      const position = { x: p.x, y: p.y, z: p.z };
      state.lastBonePositions.set(name, position);
      samples.push({
        channel: "proprioception", actor_id: actor, timestamp: this.clock(),
        source_kind: "derived", value: position, unit: "world_units",
        confidence: 1, bone: name,
        velocity: previous ? {
          x: position.x - previous.x, y: position.y - previous.y, z: position.z - previous.z
        } : null
      });
    }
    this.emit(actor, "avatar.sensor.proprioception", {
      sample_count: samples.length, source_kind: "derived"
    });
    return samples;
  }

  tick(deltaSeconds) {
    if (this.disposed || !Number.isFinite(deltaSeconds) || deltaSeconds < 0 || deltaSeconds > 0.25) return;
    for (const state of this.actors.values()) state.mixer.update(deltaSeconds);
    this.renderer.render(this.scene, this.camera);
  }

  emergencyStop() {
    this.stopped = true;
    for (const [actor, state] of this.actors) {
      state.mixer.stopAllAction();
      state.activeAction = null;
      this.emit(actor, "avatar.emergency_stop", { status: "stopped" });
    }
  }

  resumeAfterExplicitReset() {
    this.stopped = false;
  }

  dispose() {
    if (this.disposed) return;
    this.emergencyStop();
    for (const state of this.actors.values()) {
      this.scene.remove(state.root);
      state.mixer.uncacheRoot(state.root);
    }
    this.actors.clear();
    this.disposed = true;
  }
}
