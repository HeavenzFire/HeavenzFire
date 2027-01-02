import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { primitiveSpec, parseTransformValue, objectDisplayName } from "./editor-contracts.mjs";

export function createAvatarEditor(options = {}) {
  const canvas = options.canvas;
  const onStatus = typeof options.onStatus === "function" ? options.onStatus : () => {};
  const onExport = typeof options.onExport === "function" ? options.onExport : async () => {};
  if (!canvas) throw new TypeError("editor_canvas_required");

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x11121b);
  const camera = new THREE.PerspectiveCamera(48, 1, 0.01, 5000);
  camera.position.set(4.8, 3.6, 6.2);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "high-performance" });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const orbit = new OrbitControls(camera, renderer.domElement);
  orbit.enableDamping = true;
  orbit.dampingFactor = 0.075;
  orbit.target.set(0, 1, 0);

  scene.add(new THREE.HemisphereLight(0xc9d4ff, 0x282437, 1.25));
  const key = new THREE.DirectionalLight(0xfff1df, 2.0);
  key.position.set(4, 8, 6);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.left = -10; key.shadow.camera.right = 10;
  key.shadow.camera.top = 10; key.shadow.camera.bottom = -10;
  scene.add(key);
  const fill = new THREE.DirectionalLight(0x8ca8ff, 0.65);
  fill.position.set(-5, 3, -4); scene.add(fill);

  scene.add(new THREE.GridHelper(30, 60, 0x50496c, 0x29283b));
  scene.add(new THREE.AxesHelper(1.6));
  const contentRoot = new THREE.Group();
  contentRoot.name = "HeavenzFire Avatar Scene";
  scene.add(contentRoot);

  const transform = new TransformControls(camera, renderer.domElement);
  scene.add(transform.getHelper());
  const loader = new GLTFLoader();
  const exporter = new GLTFExporter();
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const ui = options.ui || {};
  const element = name => ui[name] || null;

  let selected = null, selectionHelper = null, skeletonHelper = null;
  let skinnedMesh = null, animations = [], primitiveCounts = { box: 0, sphere: 0, cylinder: 0 };
  let resizeObserver = null, destroyed = false, pointerDown = null;

  function setStatus(message) { onStatus(String(message)); }
  function disposeObject(root) {
    root.traverse(object => {
      object.geometry?.dispose();
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) {
        if (!material) continue;
        for (const value of Object.values(material)) if (value?.isTexture) value.dispose();
        material.dispose();
      }
    });
  }
  function clearRoot() {
    transform.detach();
    if (selectionHelper) {
      scene.remove(selectionHelper); selectionHelper.geometry?.dispose(); selectionHelper.material?.dispose();
      selectionHelper = null;
    }
    if (skeletonHelper) {
      scene.remove(skeletonHelper); skeletonHelper.geometry?.dispose(); skeletonHelper.material?.dispose();
      skeletonHelper = null;
    }
    for (const child of [...contentRoot.children]) { contentRoot.remove(child); disposeObject(child); }
    selected = null; skinnedMesh = null; animations = [];
    primitiveCounts = { box: 0, sphere: 0, cylinder: 0 };
    renderOutliner(); populateBones(); syncInspector();
  }
  function firstMesh(object) {
    let result = null;
    object?.traverse(child => { if (!result && child.isMesh) result = child; });
    return result;
  }
  function firstSkinnedMesh(object) {
    let result = null;
    object?.traverse(child => { if (!result && child.isSkinnedMesh && child.skeleton) result = child; });
    return result;
  }
  function focusObject(object) {
    const bounds = new THREE.Box3().setFromObject(object);
    if (bounds.isEmpty()) return;
    const center = bounds.getCenter(new THREE.Vector3());
    const size = bounds.getSize(new THREE.Vector3());
    const radius = Math.max(size.x, size.y, size.z, 1);
    camera.position.copy(center).add(new THREE.Vector3(radius * 1.5, radius * 0.95, radius * 1.9));
    camera.near = Math.max(0.005, radius / 10000);
    camera.far = Math.max(1000, radius * 100);
    camera.updateProjectionMatrix();
    orbit.target.copy(center);
    orbit.update();
  }
  function setSelection(object) {
    selected = object || null;
    transform.detach();
    if (selected) transform.attach(selected);
    if (selectionHelper) {
      scene.remove(selectionHelper); selectionHelper.geometry?.dispose(); selectionHelper.material?.dispose();
      selectionHelper = null;
    }
    if (selected) {
      selectionHelper = new THREE.BoxHelper(selected, 0xb5a2ff);
      scene.add(selectionHelper);
    }
    syncInspector(); renderOutliner();
  }
  function meshesInSelection() {
    const meshes = [];
    selected?.traverse(object => { if (object.isMesh || object.isSkinnedMesh) meshes.push(object); });
    return meshes;
  }
  function materialTargets() {
    const targets = [];
    for (const mesh of meshesInSelection()) {
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of materials) if (material) targets.push(material);
    }
    return targets;
  }
  function syncInspector() {
    if (element("object-name")) element("object-name").value = selected ? objectDisplayName(selected) : "";
    updateInspector();
  }
  function updateInspector() {
    const fields = [
      ["x", "position", 0], ["y", "position", 1], ["z", "position", 2],
      ["rx", "rotation", 0], ["ry", "rotation", 1], ["rz", "rotation", 2],
      ["sx", "scale", 0], ["sy", "scale", 1], ["sz", "scale", 2]
    ];
    for (const [id, kind, index] of fields) {
      const input = element("transform-" + id);
      if (!input) continue;
      input.disabled = !selected;
      if (!selected) { input.value = ""; continue; }
      const value = kind === "position" ? selected.position.getComponent(index)
        : kind === "rotation" ? THREE.MathUtils.radToDeg(selected.rotation.toArray()[index])
        : selected.scale.getComponent(index);
      input.value = Number(value.toFixed(3));
    }
    const materials = materialTargets();
    const material = materials[0];
    for (const id of ["material-color", "material-roughness", "material-metalness"]) {
      const input = element(id);
      if (input) input.disabled = !material;
    }
    if (material) {
      if (element("material-color") && material.color) element("material-color").value = "#" + material.color.getHexString();
      if (element("material-roughness")) element("material-roughness").value = String(material.roughness ?? 0.7);
      if (element("material-metalness")) element("material-metalness").value = String(material.metalness ?? 0);
    }
  }
  function applyTransformInput(id, value) {
    if (!selected) return;
    const config = {
      x: ["position", 0], y: ["position", 1], z: ["position", 2],
      rx: ["rotation", 0], ry: ["rotation", 1], rz: ["rotation", 2],
      sx: ["scale", 0], sy: ["scale", 1], sz: ["scale", 2]
    }[id];
    if (!config) return;
    const [kind, index] = config;
    const next = parseTransformValue(value, kind);
    if (kind === "position") selected.position.setComponent(index, next);
    else if (kind === "rotation") {
      const rotations = selected.rotation.toArray();
      rotations[index] = THREE.MathUtils.degToRad(next);
      selected.rotation.set(rotations[0], rotations[1], rotations[2], selected.rotation.order);
    } else selected.scale.setComponent(index, next);
    selected.updateMatrixWorld(true);
    if (selectionHelper) selectionHelper.update();
  }
  function applyMaterial(id, value) {
    for (const material of materialTargets()) {
      if (id === "material-color" && material.color) material.color.set(value);
      if (id === "material-roughness" && "roughness" in material) material.roughness = Number(value);
      if (id === "material-metalness" && "metalness" in material) material.metalness = Number(value);
      material.needsUpdate = true;
    }
  }
  function renderOutliner() {
    const host = element("scene-objects");
    if (!host) return;
    host.replaceChildren();
    const nodes = [];
    contentRoot.traverse(object => {
      if (object === contentRoot) return;
      if (object.isMesh || object.isSkinnedMesh || object.parent === contentRoot) nodes.push(object);
    });
    if (!nodes.length) {
      const empty = document.createElement("p");
      empty.className = "outliner-empty";
      empty.textContent = "No objects yet. Add a primitive or import a GLB.";
      host.append(empty); return;
    }
    for (const object of nodes.slice(0, 200)) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "outliner-item" + (object === selected ? " selected" : "");
      button.textContent = objectDisplayName(object, object.isMesh ? "Mesh" : "Group");
      button.addEventListener("click", () => setSelection(object));
      host.append(button);
    }
  }
  function populateBones() {
    skinnedMesh = firstSkinnedMesh(contentRoot);
    const select = element("bone-select");
    if (select) {
      select.replaceChildren();
      const option = document.createElement("option");
      option.value = "";
      option.textContent = skinnedMesh ? "Select a bone…" : "No rigged model loaded";
      select.append(option);
      if (skinnedMesh) {
        skinnedMesh.skeleton.bones.forEach((bone, index) => {
          const item = document.createElement("option");
          item.value = String(index);
          item.textContent = objectDisplayName(bone, "Bone");
          select.append(item);
        });
      }
      select.disabled = !skinnedMesh;
    }
    if (skeletonHelper) {
      scene.remove(skeletonHelper); skeletonHelper.geometry?.dispose(); skeletonHelper.material?.dispose();
      skeletonHelper = null;
    }
    if (skinnedMesh) {
      skeletonHelper = new THREE.SkeletonHelper(skinnedMesh);
      skeletonHelper.visible = Boolean(element("show-skeleton")?.checked);
      scene.add(skeletonHelper);
    }
  }
  function loadBone(index) {
    if (!skinnedMesh || index === "") {
      if (selected) setSelection(selected);
      return;
    }
    const bone = skinnedMesh.skeleton.bones[Number(index)];
    if (bone) setSelection(bone);
  }
  function applyAgentAction(action) {
    if (!action || typeof action !== "object" || typeof action.clientAction !== "string") {
      throw new TypeError("agent_scene_action_invalid");
    }
    const input = action.inputs && typeof action.inputs === "object" && !Array.isArray(action.inputs) ? action.inputs : {};
    if (action.clientAction === "create_scene_primitive") {
      return { object: addPrimitive(input.primitive).name };
    }
    if (action.clientAction === "transform_selected_object") {
      if (!selected) throw new Error("Select or create an object before applying a transform.");
      for (const [axis, value] of Object.entries(input.position || {})) applyTransformInput(axis, value);
      for (const [axis, value] of Object.entries(input.rotationDegrees || {})) applyTransformInput("r" + axis, value);
      for (const [axis, value] of Object.entries(input.scale || {})) applyTransformInput("s" + axis, value);
      selected.updateMatrixWorld(true);
      updateInspector();
      if (selectionHelper) selectionHelper.update();
      return { object: objectDisplayName(selected), transform: "updated" };
    }
    if (action.clientAction === "set_selected_material") {
      if (!selected || !materialTargets().length) throw new Error("Select a mesh with a material before editing its material.");
      if (input.color !== undefined) applyMaterial("material-color", input.color);
      if (input.roughness !== undefined) applyMaterial("material-roughness", input.roughness);
      if (input.metalness !== undefined) applyMaterial("material-metalness", input.metalness);
      updateInspector();
      return { object: objectDisplayName(selected), material: "updated" };
    }
    if (action.clientAction === "select_rig_bone") {
      if (!skinnedMesh) throw new Error("Load a rigged GLB before selecting a bone.");
      const index = skinnedMesh.skeleton.bones.findIndex(bone => bone.name === input.boneName);
      if (index < 0) throw new Error("Rig bone not found: " + input.boneName);
      loadBone(String(index));
      if (element("bone-select")) element("bone-select").value = String(index);
      return { bone: input.boneName, selected: true };
    }
    if (action.clientAction === "set_skeleton_visibility") {
      if (!skeletonHelper) throw new Error("Load a rigged GLB before changing skeleton visibility.");
      skeletonHelper.visible = input.visible;
      if (element("show-skeleton")) element("show-skeleton").checked = input.visible;
      return { skeletonVisible: input.visible };
    }
    if (action.clientAction === "export_scene_glb") {
      return exportGlb();
    }
    throw new Error("Agent scene action is not supported by the browser editor: " + action.clientAction);
  }

  function addPrimitive(type) {
    const spec = primitiveSpec(type);
    primitiveCounts[type] += 1;
    const geometry = type === "box"
      ? new THREE.BoxGeometry(...spec.size)
      : type === "sphere"
        ? new THREE.SphereGeometry(spec.radius, spec.widthSegments, spec.heightSegments)
        : new THREE.CylinderGeometry(spec.radiusTop, spec.radiusBottom, spec.height, spec.radialSegments);
    const material = new THREE.MeshStandardMaterial({ color: 0x9a82ee, roughness: 0.72, metalness: 0.04 });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = spec.defaultName + "_" + primitiveCounts[type];
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.position.set((contentRoot.children.length % 3) * 1.2 - 1.2, type === "sphere" ? 0.5 : type === "cylinder" ? 0.75 : 0.5, 0);
    contentRoot.add(mesh);
    setSelection(mesh);
    setStatus("Added " + mesh.name + ".");
    return mesh;
  }
  async function loadGlb(url, name = "Imported Model") {
    if (typeof url !== "string" || !url.startsWith("/api/assets/")) {
      throw new Error("Only local Avatar Studio asset URLs can be loaded.");
    }
    setStatus("Loading " + name + "…");
    const gltf = await loader.loadAsync(url);
    clearRoot();
    const model = gltf.scene;
    model.name = name;
    contentRoot.add(model);
    animations = Array.isArray(gltf.animations) ? gltf.animations : [];
    populateBones();
    setSelection(firstMesh(model) || model);
    focusObject(model);
    setStatus("Loaded " + name + (skinnedMesh ? " · rigged skeleton found" : "") + (animations.length ? " · " + animations.length + " animation clip(s)" : "") + ".");
    return { scene: model, animations, skinnedMesh };
  }
  async function exportGlb() {
    if (!contentRoot.children.length) throw new Error("Add or import an object before exporting.");
    const result = await exporter.parseAsync(contentRoot, {
      binary: true, onlyVisible: true, maxTextureSize: 2048, animations
    });
    if (!(result instanceof ArrayBuffer) || result.byteLength < 20) throw new Error("GLB exporter returned an invalid binary asset.");
    await onExport(result);
    setStatus("GLB exported and saved to the local asset vault · " + result.byteLength + " bytes.");
    return result.byteLength;
  }
  function resize() {
    const width = Math.max(1, canvas.clientWidth), height = Math.max(1, canvas.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }
  function render() {
    if (destroyed) return;
    orbit.update();
    if (selectionHelper) selectionHelper.update();
    renderer.render(scene, camera);
  }
  function selectFromPointer(event) {
    if (!pointerDown || transform.dragging || !contentRoot.children.length) return;
    const distance = Math.hypot(event.clientX - pointerDown.x, event.clientY - pointerDown.y);
    pointerDown = null;
    if (distance > 5) return;
    const rect = canvas.getBoundingClientRect();
    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(contentRoot.children, true);
    if (hits.length) setSelection(hits[0].object);
  }

  canvas.addEventListener("pointerdown", event => { pointerDown = { x: event.clientX, y: event.clientY }; });
  canvas.addEventListener("pointerup", selectFromPointer);
  transform.addEventListener("dragging-changed", event => { orbit.enabled = !event.value; });
  transform.addEventListener("objectChange", () => { updateInspector(); if (selectionHelper) selectionHelper.update(); });

  element("transform-mode")?.addEventListener("change", event => transform.setMode(event.target.value));
  for (const type of ["box", "sphere", "cylinder"]) element("add-" + type)?.addEventListener("click", () => addPrimitive(type));
  element("export-glb")?.addEventListener("click", async () => {
    const button = element("export-glb"); button.disabled = true;
    try { await exportGlb(); }
    catch (error) { setStatus("Export failed: " + (error.message || error)); }
    finally { button.disabled = false; }
  });
  element("show-skeleton")?.addEventListener("change", event => { if (skeletonHelper) skeletonHelper.visible = event.target.checked; });
  element("bone-select")?.addEventListener("change", event => loadBone(event.target.value));
  element("object-name")?.addEventListener("change", event => {
    if (!selected) return;
    const name = String(event.target.value || "").trim().slice(0, 100);
    if (name) selected.name = name;
    renderOutliner();
  });
  for (const id of ["x", "y", "z", "rx", "ry", "rz", "sx", "sy", "sz"]) {
    element("transform-" + id)?.addEventListener("change", event => {
      try { applyTransformInput(id, event.target.value); }
      catch (error) { setStatus(error.message); updateInspector(); }
    });
  }
  for (const id of ["material-color", "material-roughness", "material-metalness"]) {
    element(id)?.addEventListener("input", event => applyMaterial(id, event.target.value));
  }

  if (typeof ResizeObserver === "function") {
    resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(canvas);
  } else window.addEventListener("resize", resize);
  resize();
  renderer.setAnimationLoop(render);
  renderOutliner(); updateInspector();
  setStatus("3D editor ready · add primitives or import a GLB.");
  return Object.freeze({
    addPrimitive, loadGlb, exportGlb, applyAgentAction,
    getState: () => ({ objectCount: contentRoot.children.length, hasSelection: Boolean(selected), selectedName: selected ? objectDisplayName(selected) : null, hasRiggedMesh: Boolean(skinnedMesh), boneCount: skinnedMesh?.skeleton.bones.length || 0, animationCount: animations.length, threeRevision: THREE.REVISION }),
    dispose() {
      destroyed = true;
      renderer.setAnimationLoop(null);
      resizeObserver?.disconnect();
      window.removeEventListener("resize", resize);
      orbit.dispose();
      transform.dispose();
      renderer.dispose();
    }
  });
}
