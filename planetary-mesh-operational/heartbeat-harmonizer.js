// Deterministic heartbeat and phase helpers for the Kuramoto simulation.
// These are simulation parameters, not claims about measured physical constants.

export const HEARTBEAT_CONFIG = Object.freeze({
  N: 42000,
  f_heartbeat: 7.83,
  pi: Math.PI,
  phi: (1 + Math.sqrt(5)) / 2,
  sqrt5psqrt5: Math.sqrt(5) * Math.sqrt(5)
});

const PHI3 = HEARTBEAT_CONFIG.phi ** 3;
const TAU = 2 * Math.PI;

// Stable base phase for repeatable simulation initialization.
export function getTheta() {
  return Math.PI / 4;
}

// Convert cycles per second to angular frequency (radians per second).
export function getOmega(frequency = HEARTBEAT_CONFIG.f_heartbeat) {
  if (!Number.isFinite(frequency) || frequency < 0) {
    throw new TypeError('frequency must be a finite non-negative number');
  }
  return TAU * frequency;
}

// Deterministic golden-ratio phase distribution; no random seed or ambient state.
export function getPsi(index, theta = getTheta(), omega = getOmega()) {
  if (!Number.isInteger(index) || index < 0) {
    throw new TypeError('index must be a non-negative integer');
  }
  if (!Number.isFinite(theta) || !Number.isFinite(omega)) {
    throw new TypeError('theta and omega must be finite numbers');
  }
  const fractional = (index * 0.6180339887498949) % 1;
  return (theta + TAU * fractional) % TAU;
}

// Kuramoto order parameter magnitude in [0, 1].
export function getGamma(angles) {
  if (!Array.isArray(angles) || angles.some(angle => !Number.isFinite(angle))) {
    throw new TypeError('angles must be an array of finite numbers');
  }
  if (angles.length === 0) return 0;
  let real = 0;
  let imaginary = 0;
  for (const angle of angles) {
    real += Math.cos(angle);
    imaginary += Math.sin(angle);
  }
  return Math.hypot(real, imaginary) / angles.length;
}

export function getZeroPoint() {
  return (PHI3 * HEARTBEAT_CONFIG.sqrt5psqrt5) / (2 * HEARTBEAT_CONFIG.pi);
}

export function getVacuumRes(zeroPoint) {
  return (zeroPoint * HEARTBEAT_CONFIG.phi) / (2 * HEARTBEAT_CONFIG.sqrt5psqrt5);
}

export function getQuantumFlux(vacuumResonance) {
  return (vacuumResonance * PHI3) / (2 * HEARTBEAT_CONFIG.pi);
}

export function getGravWave(quantumFlux) {
  return quantumFlux / (2 * HEARTBEAT_CONFIG.sqrt5psqrt5);
}

export function getCosmicCons(gravityWave) {
  return gravityWave * PHI3;
}

export function initEssenceChain() {
  const eps0 = getZeroPoint();
  const nu = getVacuumRes(eps0);
  const phi_flux = getQuantumFlux(nu);
  const gamma_gw = getGravWave(phi_flux);
  const omega_cc = getCosmicCons(gamma_gw);
  return { eps0, nu, phi_flux, gamma_gw, omega_cc };
}
