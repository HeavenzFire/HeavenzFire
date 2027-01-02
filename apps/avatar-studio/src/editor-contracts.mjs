export const EDITOR_PRIMITIVES = Object.freeze({
  box: Object.freeze({ label: "Box", defaultName: "Box", size: [1, 1, 1] }),
  sphere: Object.freeze({ label: "Sphere", defaultName: "Sphere", radius: 0.5, widthSegments: 32, heightSegments: 20 }),
  cylinder: Object.freeze({ label: "Cylinder", defaultName: "Cylinder", radiusTop: 0.5, radiusBottom: 0.5, height: 1.5, radialSegments: 32 })
});

export function parseTransformValue(value, kind = "position") {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number)) throw new TypeError("transform_value_must_be_finite");
  const limits = {
    position: [-10000, 10000],
    rotation: [-360000, 360000],
    scale: [0.001, 1000]
  };
  if (!Object.hasOwn(limits, kind)) throw new TypeError("transform_kind_invalid");
  const [minimum, maximum] = limits[kind];
  return Math.max(minimum, Math.min(maximum, number));
}

export function primitiveSpec(name) {
  if (typeof name !== "string" || !Object.hasOwn(EDITOR_PRIMITIVES, name)) {
    throw new TypeError("primitive_type_unsupported");
  }
  return EDITOR_PRIMITIVES[name];
}

export function objectDisplayName(object, fallback = "Object") {
  const name = typeof object?.name === "string" ? object.name.trim() : "";
  return name.slice(0, 100) || fallback;
}
