// ==UserScript==
// @name         HeavenzFire Integrity Gatekeeper
// @namespace    https://heavenzfire.org/
// @version      1.3.0
// @description  Document-start, in-memory telemetry gate with diagnostics and reversible kill switch.
// @match        https://chatgpt.com/*
// @match        https://*.chatgpt.com/*
// @match        https://muse.ai/*
// @match        https://*.muse.ai/*
// Local-only harness origins; do not use a remotely hosted harness.
// @match        http://localhost/*
// @match        http://127.0.0.1/*
// @allFrames    true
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
    imageSetAttribute: window.Element?.prototype.setAttribute,
    xhrSetHeader: window.XMLHttpRequest?.prototype.setRequestHeader,
    cssSetProperty: window.CSSStyleDeclaration?.prototype.setProperty,
    cssTextDescriptor: window.CSSStyleDeclaration && Object.getOwnPropertyDescriptor(window.CSSStyleDeclaration.prototype, "cssText"),
    linkHrefDescriptor: window.HTMLLinkElement && Object.getOwnPropertyDescriptor(window.HTMLLinkElement.prototype, "href"),
    linkRelDescriptor: window.HTMLLinkElement && Object.getOwnPropertyDescriptor(window.HTMLLinkElement.prototype, "rel"),
    anchorPingDescriptor: window.HTMLAnchorElement && Object.getOwnPropertyDescriptor(window.HTMLAnchorElement.prototype, "ping")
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
      at: Date.now(), kind, decision, host: p.host,
      // Do not persist URL paths: application paths may contain conversation, account, or resource identifiers.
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
  const telemetryURL = value => classify(value, "resource").block;
  function classifyCSS(value) {
    const text = String(value || "");
    const urls = [...text.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/gi)].map(m => m[2]);
    for (const u of urls) { const d = classify(u, "css"); if (d.block) return d; }
    return { block: false, reason: "allow" };
  }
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
    const WrappedWebSocket = new Proxy(Native.ws, { construct(target, args, newTarget) {
      const d = classify(args[0], "websocket");
      if (active() && d.block) {
        record("websocket", args[0], "blocked", d.reason);
        const t = new EventTarget(); Object.setPrototypeOf(t, target.prototype);
        Object.defineProperties(t, { url: { value: String(args[0]), enumerable: true }, readyState: { value: 3, enumerable: true }, bufferedAmount: { value: 0 }, extensions: { value: "" }, protocol: { value: "" } });
        for (const k of ["onopen", "onmessage", "onerror", "onclose"]) Object.defineProperty(t, k, { value: null, writable: true });
        t.send = noop; t.close = noop; return t;
      }
      if (active()) record("websocket", args[0], "allowed", d.reason);
      return Reflect.construct(target, args, newTarget);
    }});
    defineGlobal("WebSocket", WrappedWebSocket, "WebSocket");
  }

  if (Native.es) {
    const WrappedEventSource = new Proxy(Native.es, { construct(target, args, newTarget) {
      const d = classify(args[0], "eventsource");
      if (active() && d.block) {
        record("eventsource", args[0], "blocked", d.reason);
        const t = new EventTarget(); Object.setPrototypeOf(t, target.prototype);
        Object.defineProperties(t, { url: { value: String(args[0]), enumerable: true }, readyState: { value: 2, enumerable: true }, withCredentials: { value: !!args[1]?.withCredentials } });
        for (const k of ["onopen", "onmessage", "onerror"]) Object.defineProperty(t, k, { value: null, writable: true });
        t.close = noop; return t;
      }
      if (active()) record("eventsource", args[0], "allowed", d.reason);
      return Reflect.construct(target, args, newTarget);
    }});
    defineGlobal("EventSource", WrappedEventSource, "EventSource");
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
    const W = new Proxy(Native.worker, { construct(target, args, newTarget) {
      const d = classify(args[0], "worker");
      if (active() && d.block) { record("worker", args[0], "blocked", d.reason); const t = fakeWorker("Worker"); Object.setPrototypeOf(t, target.prototype); return t; }
      if (active()) record("worker", args[0], "allowed", d.reason);
      return Reflect.construct(target, args, newTarget);
    }});
    defineGlobal("Worker", W, "Worker");
  }
  if (Native.sharedWorker) {
    const SW = new Proxy(Native.sharedWorker, { construct(target, args, newTarget) {
      const d = classify(args[0], "sharedworker");
      if (active() && d.block) { record("sharedworker", args[0], "blocked", d.reason); const t = fakeWorker("SharedWorker"); Object.setPrototypeOf(t, target.prototype); return t; }
      if (active()) record("sharedworker", args[0], "allowed", d.reason);
      return Reflect.construct(target, args, newTarget);
    }});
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
    if (active() && this instanceof HTMLLinkElement && n === "href" && /(?:preconnect|dns-prefetch|prefetch)/i.test(this.rel || "")) {
      const d = classify(value, "resource-hint"); if (d.block) { record("resource-hint", value, "blocked", d.reason); return; }
    }
    if (active() && this instanceof HTMLLinkElement && n === "rel" && /(?:preconnect|dns-prefetch|prefetch)/i.test(String(value))) {
      const d = classify(this.href, "resource-hint"); if (d.block) { record("resource-hint.rel", this.href, "blocked", d.reason); return; }
    }
    if (active() && this instanceof HTMLAnchorElement && n === "ping") {
      const d = classifyImageValue(value); if (d.block) { record("anchor.ping", value, "blocked", d.reason); return; }
    }
    return Reflect.apply(Native.imageSetAttribute, this, arguments);
  }, "Element.setAttribute");

  if (Native.linkHrefDescriptor?.set && Native.linkHrefDescriptor.configurable) {
    const d = Native.linkHrefDescriptor;
    try { Object.defineProperty(HTMLLinkElement.prototype, "href", { ...d, set(value) {
      if (active() && /(?:preconnect|dns-prefetch|prefetch)/i.test(this.rel || "")) {
        const x = classify(value, "resource-hint"); if (x.block) { record("resource-hint", value, "blocked", x.reason); return; }
      }
      return Reflect.apply(d.set, this, [value]);
    }, configurable: !HARDEN_DESCRIPTORS }); state.wrappers["link.href"] = true; } catch (e) { state.lastError = "link.href: " + String(e); }
  }
  if (Native.linkRelDescriptor?.set && Native.linkRelDescriptor.configurable) {
    const d = Native.linkRelDescriptor;
    try { Object.defineProperty(HTMLLinkElement.prototype, "rel", { ...d, set(value) {
      if (active() && /(?:preconnect|dns-prefetch|prefetch)/i.test(String(value))) {
        const x = classify(this.href, "resource-hint"); if (x.block) { record("resource-hint.rel", this.href, "blocked", x.reason); return; }
      }
      return Reflect.apply(d.set, this, [value]);
    }, configurable: !HARDEN_DESCRIPTORS }); state.wrappers["link.rel"] = true; } catch (e) { state.lastError = "link.rel: " + String(e); }
  }
  if (Native.anchorPingDescriptor?.set && Native.anchorPingDescriptor.configurable) {
    const d = Native.anchorPingDescriptor;
    try { Object.defineProperty(HTMLAnchorElement.prototype, "ping", { ...d, set(value) {
      if (active()) { const x = classifyImageValue(value); if (x.block) { record("anchor.ping", value, "blocked", x.reason); return; } }
      return Reflect.apply(d.set, this, [value]);
    }, configurable: !HARDEN_DESCRIPTORS }); state.wrappers["anchor.ping"] = true; } catch (e) { state.lastError = "anchor.ping: " + String(e); }
  }
  if (Native.cssSetProperty) defineMethod(CSSStyleDeclaration.prototype, "setProperty", function(name, value) {
    if (active()) { const d = classifyCSS(value); if (d.block) { record("css.setProperty", value, "blocked", d.reason); return; } }
    return Reflect.apply(Native.cssSetProperty, this, arguments);
  }, "CSSStyleDeclaration.setProperty");
  if (Native.cssTextDescriptor?.set && Native.cssTextDescriptor.configurable) {
    const d = Native.cssTextDescriptor;
    try { Object.defineProperty(CSSStyleDeclaration.prototype, "cssText", { ...d, set(value) {
      if (active()) { const x = classifyCSS(value); if (x.block) { record("css.cssText", value, "blocked", x.reason); return; } }
      return Reflect.apply(d.set, this, [value]);
    }, configurable: !HARDEN_DESCRIPTORS }); state.wrappers["CSSStyleDeclaration.cssText"] = true; } catch (e) { state.lastError = "cssText: " + String(e); }
  }

  try {
    const old = Object.getOwnPropertyDescriptor(window, "fbq");
    if (!old || old.configurable) Object.defineProperty(window, "fbq", {
      configurable: !HARDEN_DESCRIPTORS, enumerable: true, get: () => noop,
      set: () => record("fbq", "https://www.facebook.com/tr/", "blocked", "assignment-attempt")
    });
    state.wrappers.fbq = true;
  } catch (e) { state.lastError = "fbq: " + String(e); }

  // @allFrames asks compatible userscript managers to execute this complete bootstrap
  // in each matching frame at document-start. Cross-origin frames on unrelated origins
  // remain outside userscript match permissions and cannot be inspected by the parent.
  const visited = new WeakMap();
  function noteFrame(frame) {
    const child = frame.contentWindow;
    if (!child) return;
    const previous = visited.get(child);
    try {
      const doc = child.document;
      const docURL = doc.URL;
      // Do not count the transient same-origin initial about:blank document for
      // an iframe that is already navigating to a declared src URL.
      if (frame.getAttribute("src") && docURL === "about:blank") return;
      const marker = "same-origin:" + docURL;
      if (previous === marker) return;
      visited.set(child, marker);
      state.framesVisited++;
    } catch (_) {
      // A WindowProxy survives navigation. Remember its inaccessible state so
      // repeated mutation/load observations do not inflate the counter.
      if (previous !== "cross-origin") {
        visited.set(child, "cross-origin");
        state.framesSkipped++;
      }
    }
  }
  try {
    const scan = root => {
      if (!root?.querySelectorAll) return;
      root.querySelectorAll("iframe").forEach(noteFrame);
    };
    const startFrames = () => {
      scan(document);
      const observer = new MutationObserver(records => {
        for (const r of records) for (const n of r.addedNodes) {
          if (n.nodeType !== 1) continue;
          if (n.tagName === "IFRAME") noteFrame(n);
          scan(n);
        }
      });
      observer.observe(document.documentElement || document, { childList: true, subtree: true });
      document.addEventListener("load", e => {
        if (e.target instanceof HTMLIFrameElement) noteFrame(e.target);
      }, true);
    };
    if (document.documentElement) startFrames();
    else new MutationObserver((_, ob) => {
      if (document.documentElement) { ob.disconnect(); startFrames(); }
    }).observe(document, { childList: true, subtree: true });
  } catch (e) { state.lastError = "iframe-observer: " + String(e); }

  // Detect replacement attempts after bootstrap. This is diagnostic, not a sandbox:
  // another isolated realm or a privileged extension can still change browser behavior.
  const expected = { fetch: window.fetch, sendBeacon: Navigator.prototype.sendBeacon,
    xhrOpen: XMLHttpRequest?.prototype.open, xhrSend: XMLHttpRequest?.prototype.send,
    WebSocket: window.WebSocket, EventSource: window.EventSource, Worker: window.Worker,
    SharedWorker: window.SharedWorker };
  const integrityCheck = () => {
    for (const [name, fn] of Object.entries(expected)) {
      const current = name === "sendBeacon" ? Navigator.prototype.sendBeacon :
        name === "xhrOpen" ? XMLHttpRequest?.prototype.open : name === "xhrSend" ? XMLHttpRequest?.prototype.send : window[name];
      if (current !== fn) { record("integrity", name, "tampered", "wrapped API identity changed"); state.lastError = "API replaced: " + name; }
    }
  };
  const integrityTimer = window.setInterval(integrityCheck, 2000);
  state.wrappers.integrityMonitor = !!integrityTimer;

  const api = Object.freeze({
    version: VERSION,
    get active() { return state.active; },
    disable(reason = "manual") { state.active = false; record("control", "", "disabled", reason); return true; },
    enable() { state.active = true; record("control", "", "enabled"); return true; },
    toggle() { state.active = !state.active; record("control", "", state.active ? "enabled" : "disabled"); return state.active; },
    diagnostics() {
      return Object.freeze({ version: VERSION, active: state.active, installedAt: state.installedAt,
        framesVisited: state.framesVisited, framesSkipped: state.framesSkipped,
        limitations: ["No browser-network enforcement; pair with extension DNR rules", "No inspection of worker internals", "Only frames matching userscript metadata receive full bootstrap", "CSS stylesheet/network loads and browser-managed requests may bypass page hooks", "API integrity monitoring is diagnostic, not a security boundary"],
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
  record("boot", location.href, "installed", "document-start; verify MAIN-world execution and allFrames support");
})();
