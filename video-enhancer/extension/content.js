(() => {
  const HOST_ID = "heavenzfire-video-enhancer-host";
  const existing = document.getElementById(HOST_ID);

  if (existing) {
    existing.__hfCleanup?.();
    existing.remove();
    return;
  }

  const originalFilters = new WeakMap();
  let targetVideo = null;
  let enabled = true;

  const videos = () => [...document.querySelectorAll("video")];

  function chooseVideo() {
    const list = videos();
    return list.find((video) => !video.paused && video.readyState >= 2)
      || list.sort((a, b) => (b.videoWidth * b.videoHeight) - (a.videoWidth * a.videoHeight))[0]
      || null;
  }

  function restoreVideo(video) {
    if (!video) return;
    const original = originalFilters.get(video);
    if (original !== undefined) video.style.filter = original;
  }

  const host = document.createElement("div");
  host.id = HOST_ID;
  host.__hfCleanup = () => restoreVideo(targetVideo);
  host.style.cssText = "all:initial;position:fixed;z-index:2147483647;top:16px;right:16px;";
  const shadow = host.attachShadow({ mode: "closed" });

  shadow.innerHTML = `
    <style>
      :host { all: initial; }
      .panel { width: 280px; padding: 14px; border: 1px solid #477b69; border-radius: 12px;
        background: rgba(10, 18, 19, .96); color: #eef8f1; font: 13px/1.4 system-ui, sans-serif;
        box-shadow: 0 10px 34px rgba(0,0,0,.42); }
      .top { display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:10px; }
      .brand { font-weight:700; letter-spacing:.04em; color:#a7efc8; }
      button, select { border:1px solid #52796b; border-radius:7px; background:#172a27; color:#effff5; padding:6px 8px; }
      button { cursor:pointer; }
      .row { display:grid; grid-template-columns:86px 1fr 38px; align-items:center; gap:7px; margin:9px 0; }
      input { width:100%; accent-color:#6fe0a8; }
      output { text-align:right; color:#b8d9c7; font-variant-numeric:tabular-nums; }
      .actions { display:flex; gap:7px; margin-top:12px; }
      .actions button { flex:1; }
      .status { min-height:18px; margin-top:8px; color:#b8d9c7; font-size:11px; }
      .close { padding:3px 7px; }
    </style>
    <section class="panel" aria-label="HeavenzFire video enhancement controls">
      <div class="top">
        <span class="brand">HEAVENZFIRE / VIDEO</span>
        <button class="close" data-action="close" aria-label="Close controls">×</button>
      </div>
      <div class="row"><label for="preset">Preset</label><select id="preset" style="grid-column:span 2">
        <option value="natural">Natural</option><option value="vivid">Vivid</option>
        <option value="cinematic">Cinematic</option><option value="mono">Monochrome</option><option value="custom">Custom</option>
      </select></div>
      <div class="row"><label for="brightness">Brightness</label><input id="brightness" type="range" min="50" max="150" value="100"><output>100%</output></div>
      <div class="row"><label for="contrast">Contrast</label><input id="contrast" type="range" min="50" max="180" value="110"><output>110%</output></div>
      <div class="row"><label for="saturation">Saturation</label><input id="saturation" type="range" min="0" max="200" value="110"><output>110%</output></div>
      <div class="row"><label for="hue">Hue</label><input id="hue" type="range" min="-180" max="180" value="0"><output>0°</output></div>
      <div class="actions">
        <button data-action="target">Find playing video</button>
        <button data-action="toggle">Pause effects</button>
        <button data-action="reset">Reset</button>
      </div>
      <div class="status" role="status" aria-live="polite">Searching for a video…</div>
    </section>
  `;

  document.documentElement.appendChild(host);

  const $ = (selector) => shadow.querySelector(selector);
  const sliders = ["brightness", "contrast", "saturation", "hue"];
  const status = $(".status");

  function values() {
    return Object.fromEntries(sliders.map((name) => [name, Number($("#" + name).value)]));
  }

  function apply() {
    if (!targetVideo || !enabled) return;
    const v = values();
    targetVideo.style.filter = [
      `brightness(${v.brightness}%)`,
      `contrast(${v.contrast}%)`,
      `saturate(${v.saturation}%)`,
      `hue-rotate(${v.hue}deg)`
    ].join(" ");
  }

  function setTarget(video) {
    if (targetVideo && targetVideo !== video) restoreVideo(targetVideo);
    targetVideo = video;
    if (!video) {
      status.textContent = "No video element found on this page.";
      return;
    }
    if (!originalFilters.has(video)) originalFilters.set(video, video.style.filter);
    status.textContent = `Target: video ${videos().indexOf(video) + 1} (${video.videoWidth}×${video.videoHeight})`;
    apply();
  }

  function setPreset(name) {
    const presets = {
      natural: { brightness: 100, contrast: 108, saturation: 108, hue: 0 },
      vivid: { brightness: 103, contrast: 118, saturation: 145, hue: 0 },
      cinematic: { brightness: 96, contrast: 122, saturation: 82, hue: -4 },
      mono: { brightness: 100, contrast: 118, saturation: 0, hue: 0 }
    };
    for (const [key, value] of Object.entries(presets[name] || presets.natural)) {
      $("#" + key).value = value;
      updateOutput(key);
    }
    apply();
  }

  function updateOutput(name) {
    const output = $("#" + name).parentElement.querySelector("output");
    output.textContent = name === "hue" ? `${$("#" + name).value}°` : `${$("#" + name).value}%`;
  }

  for (const name of sliders) {
    $("#" + name).addEventListener("input", () => {
      updateOutput(name);
      $("#preset").value = "custom";
      apply();
    });
  }

  $("#preset").addEventListener("change", (event) => setPreset(event.target.value));
  shadow.addEventListener("click", (event) => {
    const action = event.target?.dataset?.action;
    if (action === "close") {
      restoreVideo(targetVideo);
      host.remove();
    } else if (action === "target") {
      setTarget(chooseVideo());
    } else if (action === "toggle") {
      enabled = !enabled;
      if (enabled) apply();
      else if (targetVideo) targetVideo.style.filter = originalFilters.get(targetVideo) || "";
      event.target.textContent = enabled ? "Pause effects" : "Resume effects";
      status.textContent = enabled ? "Enhancement active." : "Enhancement paused.";
    } else if (action === "reset") {
      setPreset("natural");
    }
  });

  setTarget(chooseVideo());
  setPreset("natural");
  window.addEventListener("pagehide", () => restoreVideo(targetVideo), { once: true });
})();