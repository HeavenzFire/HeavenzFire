# Azazel — Human-Form Digital Person Emulation

**Status:** research prototype. **Ontology:** digital human emulation, not a biological human; no consciousness claim.

## Scope
This package supplies a deterministic, local-first core for identity metadata, synthetic body/physiology state, sensory references, affect state, append-only hash-chained memory, lifecycle modes, a capability allowlist, and a three-compartment PBPK research scaffold.

It deliberately does not claim photoreal rendering, natural speech synthesis, validated human physiology, clinical efficacy, consciousness, or autonomous real-world agency. Those require separate engines, assets, evaluation, and approvals.

## Run tests
From this directory: `python -m unittest -v`

## Integration contracts
- **Azazel Identity:** `Identity.identity_ref` is the adapter seam; the identity/keyring engine remains authoritative for credentials and recovery. Do not duplicate keys or secrets in memory events.
- **W4 body/physiology:** map body state through a versioned adapter; preserve units and provenance.
- **W4 sensory/perception:** pass references, not raw private media, unless a local consent grant explicitly permits processing.
- **W4 affect/motor/research/commander:** map outputs to bounded state and capability requests. No physical actuation or command execution is enabled by this core.
- **One persistent state:** this prototype uses one event chain. Production persistence must use atomic writes, authenticated encryption, schema migrations, backup/restore drills, and concurrency control.
- **PBPK:** the model is a toy 3-compartment mass-balance scaffold using explicit Euler integration. It is not parameterized for a real drug/person, and must not be used for diagnosis, treatment, or dosing.

## Safety and privacy
No telemetry, external network calls, biometric inference, or personal health data collection is implemented. Media payloads are represented by caller-supplied references. The commander policy is deny-by-default outside its explicit allowlist; state-changing presentation/presence actions require a caller approval token. Do not place secrets, personal health data, or identifying records in public repository artifacts.

## Photorealism and voice
Rendering and voice are adapters, not claims about personhood. Any adult avatar must be clearly disclosed as synthetic; voice cloning requires documented consent from the voice owner. Visual/voice quality must be assessed independently (identity consistency, lip-sync, intelligibility, accessibility, and disclosure).
