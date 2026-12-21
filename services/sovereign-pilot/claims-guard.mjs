/**
 * Pure, dependency-free claim checker for the two sovereign-pilot sales documents.
 * The caller supplies document text; this module performs no file, network, or host I/O.
 */

const FORBIDDEN = Object.freeze([
  { code: "GUARANTEED_OUTCOME", pattern: /\\bguarantee(?:d|s)?\\b/i },
  {
    code: "LIVES_SAVED",
    pattern: /\\b(?:saved\\s+[1-9]\\d*\\s+lives?|[1-9]\\d*\\s+lives?\\s+(?:have\\s+been\\s+)?saved|lives?\\s+(?:have\\s+been\\s+)?saved)\\b/i
  },
  {
    code: "FAMILIES_SERVED",
    pattern: /\\b(?:served\\s+[1-9]\\d*\\s+famil(?:y|ies)|[1-9]\\d*\\s+famil(?:y|ies)\\s+(?:have\\s+been\\s+)?served|famil(?:y|ies)\\s+(?:have\\s+been\\s+)?served)\\b/i
  },
  { code: "POSITIVE_CLIENT_COUNT", pattern: /\\b(?:we\\s+have\\s+)?[1-9]\\d*\\s+(?:paying\\s+)?clients?\\b|\\bclients?\\s*:\\s*[1-9]\\d*\\b|\\bclient\\s+count\\s*[:=]\\s*[1-9]\\d*\\b/i },
  { code: "POSITIVE_REVENUE", pattern: /\\brevenue(?:\\s+to\\s+date)?\\s*[:=]\\s*\\$?\\s*[1-9]\\d*(?:\\.\\d{1,2})?\\b|\\$[1-9]\\d*(?:\\.\\d{1,2})?\\s+(?:in\\s+)?revenue\\b/i },
  { code: "TESTIMONIAL_CLAIM", pattern: /\\btestimonial\\b/i },
  { code: "HIPAA_STATUS_CLAIM", pattern: /\\bHIPAA[\\s-]*(?:compliant|certified)\\b|\\bHIPAA\\s+certification\\b/i },
  { code: "ABSOLUTE_SECURITY_CLAIM", pattern: /\\b100\\s*%\\s*secure\\b/i }
]);

// Disclosures must be complete standalone bullet lines in each document.
// A mention elsewhere in prose cannot substitute for the explicit truth-control block.
const REQUIRED = Object.freeze([
  { code: "ASSESSMENT_CREDIT", text: "$250 credited toward pilot" },
  { code: "NO_CLIENT_DATA", text: "No client data during assessment" },
  { code: "ZERO_CLIENTS_REVENUE", text: "zero clients and zero revenue to date" },
  { code: "HUMAN_APPROVAL", text: "human approves anything that sends or changes a record" }
]);

function hasRequiredLine(content, text) {
  const escaped = text.replace(/[.*+?^${}()|[\\]\\]/g, "\\$&");
  return new RegExp("^[ \\t]*-[ \\t]*" + escaped + "[ \\t]*$", "im").test(content);
}

/**
 * @param {{playbook: string, checklist: string}} documents
 * @returns {{valid: boolean, errors: Array<{document: string, code: string, detail: string}>}}
 */
export function checkClaims(documents) {
  const errors = [];
  for (const document of ["playbook", "checklist"]) {
    const content = documents?.[document];
    if (typeof content !== "string") {
      errors.push({ document, code: "DOCUMENT_MISSING", detail: "Document text is required." });
      continue;
    }
    for (const rule of FORBIDDEN) {
      if (rule.pattern.test(content)) {
        errors.push({ document, code: rule.code, detail: "Forbidden claim pattern detected." });
      }
    }
    for (const rule of REQUIRED) {
      if (!hasRequiredLine(content, rule.text)) {
        errors.push({ document, code: "REQUIRED_HONEST_LINE_MISSING", detail: rule.code });
      }
    }
  }
  return { valid: errors.length === 0, errors };
}

export const CLAIM_GUARD_RULES = Object.freeze({
  forbidden: Object.freeze(FORBIDDEN.map(({ code }) => code)),
  required: Object.freeze(REQUIRED.map(({ code, text }) => ({ code, text })))
});
