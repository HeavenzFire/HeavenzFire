/**
 * Azazel W4-6 Affective Engine
 *
 * Computes modeled affective coordinates and optional expression proposals.
 * It does not feel, sense, diagnose, or establish consciousness.
 * Pure module: no I/O, sensors, network, clock, or persistent state.
 */

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const finite = (value, name) => {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new TypeError(`${name} must be a finite number`);
  }
  return value;
};
const unit = (value, name) => clamp(finite(value, name), 0, 1);
const signed = (value, name) => clamp(finite(value, name), -1, 1);

function appraisalOf(event, context = {}) {
  const intensity = unit(event.intensity ?? 0, "event.intensity");
  const novelty = unit(context.novelty ?? 0, "context.novelty");
  const goalCongruence = signed(context.goalCongruence ?? 0, "context.goalCongruence");
  const controllability = unit(context.controllability ?? 0.5, "context.controllability");
  const certainty = unit(context.certainty ?? 0.5, "context.certainty");
  const socialRelevance = unit(context.socialRelevance ?? 0, "context.socialRelevance");

  // Positive goal progress raises valence; threat/obstruction lowers it.
  const valence = clamp(
    0.72 * goalCongruence + 0.12 * (controllability - 0.5) +
      0.08 * (certainty - 0.5) - 0.08 * (novelty * (1 - certainty)),
    -1, 1
  );
  const arousal = clamp(
    0.55 * intensity + 0.20 * novelty + 0.15 * (1 - controllability) +
      0.10 * socialRelevance,
    0, 1
  );
  const confidence = clamp(0.25 + 0.45 * certainty + 0.30 * (1 - novelty * 0.5), 0, 1);

  return Object.freeze({
    valence: round(valence),
    arousal: round(arousal),
    confidence: round(confidence),
    factors: Object.freeze({ goalCongruence, novelty, controllability, certainty, socialRelevance })
  });
}

function round(n) { return Math.round(n * 10000) / 10000; }

function labelFor({ valence, arousal }) {
  if (arousal < 0.18 && Math.abs(valence) < 0.18) return "neutral";
  if (valence >= 0.35 && arousal >= 0.55) return "excited-positive";
  if (valence >= 0.2) return arousal < 0.35 ? "content" : "positive-engaged";
  if (valence <= -0.35 && arousal >= 0.55) return "threatened-high-arousal";
  if (valence <= -0.2) return arousal < 0.35 ? "low-mood" : "negative-engaged";
  return arousal >= 0.65 ? "activated-uncertain" : "mixed";
}

function endocrineSignals(affect) {
  // Abstract control values only; not hormones or physiological concentrations.
  const stressLoad = clamp((1 - affect.valence) * 0.35 + affect.arousal * 0.65, 0, 1);
  const recoveryDrive = clamp((1 - affect.arousal) * 0.65 + Math.max(0, affect.valence) * 0.35, 0, 1);
  const activationDrive = clamp(affect.arousal * 0.7 + Math.max(0, affect.valence) * 0.3, 0, 1);
  return Object.freeze({
    semantics: "abstract-control-signals-not-hormone-levels",
    stressLoad: round(stressLoad),
    recoveryDrive: round(recoveryDrive),
    activationDrive: round(activationDrive)
  });
}

function expressionProposal(affect, consent = {}) {
  const permitted = {
    face: consent.face === true,
    voice: consent.voice === true,
    body: consent.body === true
  };
  const positive = Math.max(0, affect.valence);
  const negative = Math.max(0, -affect.valence);
  const intensity = affect.arousal;
  const neutral = affect.label === "neutral";
  const proposal = {
    face: permitted.face ? Object.freeze({
      smile: round(positive * (1 - negative)),
      browTension: round(negative * intensity),
      eyeOpenness: round(clamp(0.35 + intensity * 0.4, 0, 1))
    }) : null,
    voice: permitted.voice ? Object.freeze({
      warmth: round(clamp(0.5 + affect.valence * 0.35, 0, 1)),
      energy: round(intensity),
      pace: round(clamp(0.35 + intensity * 0.5, 0, 1))
    }) : null,
    body: permitted.body ? Object.freeze({
      openness: round(clamp(0.5 + affect.valence * 0.3, 0, 1)),
      movementEnergy: round(intensity),
      stillness: round(1 - intensity)
    }) : null,
    suppressed: Object.freeze(Object.entries(permitted).filter(([, ok]) => !ok).map(([key]) => key)),
    neutral
  };
  return Object.freeze(proposal);
}

function memoryCandidate(event, affect, context = {}) {
  const importance = unit(context.importance ?? 0, "context.importance");
  const novelty = affect.factors.novelty;
  const salience = round(clamp(0.45 * importance + 0.35 * novelty + 0.20 * Math.abs(affect.valence), 0, 1));
  return Object.freeze({
    eventId: String(event.id ?? ""),
    salience,
    eligibleForCallerReview: salience >= 0.5,
    persistence: "not-stored",
    requiresExplicitOptIn: true,
    suggestedRetention: "caller-defined-or-none"
  });
}

/**
 * @param {{id?: string, kind?: string, intensity?: number}} event
 * @param {object} options
 * @param {object} [options.appraisal]
 * @param {{face?: boolean,voice?: boolean,body?: boolean}} [options.consent]
 * @param {boolean} [options.memoryOptIn] Does not persist anything; documents caller intent only.
 */
export function evaluateAffect(event, options = {}) {
  if (!event || typeof event !== "object" || Array.isArray(event)) {
    throw new TypeError("event must be an object");
  }
  const appraisal = appraisalOf(event, options.appraisal ?? {});
  const affect = Object.freeze({
    ...appraisal,
    label: labelFor(appraisal),
    epistemicStatus: "modeled-affect-not-felt-experience",
    consciousnessClaim: false
  });
  const candidate = memoryCandidate(event, affect, options.appraisal ?? {});
  return Object.freeze({
    affect,
    endocrine: endocrineSignals(affect),
    expression: expressionProposal(affect, options.consent ?? {}),
    memory: Object.freeze({
      ...candidate,
      callerOptIn: options.memoryOptIn === true,
      persistence: "not-stored"
    })
  });
}
