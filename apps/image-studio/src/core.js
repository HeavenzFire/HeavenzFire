export const MODEL_ID = "@cf/black-forest-labs/flux-1-schnell";
export const DAILY_GENERATION_LIMIT = 50;
export const MAX_ASSET_BYTES = 4 * 1024 * 1024;
export const MAX_TOTAL_STORAGE_BYTES = 4 * 1024 * 1024 * 1024;
export const MAX_STORED_ASSETS = 1000;

export function parseGenerateInput(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new TypeError("Request body must be a JSON object");
  const prompt = typeof value.prompt === "string" ? value.prompt.trim() : "";
  if (!prompt) throw new TypeError("Prompt is required");
  if (prompt.length > 2048) throw new RangeError("Prompt must be 2048 characters or fewer");
  const steps = value.steps === undefined ? 20 : value.steps;
  if (!Number.isInteger(steps) || steps < 1 || steps > 30) throw new RangeError("Steps must be an integer from 1 to 30");
  let seed = null;
  if (value.seed !== undefined && value.seed !== null && value.seed !== "") {
    seed = value.seed;
    if (!Number.isSafeInteger(seed) || seed < 0 || seed > 2147483647) throw new RangeError("Seed must be an integer from 0 to 2147483647");
  }
  return { prompt, steps, seed };
}

export function safeTokenEqual(expected, provided) {
  if (typeof expected !== "string" || expected.length < 32 || typeof provided !== "string") return false;
  const length = Math.max(expected.length, provided.length);
  let difference = expected.length ^ provided.length;
  for (let index = 0; index < length; index += 1) {
    difference |= (expected.charCodeAt(index) || 0) ^ (provided.charCodeAt(index) || 0);
  }
  return difference === 0;
}

export function isAssetId(value) {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

export function isJpeg(bytes) {
  return bytes instanceof Uint8Array && bytes.length >= 3 &&
    bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}
