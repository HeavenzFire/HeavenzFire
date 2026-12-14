// ==UserScript==
// @name         HeavenzFire Integrity Gatekeeper
// @namespace    https://heavenzfire.org/
// @version      1.3.0
// @description  Document-start, in-memory telemetry gate with diagnostics and reversible kill switch.
// @match        https://chatgpt.com/*
// @match        https://muse.ai/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

/*
 * Integrity Gatekeeper v1.3.0
 * Scope: current page realm + same-origin iframes reachable after their load event.
 * This is a privacy control, not a security boundary. It cannot inspect cross-origin
 * frames, remote worker internals, browser-managed networking, CSS URL fetches, or
 * code that executes before this userscript in the same realm.
 */
(() => {
  "use strict";
  const VERSION = "1.3.0";
  const MAX_EVENTS = 500;
  const HARDEN_DESCRIPTORS = true;
  const BLOCKED_HOSTS = new Set([
    "connect.facebook.net", "www.facebook.com", "pixel.facebook.com",
    "analytics.tiktok.com", "px.ads.linkedin.com", "google-analytics.com",
    "www.google-analytics.com", "region1.google-analytics.com", "stats.g.doubleclick.net"
  ]);
  const BLOCKED_PATHS = [
    /\/tr\/?$/i, /\/pixel(?:\/|$)/i, /\/collect(?:\/|$)/i,
    /\/vitals?(?:\/|$)/i, /\/rgstr(?:\/|$)/i, /\/flush(?:\/|$)/i,
    /\/log_event(?:\/|$)/i, /\/telemetry(?:\/|$)/i,
    /\/analytics\/(?:event|track|collect)(?:\/|$)/i
  ];
  const PASS_PATHS = [
    /\/feature.?gate/i, /\/feature.?flag/i, /\/initialize/i,
    /\/config(?:uration)?(?:\/|$)/i, /\/session(?:\/|$)/i, /\/auth(?:entication)?(?:\/|$)/i
  ];
  const Native = {
    fetch: window.fetch,
    xhrOpen: window.XMLHttpRequest?.prototype.open,
    xhrSend: window.XMLHttpRequest?.prototype.send,
    beacon: Navigator.prototype.sendBeacon,
    ws: window.WebSocket, es: window.EventSource,
    worker: window.Worker, sharedWorker: window.SharedWorker,
    imageSetAttribute: window.Element?.prototype.setAttribute
  };
  const state = {
    active: true, installedAt: Date.now(), framesVisited: 0, framesSkipped: 0,
    events: [], counts: Object.create(null), wrappers: Object.create(null), lastError: null
  };
  const noop = Object.freeze(function gatekeeperNoop() {});
  function safeURL(input) {
    try {
      const raw = input instanceof URL ? input.href :
        (typeof Request !== "undefined" && input instanceof Request ? input.url : String(input));
      const u = new URL(raw, location.href);
      return { url: u, host: u.hostname.toLowerCase(), path: u.pathname.toLowerCase() };
    } catch (_) { return { url: null, host: "", path: "" }; }
  }
  function record(kind, url, decision, detail = "") {
    const p = safeURL(url);
    state.events.push(Object.freeze({
      at: Date.now(), kind, decision, host: p.host, path: p.path,
      detail: String(detail).slice(0, 80)
    }));
    if (state.events.length > MAX_EVENTS) state.events.shift();
    const key = kind + ":" + decision;
    state.counts[key] = (state.counts[key] || 0) + 1;
  }
  function classify(input, kind = "network") {
    const p = safeURL(input);
    if (!p.url) return { block: false, reason: "unparseable", host: "", path: "" };
    const hostBlocked = BLOCKED_HOSTS.has(p.host) ||
      [...BLOCKED_HOSTS].some(h => p.host.endsWith("." + h));
    const appHost = p.host === "chatgpt.com" || p.host.endsWith(".chatgpt.com") ||
      p.host === "muse.ai" || p.host.endsWith(".muse.ai");
    if (appHost && PASS_PATHS.some(rx => rx.test(p.path)))
      return { block: false, reason: "functional-exemption", host: p.host, path: p.path };
    const statsigHost = p.host === "statsig.com" || p.host.endsWith(".statsig.com");
    const pathBlocked = (appHost || statsigHost) && BLOCKED_PATHS.some(rx => rx.test(p.path));
    const facebookPixel = /(^|\.)facebook\.com$/.test(p.host) && /\/tr\/?$/i.test(p.path);
    const block = hostBlocked || pathBlocked || facebookPixel;
    return { block, reason: block ? (hostBlocked ? "telemetry-host" : "telemetry-path") : "allow",
      host: p.host, path: p.path, kind };
  }
  const active = () => state.active;
  const syntheticFetchResponse = () => new Response(null, {
    status: 204, statusText: "No Content", headers: { "X-HeavenzFire-Gatekeeper": VERSION }
  });
  function defineMethod(proto, key, wrapper, label) {
    if (!proto) return false;
    try {
      const old = Object.getOwnPropertyDescriptor(proto, key);
      if (!old || typeof old.value !== "function") return false;
      Object.defineProperty(proto, key, { ...old, value: wrapper,
        writable: HARDEN_DESCRIPTORS ? false : old.writable,
        configurable: HARDEN_DESCRIPTORS ? false : old.configurable });
      state.wrappers[label] = true; return true;
    } catch (e) { state.lastError = label + ": " + String(e); return false; }
  }
  function defineGlobal(key, value, label) {
    try {
      const old = Object.getOwnPropertyDescriptor(window, key);
      if (!old || old.configurable) {
        Object.defineProperty(window, key, { configurable: !HARDEN_DESCRIPTORS,
          enumerable: old?.enumerable ?? true, writable: !HARDEN_DESCRIPTORS, value });
        state.wrappers[label] = true; return true;
      }
    } catch (e) { state.lastError = label + ": " + String(e); }
    return false;
  }

  if (typeof Native.fetch === "function") {
    const wrappedFetch = function(input) {
      if (active()) {
        const d = classify(input, "fetch");
        if (d.block) { record("fetch", input, "blocked", d.reason); return Promise.resolve(syntheticFetchResponse()); }
        record("fetch", input, "allowed", d.reason);
      }
      return Reflect.apply(Native.fetch, this, arguments);
    };
    try {
      Object.defineProperty(window, "fetch", { configurable: !HARDEN_DESCRIPTORS,
        enumerable: true, writable: !HARDEN_DESCRIPTORS, value: Object.freeze(wrappedFetch) });
      state.wrappers.fetch = true;
    } catch (e) { state.lastError = "fetch: " + String(e); }
  }

  if (window.XMLHttpRequest && Native.xhrOpen && Native.xhrSend) {
    const meta = new WeakMap(), proto = XMLHttpRequest.prototype;
    defineMethod(proto, "open", function(method, url) {
      meta.set(this, { method: String(method || "GET"), url });
      return Reflect.apply(Native.xhrOpen, this, arguments);
    }, "xhr.open");
    defineMethod(proto, "send", function() {
      const m = meta.get(this);
      if (active() && m) {
        const d = classify(m.url, "xhr");
        if (d.block) {
          record("xhr", m.url, "blocked", d.reason);
          const xhr = this;
          const props = { readyState: 4, status: 204, statusText: "No Content",
            responseURL: String(m.url), responseText: "", response: null };
          for (const [k, v] of Object.entries(props))
            try { Object.defineProperty(xhr, k, { configurable: true, get: () => v }); } catch (_) {}
          queueMicrotask(() => {
            try { xhr.dispatchEvent(new Event("readystatechange")); } catch (_) {}
            try { xhr.dispatchEvent(new Event("load")); } catch (_) {}
            try { xhr.dispatchEvent(new Event("loadend")); } catch (_) {}
          });
          return;
        }
        record("xhr", m.url, "allowed", d.reason);
      }
      return Reflect.apply(Native.xhrSend, this, arguments);
    }, "xhr.send");
  }

  if (Native.beacon) defineMethod(Navigator.prototype, "sendBeacon", function(url) {
    if (active()) {
      const d = classify(url, "beacon");
      if (d.block) { record("beacon", url, "blocked", d.reason); return false; }
      record("beacon", url, "allowed", d.reason);
    }
    return Reflect.apply(Native.beacon, this, arguments);
  }, "navigator.sendBeacon");

  if (Native.ws) {
    const FakeWebSocket = function(url) {
      const d = classify(url, "websocket");
      if (!active() || !d.block) return Reflect.construct(Native.ws, arguments, new.target || Native.ws);
      record("websocket", url, "blocked", d.reason);
      const t = new EventTarget();
      Object.defineProperties(t, { url: { value: String(url), enumerable: true },
        readyState: { value: 3, enumerable: true }, bufferedAmount: { value: 0 },
        extensions: { value: "" }, protocol: { value: "" } });
      t.send = noop; t.close = noop; return t;
    };
    FakeWebSocket.prototype = Native.ws.prototype; Object.setPrototypeOf(FakeWebSocket, Native.ws);
    for (const k of ["CONNECTING", "OPEN", "CLOSING", "CLOSED"])
      try { Object.defineProperty(FakeWebSocket, k, { value: Native.ws[k] }); } catch (_) {}
    defineGlobal("WebSocket", FakeWebSocket, "WebSocket");
  }

  if (Native.es) {
    const FakeEventSource = function(url, init) {
      const d = classify(url, "eventsource");
      if (!active() || !d.block) return Reflect.construct(Native.es, arguments, new.target || Native.es);
      record("eventsource", url, "blocked", d.reason);
      const t = new EventTarget();
      Object.defineProperties(t, { url: { value: String(url), enumerable: true },
        readyState: { value: 2, enumerable: true }, withCredentials: { value: !!init?.withCredentials } });
      t.close = noop; return t;
    };
    FakeEventSource.prototype = Native.es.prototype; Object.setPrototypeOf(FakeEventSource, Native.es);
    for (const k of ["CONNECTING", "OPEN", "CLOSED"])
      try { Object.defineProperty(FakeEventSource, k, { value: Native.es[k] }); } catch (_) {}
    defineGlobal("EventSource", FakeEventSource, "EventSource");
  }

  function fakeWorker(label) {
    const t = new EventTarget();
    Object.defineProperties(t, { onmessage: { value: null, writable: true },
      onmessageerror: { value: null, writable: true }, onerror: { value: null, writable: true } });
    t.postMessage = noop; t.terminate = noop;
    if (label === "SharedWorker") {
      const p = new EventTarget(); p.postMessage = noop; p.start = noop; p.close = noop;
      Object.defineProperty(t, "port", { value: p });
    }
    return t;
  }
  if (Native.worker) {
    const W = function(url) {
      const d = classify(url, "worker");
      if (active() && d.block) { record("worker", url, "blocked", d.reason); return fakeWorker("Worker"); }
      return Reflect.construct(Native.worker, arguments, new.target || Native.worker);
    };
    W.prototype = Native.worker.prototype; Object.setPrototypeOf(W, Native.worker);
    defineGlobal("Worker", W, "Worker");
  }
  if (Native.sharedWorker) {
    const SW = function(url) {
      const d = classify(url, "sharedworker");
      if (active() && d.block) { record("sharedworker", url, "blocked", d.reason); return fakeWorker("SharedWorker"); }
      return Reflect.construct(Native.sharedWorker, arguments, new.target || Native.sharedWorker);
    };
    SW.prototype = Native.sharedWorker.prototype; Object.setPrototypeOf(SW, Native.sharedWorker);
    defineGlobal("SharedWorker", SW, "SharedWorker");
  }

  function classifyImageValue(value) {
    const raw = String(value);
    // srcset is a comma-separated candidate list; inspect each URL token, not the whole string.
    const candidates = raw.split(",").map(part => part.trim().split(/\s+/)[0]).filter(Boolean);
    for (const candidate of candidates) {
      if (/^data:/i.test(candidate)) continue;
      const d = classify(candidate, "image");
      if (d.block) return d;
    }
    return { block: false, reason: "allow" };
  }
  function patchURLSetter(proto, prop, label) {
    if (!proto) return;
    const desc = Object.getOwnPropertyDescriptor(proto, prop);
    if (!desc?.set || !desc.configurable) return;
    try {
      Object.defineProperty(proto, prop, { ...desc, set(value) {
        if (active()) {
          const d = prop === "srcset" ? classifyImageValue(value) : classify(value, "image");
          if (d.block) { record(label, value, "blocked", d.reason); return; }
        }
        return Reflect.apply(desc.set, this, [value]);
      }, configurable: !HARDEN_DESCRIPTORS });
      state.wrappers[label] = true;
    } catch (e) { state.lastError = label + ": " + String(e); }
  }
  patchURLSetter(window.HTMLImageElement?.prototype, "src", "image.src");
  patchURLSetter(window.HTMLImageElement?.prototype, "srcset", "image.srcset");
  patchURLSetter(window.HTMLSourceElement?.prototype, "srcset", "source.srcset");
  if (Native.imageSetAttribute) defineMethod(Element.prototype, "setAttribute", function(name, value) {
    const n = String(name).toLowerCase();
    if (active() && (n === "src" || n === "srcset") &&
        (this instanceof HTMLImageElement || this instanceof HTMLSourceElement)) {
      const d = n === "srcset" ? classifyImageValue(value) : classify(value, "image");
      if (d.block) { record("image.setAttribute", value, "blocked", d.reason); return; }
    }
    return Reflect.apply(Native.imageSetAttribute, this, arguments);
  }, "Element.setAttribute");

  try {
    const old = Object.getOwnPropertyDescriptor(window, "fbq");
    if (!old || old.configurable) Object.defineProperty(window, "fbq", {
      configurable: !HARDEN_DESCRIPTORS, enumerable: true, get: () => noop,
      set: () => record("fbq", "https://www.facebook.com/tr/", "blocked", "assignment-attempt")
    });
    state.wrappers.fbq = true;
  } catch (e) { state.lastError = "fbq: " + String(e); }

  const visited = new WeakSet();
  function childBootstrap() {
    try {
      if (window.__HF_IGK_CHILD__) return;
      Object.defineProperty(window, "__HF_IGK_CHILD__", { value: true, configurable: false });
      const blocked = u => {
        try {
          const x = new URL(u instanceof Request ? u.url : String(u), location.href);
          const h = x.hostname.toLowerCase(), p = x.pathname.toLowerCase();
          return /(^|\.)facebook\.com$/.test(h) && /\/tr\/?$/.test(p) ||
            /(^|\.)connect\.facebook\.net$/.test(h) ||
            /\/(rgstr|flush|vitals?|telemetry|collect)(\/|$)/.test(p);
        } catch (_) { return false; }
      };
      const f = window.fetch;
      if (f) Object.defineProperty(window, "fetch", { configurable: true, writable: true,
        value: function(u) { return blocked(u) ? Promise.resolve(new Response(null, {status:204})) : Reflect.apply(f,this,arguments); }});
      const b = Navigator.prototype.sendBeacon;
      if (b) Object.defineProperty(Navigator.prototype, "sendBeacon", { configurable: true,
        value: function(u) { return blocked(u) ? true : Reflect.apply(b,this,arguments); }});
    } catch (_) {}
  }
  function installFrame(frame) {
    try {
      const child = frame.contentWindow;
      if (!child || child === window || visited.has(child)) return;
      void child.document; visited.add(child); state.framesVisited++;
      const doc = child.document, s = doc.createElement("script");
      s.textContent = "(" + childBootstrap.toString() + ")();";
      (doc.documentElement || doc).appendChild(s); s.remove();
    } catch (_) { state.framesSkipped++; }
  }
  try {
    const scan = root => {
      if (!root?.querySelectorAll) return;
      root.querySelectorAll("iframe").forEach(installFrame);
    };
    const start = () => {
      scan(document);
      const observer = new MutationObserver(records => {
        for (const r of records) for (const n of r.addedNodes) {
          if (n.nodeType !== 1) continue;
          if (n.tagName === "IFRAME") installFrame(n);
          scan(n);
        }
      });
      observer.observe(document.documentElement || document, { childList: true, subtree: true });
      document.addEventListener("load", e => {
        if (e.target instanceof HTMLIFrameElement) installFrame(e.target);
      }, true);
    };
    if (document.documentElement) start();
    else new MutationObserver((_, ob) => {
      if (document.documentElement) { ob.disconnect(); start(); }
    }).observe(document, { childList: true, subtree: true });
  } catch (e) { state.lastError = "iframe-observer: " + String(e); }

  const api = Object.freeze({
    version: VERSION,
    get active() { return state.active; },
    disable(reason = "manual") { state.active = false; record("control", "", "disabled", reason); return true; },
    enable() { state.active = true; record("control", "", "enabled"); return true; },
    toggle() { state.active = !state.active; record("control", "", state.active ? "enabled" : "disabled"); return state.active; },
    diagnostics() {
      return Object.freeze({ version: VERSION, active: state.active, installedAt: state.installedAt,
        framesVisited: state.framesVisited, framesSkipped: state.framesSkipped,
        wrappers: { ...state.wrappers }, counts: { ...state.counts },
        lastError: state.lastError, events: state.events.slice() });
    },
    classify(url) {
      const d = classify(url);
      return Object.freeze({ block: d.block, reason: d.reason, host: d.host, path: d.path });
    }
  });
  try { Object.defineProperty(window, "__HF_IGK__", { value: api, configurable: false, writable: false }); }
  catch (_) { state.lastError = "diagnostic-registry: unable to expose API"; }
  window.addEventListener("keydown", e => {
    if (e.ctrlKey && e.shiftKey && e.code === "Digit9") {
      api.toggle(); e.preventDefault(); e.stopImmediatePropagation();
    }
  }, true);
  record("boot", location.href, "installed", "document-start; verify MAIN-world execution");
})();
