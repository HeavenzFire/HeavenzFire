# W4-2 — Azazel Body Engine
Status: proposal/specification; implementation must pass the acceptance gates below.
Repository: HeavenzFire/HeavenzFire
Branch: worker/w4-2-azazel-body-engine-20261214
Parent work: feat/azazel-embodied-synthetic-human-master-spec
Owner workflow: GPT authors and integrates; Muse independently verifies; Zach approves. No merge to main.

## 1. Purpose and non-goals

Define a modular, evidence-aware GLTF 2.0 embodiment for an anatomically complete synthetic human. Primary use is medical research, anatomy education, disease-investigation visualization, and controlled physiological-state emulation.

This is a representation and research platform, not a clinically validated digital twin, diagnostic system, treatment recommender, or substitute for human-subject research governance. Geometry does not imply physiological validity. Every modeled quantity carries provenance, units, model version, uncertainty, and validation status.

Include all human anatomical systems, including reproductive anatomy, with neutral clinical presentation. No sexualized camera, pose, texture, or interaction defaults. Adult reference morphology is the default; age/sex-related variation is an explicit, sourced parameterization, not an inferred identity attribute.

Do not rebuild the existing Avatar Body service, movement/perception history, Digital Brain, dashboard, or persistent identity registry. Extend the existing Embodiment API and preserve the separation:
agent mind/inference fabric -> Embodiment API (identity/state/events/permissions) -> replaceable appearance/motion/presence/render engines.

## 2. GLTF scene contract

Target glTF 2.0 / GLB. Core assets must remain viewable without proprietary extensions. Use standard nodes, meshes, skins, inverse bind matrices, animations, morph targets, PBR materials, and documented node extras. Optional extensions must be capability-detected and have a graceful fallback.

Scene roots:
- AzazelRoot: stable model origin, +Y up, meters, right-handed coordinates.
- RigRoot: one canonical humanoid skeleton.
- Surface: skin and visible external morphology.
- SkeletalSystem: bones, joints, cartilage, ligaments, tendons.
- MuscularSystem: named superficial/deep muscle groups and fascia.
- OrganSystems: independently selectable organ meshes grouped by system.
- VascularSystem: arteries, veins, capillary beds (LOD-aware).
- NervousSystem: CNS, peripheral nerves, ganglia (LOD-aware).
- TissueCompartments: dermis, hypodermis, fascia, adipose, connective tissue.
- ResearchOverlays: non-destructive annotations, lesions, masks, heatmaps and measurement guides.
- Attachments: optional clothing, sensors and external devices; never fused into anatomical source meshes.

Node extras contract: anatomyId, systemId, structureId, laterality (left/right/midline/not-applicable), anatomicalRegion, tissueType, sourceRefs[], licenseId, assetVersion, lodLevel, visibilityGroup, clinicalLabel, and optional parentStructureId. Extras are metadata, not executable code.

Canonical naming: snake_case stable IDs; human-readable labels stored separately. IDs are never recycled. Left/right structures must be distinct records. Units are SI; mesh coordinates in meters; all transforms applied before export. Origin and anatomical orientation are documented in every asset manifest.

## 3. Anatomical layer model

### Skeletal and connective
- Axial and appendicular skeleton, skull, vertebral column, thoracic cage, pelvis, limbs, hands and feet.
- Joint surfaces, cartilage, menisci/discs where applicable, ligaments, tendons and major fascia planes.
- Bone surface is distinct from marrow/cancellous representation. Internal microstructure is an optional research dataset, not a default real-time mesh.

### Muscular
- Named superficial and deep skeletal muscles with origin/insertion metadata where evidence permits.
- Muscle bellies, tendons, aponeuroses and fascial compartments separated.
- Muscle deformation is driven by rig pose and validated corrective shapes; do not imply force/activation from pose alone.
- Smooth, cardiac and skeletal muscle tissue are distinguished in metadata and organ assets.

### Organs and systems
- Cardiovascular: heart chambers/valves, major arteries/veins and LOD-aware microvasculature.
- Respiratory: airway tree, lungs, lobes, pleura and diaphragm.
- Digestive: oral cavity through rectum, accessory organs, mesenteries and peritoneal compartments.
- Nervous: brain regions, spinal cord, peripheral nerve trunks and sensory/motor pathways.
- Endocrine: major glands and endocrine organs.
- Urinary: kidneys, ureters, bladder, urethra.
- Reproductive: internal/external structures for the selected reference anatomy; clinical neutral labels and access controls for sensitive views.
- Lymphatic/immune: major nodes, ducts, spleen, thymus and selected tissue structures.
- Integumentary: skin, hair-bearing regions, nails, sweat/sebaceous structures at appropriate LOD.
- Hematologic: blood represented as a material/flow or data overlay, not millions of particle meshes.
- Organ meshes are independently addressable and may be hidden, sectioned, clipped or replaced without modifying source geometry.

### Skin and soft tissue
- Surface skin is a separate render layer with PBR material parameters and optional region-specific maps.
- Dermis, hypodermis, adipose and fascia are separate anatomical compartments where data supports them.
- Soft-tissue displacement uses bounded, stable deformation; no uncontrolled per-frame volumetric solver on baseline hardware.
- Clinical overlays are decals/volumes or separate meshes, never destructive edits to source assets.

## 4. Rig and animation contract

One canonical humanoid skeleton with stable bone IDs and a documented mapping to a common humanoid profile (VRM humanoid mapping may be supplied as an adapter; GLTF remains canonical). Include pelvis/root, spine segments, neck/head, clavicles, scapulae, upper/lower arms, hands/fingers, upper/lower legs, feet/toes, jaw and eye controls. Optional organ-specific helper bones must be namespaced and must not change canonical bone IDs.

Requirements:
- Correct parent hierarchy; no cycles; finite transforms; normalized quaternions.
- Skin weights sum to 1 within tolerance; max 4 influences for baseline runtime, optional 8-influence high tier.
- Dual-quaternion skinning may be used by renderers; assets must have linear-blend fallback.
- Motion clips: idle, breathing, blink, gaze, reach, sit, stand, walk, rest/recovery. Clinical pose set: anatomical, neutral standing, supine, prone, lateral, seated.
- Animation clips are data assets with explicit units, frame rate, source and rights. No forced autonomous movement; embodiment actions remain governed by existing permissions/consent gates.

## 5. Blendshape / morph-target vocabulary

Morph targets are sparse, named, versioned and grouped. Required groups:
- Face: brow_inner_up/down, brow_outer_up/down, eye_blink_l/r, eye_wide_l/r, cheek_raise_l/r, nose_sneer_l/r, jaw_open/left/right, mouth_smile/frown_l/r, lip_pucker, lip_press, mouth_funnel, tongue_out.
- Expression-neutral controls must support a neutral clinical baseline and must not encode emotion as a medical fact.
- Body shape: stature_scale, shoulder_width, thorax_depth, pelvic_width, limb_proportion_* and region-specific soft_tissue_* controls. Parameters are bounded and not used to infer personal identity.
- Correctives: joint_pose_corrective_<joint>_<pose>, muscle_bulge_<muscle>_<state>, skin_fold_<region>_<state>.
- Respiratory motion: thorax_expand, diaphragm_lower, abdomen_expand. These are visual controls only unless linked to a separately validated physiology model.
- Clinical deformation: lesion_<anatomyId>_<variant>, edema_<region>, scar_<region>, atrophy_<muscleId>, fracture_displacement_<boneId>. Clinical overlays require dataset provenance and must not overwrite baseline geometry.

No morph target may change canonical skeleton identity or stable anatomy IDs. Clamp input weights to documented ranges; reject NaN/Infinity.

## 6. Body-state contract

The body state is a versioned snapshot associated with agentId and embodimentId, not an unbounded free-form object. Schema at schemas/body-state.schema.json.

State partitions:
- identity/reference: agentId, embodimentId, schemaVersion, modelVersion, timestamp.
- posture/motion: poseId, joint transforms, velocity, motionClip, activityLevel.
- surface: temperature map, hydration/appearance parameters, skin condition annotations.
- physiology (optional, model-backed): heartRate, respiratoryRate, bloodPressure, oxygenSaturation, temperature, glucose, hydration, perfusion and other values only with units, provenance and validation metadata.
- anatomy findings: findingId, anatomyId, findingType, severity scale definition, spatial extent, source, confidence, status.
- uncertainty: per-field confidence/intervals and model limitations.
- governance: consent scope, purpose, access class, retention class, audit event reference.

Rules:
- Missing is not zero; unknown is represented as absent or status=unknown.
- Never silently synthesize a normal clinical value.
- Separate observed, user-entered, literature-derived, simulated, and inferred values using sourceKind.
- Every physiological field requires unit, sourceKind, modelId/sourceRef, observedAt or simulatedAt, uncertainty, and validationState.
- Reject values outside declared hard bounds; warn on clinically unusual but technically representable values. Bounds are software safety limits, not diagnostic thresholds.
- No patient data in fixtures, screenshots, logs, sample assets or public test artifacts.
- State updates are atomic, schema-validated, size-bounded, permission-checked and append an immutable event to the existing event history.

## 7. Asset production and provenance pipeline

1. Source selection: choose public-domain, CC0, CC-BY-compatible, institutionally licensed, commissioned, or original assets. Record source URL/identifier, author, license version, attribution, access date, modifications and redistribution constraints.
2. Evidence review: anatomy labels map to an authoritative nomenclature (e.g., FIPAT/Terminologia Anatomica where licensing permits); record edition and source citation. Disputed/variant anatomy is labeled rather than collapsed.
3. Modeling: create high-resolution source meshes with separate structures and consistent topology; preserve source files outside runtime bundle.
4. Retopology/UV: generate render meshes; retain source-to-runtime mapping and region IDs.
5. Rigging: bind canonical skeleton; validate weights, pose range and corrective shapes.
6. Materials: PBR maps; no baked clinical finding in base texture.
7. LOD: author high, medium, low and impostor/diagram tiers; preserve anatomy IDs across LOD.
8. Export: GLB plus JSON manifest, schema validation, texture audit, coordinate/unit audit, license manifest and SHA-256 checksums.
9. Review: anatomical review by qualified reviewer for medical claims; technical review for topology, rig, performance and provenance.
10. Release: immutable version, signed manifest, changelog, known limitations, rollback pointer.

License policy:
- Prefer CC0/public-domain or commissioned assets for core distribution.
- CC-BY requires attribution bundled with asset and in UI credits.
- Share-alike assets must be isolated and reviewed for compatibility before redistribution.
- Non-commercial, no-derivatives, research-only, unclear, scraped, or provenance-unknown assets are not admitted to distributable core.
- Do not assume an anatomical fact is copyrighted; asset geometry, textures, scans, datasets and labels can carry separate rights.
- Maintain a machine-readable THIRD_PARTY_ASSETS manifest; block packaging when required license fields are missing.

## 8. Performance budgets and degradation

Target low-end local profile (GTX 1650 4 GB, approximately 7.4 GB system RAM):
- Baseline interactive scene: <= 100k visible triangles, <= 2 draw calls per material/mesh group where practical, <= 2k visible scene nodes, <= 128 active morph targets (face/body subset only).
- GPU resident textures <= 512 MB; total GLB loaded for base avatar <= 150 MB; streaming anatomy packs loaded on demand.
- CPU state update p95 <= 8 ms at 30 Hz; render target 30 FPS at 1080p on reference profile, measured rather than assumed.
- Main-thread blocking <= 50 ms per asset chunk; parsing/decoding off-thread where runtime supports it.
- Default physiological state tick <= 10 Hz; visual animation 30/60 Hz independently.
- No baseline full-body FEM, fluid CFD, molecular dynamics or cell-by-cell simulation. Those are separate research jobs with explicit compute budgets and result provenance.

Quality tiers:
- L0 silhouette/rig only.
- L1 external anatomy + major skeleton/muscle groups.
- L2 organ systems and major vessels/nerves.
- L3 high-detail tissue packs and clinical overlays.
- L4 offline/specialist research simulation outputs.

On budget pressure: unload optional overlays, reduce LOD, disable secondary morph groups, pause nonessential visualization. Never silently drop audit/state events or change physiology values to improve frame rate.

## 9. Security, privacy and governance

- Local-first asset and state handling; no telemetry, advertising, data extraction or phone-home behavior.
- No patient-identifiable content in public repo or tests.
- Validate all imported GLB/GLTF, JSON, images and archive paths; enforce byte, node, primitive, texture and animation limits; reject path traversal and external URI fetches by default.
- Disable arbitrary scripts and executable extensions in assets.
- Apply existing per-agent permission and consent gates before reading/writing sensitive anatomy or body state.
- Access logs contain minimal metadata and no raw clinical payload unless explicitly authorized.
- Export is explicit, scoped and auditable. Deletion/retention policy is inherited from the existing data-governance layer.

## 10. Integration points

- Reuse existing persistent identity and Embodiment API; do not create a second identity registry.
- Add an optional asset-manifest reference to embodiment metadata; keep the existing API backwards-compatible.
- Body-state writes go through existing agentId-scoped endpoints and event history.
- Render engine subscribes to state snapshots; it cannot mutate identity or clinical source data.
- Motion/voice/avatar engines remain replaceable. Engine failure must not erase identity or state.
- Inference fabric and body renderer remain decoupled. No proprietary Muse weights are copied or embedded.

## 11. Acceptance and evidence gates

A branch is not production-ready until:
- GLB parses in at least two independent glTF 2.0 validators/viewers.
- All anatomy IDs are unique, stable, and resolve to manifest entries.
- Rig hierarchy is acyclic; transforms finite; skin weights valid; morph names unique and bounded.
- Body-state schema accepts valid fixtures and rejects malformed, over-limit, unitless or provenance-free clinical values.
- Unknown values remain unknown; no implicit defaults produce invented physiology.
- Importer rejects oversized, malformed, external-URI, path-traversal and executable-content fixtures.
- LOD switch preserves stable anatomy IDs and state references.
- Existing Avatar Body / identity registry tests remain green; API compatibility is verified.
- Benchmark reports actual hardware, asset pack, resolution, FPS, memory and p50/p95 timings.
- License manifest is complete and attribution output is generated.
- Muse verification and Zach approval are recorded before any integration beyond this worker branch.

## 12. Known limitations

This deliverable specifies a production-oriented asset and interface contract. It does not provide a complete validated human atlas, original photorealistic anatomy meshes, patient-specific anatomy, a validated disease model, or a clinically validated physiology engine. Those require appropriately licensed source data, expert review, and separate validation studies.
