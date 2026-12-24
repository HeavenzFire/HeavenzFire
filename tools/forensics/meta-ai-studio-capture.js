/*
 * Guardian read-only DevTools helper.
 * Run only in the user's own signed-in browser session.
 *
 * Does NOT read cookie values, authorization headers, request bodies,
 * local/session storage values, or page text. Does NOT send network requests.
 * Does NOT replay requests or alter account/site state.
 *
 * Manual payload workflow:
 *   1. Inspect a request's visible Payload tab in DevTools.
 *   2. Parse/construct the already-visible payload object locally.
 *   3. Run: __guardianAudit.inventoryPayloadFields(payloadObject)
 *   4. Save only the returned field paths/types.
 *
 * Script provenance workflow:
 *   __guardianAudit.classifySourceText("https://host/path.js", sourceText)
 * Pass only source text legitimately visible in DevTools. Output contains
 * sanitized URL, line numbers, and heuristic categories, never source lines.
 */
(() => {
  "use strict";

  const KEY_NAMES = [
    "banzai:last_storage_flush",
    "signal_flush_timestamp",
    "mutex_banzai"
  ];

  function sanitizeUrl(input) {
    try {
      const u = new URL(String(input), location.href);
      // Drop query/fragment (may contain identifiers or tokens); mask
      // UUIDs, long hex strings, and long numeric path segments.
      const path = u.pathname.split("/").map(part => {
        if (/^[0-9a-f]{16,}$/i.test(part)) return ":redacted";
        if (/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(part)) return ":redacted";
        if (/^\d{6,}$/.test(part)) return ":redacted";
        return part;
      }).join("/");
      return { origin: u.origin, path };
    } catch {
      return { origin: "unparseable", path: ":redacted" };
    }
  }

  function storageKeyInventory(storage) {
    let keyCount = 0;
    const targetKeysPresent = Object.fromEntries(KEY_NAMES.map(key => [key, false]));
    try {
      keyCount = storage.length;
      for (let i = 0; i < keyCount; i += 1) {
        const key = storage.key(i);
        if (typeof key === "string" && Object.prototype.hasOwnProperty.call(targetKeysPresent, key)) {
          targetKeysPresent[key] = true;
        }
      }
    } catch {
      return { accessible: false, keyCount: null, targetKeysPresent };
    }
    return { accessible: true, keyCount, targetKeysPresent };
  }

  function typeOnly(value) {
    if (value === null) return "null";
    if (Array.isArray(value)) return "array";
    return typeof value;
  }

  function safeFieldSegment(key) {
    const segment = String(key);
    const looksLikeEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(segment);
    const looksLikeIdentifier = /^\d{6,}$/.test(segment)
      || /^[0-9a-f]{16,}$/i.test(segment)
      || /^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(segment);
    const looksLikeCredential = /^(?:bearer\s+)?[A-Za-z0-9_-]{32,}\.?[A-Za-z0-9_-]*$/i.test(segment);
    return (looksLikeEmail || looksLikeIdentifier || looksLikeCredential)
      ? "[dynamic-key-redacted]" : segment;
  }

  function inventoryPayloadFields(payload, maxDepth = 8, maxFields = 500) {
    const fields = [];
    const seen = new WeakSet();

    function walk(value, path, depth) {
      if (fields.length >= maxFields || depth > maxDepth) return;
      if (value && typeof value === "object") {
        if (seen.has(value)) return;
        seen.add(value);
        if (Array.isArray(value)) {
          fields.push({ path: path || "$", type: "array" });
          for (let i = 0; i < Math.min(value.length, 3); i += 1) {
            const item = value[i];
            if (item && typeof item === "object") walk(item, path + "[]", depth + 1);
          }
          return;
        }
        const keys = Object.keys(value);
        if (path) fields.push({ path, type: "object" });
        for (const key of keys) {
          if (fields.length >= maxFields) break;
          const child = value[key];
          const safeKey = safeFieldSegment(key);
          const childPath = path ? path + "." + safeKey : safeKey;
          if (child && typeof child === "object") {
            walk(child, childPath, depth + 1);
          } else {
            fields.push({ path: childPath, type: typeOnly(child) });
          }
        }
        return;
      }
      fields.push({ path: path || "$", type: typeOnly(value) });
    }

    walk(payload, "$", 0);
    return {
      generatedAt: new Date().toISOString(),
      policy: "field paths and broad types only; primitive values omitted; identifier-like dynamic keys redacted",
      truncated: fields.length >= maxFields,
      fields
    };
  }

  function classifySourceText(scriptUrl, sourceText) {
    const lines = String(sourceText).split(/\r?\n/);
    const matches = [];
    const readPatterns = [
      /\.getItem\s*\(/,
      /\[['"][^'"]+['"]\]/,
      /\bget\s*\(/
    ];
    const writePatterns = [
      /\.setItem\s*\(/,
      /\[['"][^'"]+['"]\]\s*=/,
      /\b[A-Za-z_$][\w$]*\s*=(?!=|>)/
    ];
    const deletePatterns = [/\.removeItem\s*\(/, /\bdelete\s+/];

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      for (const key of KEY_NAMES) {
        const offset = line.indexOf(key);
        if (offset < 0) continue;
        const categories = ["STRING_OR_IDENTIFIER_OCCURRENCE"];
        if (readPatterns.some(re => re.test(line))) categories.push("POSSIBLE_READ");
        if (writePatterns.some(re => re.test(line))) categories.push("POSSIBLE_WRITE_OR_DEFINE");
        if (deletePatterns.some(re => re.test(line))) categories.push("POSSIBLE_DELETE");
        matches.push({ key, line: i + 1, column: offset + 1, categories });
      }
    }

    return {
      script: sanitizeUrl(scriptUrl),
      occurrenceCount: matches.length,
      matches,
      warning: "Heuristic triage only. Verify the exact target operation, wrappers, aliases, control flow, reachability, and call sites manually."
    };
  }

  function captureSnapshot(label) {
    const localKeys = storageKeyInventory(localStorage);
    const sessionKeys = storageKeyInventory(sessionStorage);
    const resources = performance.getEntriesByType("resource").map(entry => {
      const url = sanitizeUrl(entry.name);
      return {
        ...url,
        initiatorType: String(entry.initiatorType || "unknown"),
        startTimeMs: Math.round(entry.startTime),
        durationMs: Math.round(entry.duration * 10) / 10,
        transferSize: Number.isFinite(entry.transferSize) ? entry.transferSize : null
      };
    });

    const scripts = Array.from(document.scripts).map(script => ({
      src: script.src ? sanitizeUrl(script.src) : { origin: location.origin, path: "inline-script" },
      kind: script.src ? "external-script-element" : "inline-script-element"
    }));

    const requestCounts = {};
    for (const resource of resources) {
      const key = resource.origin + resource.path + "|" + resource.initiatorType;
      requestCounts[key] = (requestCounts[key] || 0) + 1;
    }

    const bz = resources
      .filter(resource => /\/ajax\/bz\/?$/.test(resource.path))
      .map(({ origin, path, initiatorType, startTimeMs, durationMs }) =>
        ({ origin, path, initiatorType, startTimeMs, durationMs }));

    return {
      schema: "guardian-meta-ai-studio-capture.v1",
      label: String(label || "unlabeled").slice(0, 64),
      capturedAt: new Date().toISOString(),
      pageOrigin: location.origin,
      privacySignals: {
        globalPrivacyControl: typeof navigator.globalPrivacyControl === "boolean"
          ? navigator.globalPrivacyControl : null,
        doNotTrack: navigator.doNotTrack || null
      },
      storageKeyNames: {
        localStorage: localKeys,
        sessionStorage: sessionKeys,
        scope: "target Banzai key names only; unrelated storage key names are not exported"
      },
      scriptElements: { count: scripts.length, entries: scripts },
      resourceRequests: {
        count: resources.length,
        endpointInitiatorCounts: requestCounts,
        ajaxBz: bz
      },
      exclusions: [
        "No cookie values or cookie names read",
        "No storage values read",
        "Only target Banzai key-name presence is exported; unrelated storage key names are omitted",
        "Identifier-like dynamic payload keys are replaced with a redaction marker",
        "No request headers or bodies read",
        "No response bodies read",
        "URL query strings and fragments removed",
        "No network transmission performed"
      ]
    };
  }

  function downloadJson(filename, object) {
    const blob = new Blob([JSON.stringify(object, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const api = Object.freeze({
    inventoryPayloadFields,
    classifySourceText,
    captureSnapshot,
    downloadJson
  });

  Object.defineProperty(window, "__guardianAudit", {
    value: api,
    configurable: true,
    enumerable: false,
    writable: false
  });

  console.info("Guardian read-only helper installed. No network requests or sensitive values were accessed.");
})();
