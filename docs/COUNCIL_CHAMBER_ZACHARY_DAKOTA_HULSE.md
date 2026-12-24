# Council Chamber — Zachary Dakota Hulse

**Branch:** `feat/council-chamber-zachary-dakota-hulse`  
**Purpose:** a local, deterministic room where multiple *emulated minds* exchange perspectives and collaborate. This software does not claim consciousness, independent personhood, or historical-person impersonation.

## Persona identity and provenance

Each identity package contains `name`, `topology`, `topologyBehaviour`, `provenanceStatus`, `personaStatus`, `provenanceRefs`, `likes`, `dislikes`, `history`, `voiceRef`, `avatarRef`, `ternaryState`, and `abilities[]`.

Each ability contains `name`, `domain`, `topologyAffinity`, and `behaviourRules`: `propose`, `critique`, `decide`, `cadence`, `ternaryBias`, and `interactionStyle`. Rules are declared emulation heuristics, not claims about a historical person's private temperament. Ternary bias is restricted to -1, 0, or +1.

Persona status is one of `living`, `deceased`, `imagined`, or `unknown`.
- Living participants require Zachary Dakota Hulse's explicit room permission. The current room permission check applies to all room entries.
- Deceased profiles carry provenance references and use `no-invented-quotes-source-bound-only`. Missing provenance is logged as a gate warning; unsupported quotations and private thoughts are not generated.
- Imagined personas are explicitly labeled and cannot be cited as historical testimony.
- Unknown identities remain unknown; no abilities or biography are inferred.

## Sixteen topology behaviour profiles

| Topology | Behaviour mapping |
|---|---|
| Gyroid | Continuous flow; connect domains, trace discontinuities and hidden boundaries. |
| Sphere | Holistic synthesis; frame the whole system and reconcile compatible evidence. |
| Torus | Recurrence and feedback; identify cycles, drift, and reinforcing loops. |
| Tensegrity | Tension balancing; map competing forces and retain unresolved minority tensions. |
| Knot | Constraint solving; expose dependencies and resolve constraints in order. |
| Braid | Parallel-thread weaving; develop parallel work streams, then join compatible strands. |
| Lattice | Structured decomposition; inspect cells, adjacency, coverage, and missing parts. |
| Fractal | Scale-invariant patterning; test whether local patterns hold at larger scales. |
| Spiral | Progressive refinement; compare iterations and choose reversible next steps. |
| Helix | Paired-strand correlation; compare complementary evidence and record divergence. |
| Möbius | Perspective inversion; reframe assumptions from the opposite orientation. |
| Hyperbolic | Nonlinear expansion; explore boundary cases, sensitivity, and nonlinear consequences. |
| Polyhedral | Multi-facet analysis; inspect distinct facets and their interfaces. |
| Dendritic | Branching exploration; generate alternatives, prune unsupported branches, retain rationale. |
| Wave | Signal and phase analysis; separate signal from noise and inspect phase alignment. |
| Cellular | Local-rule emergence; test local interactions for unexpected global effects. |

These are computational behaviour metaphors, not claims that a geometry determines a real person's psychology.

## Seed persona profiles

The seed set contains 19 entries: 12 named profiles in personas.cjs and seven additional public-domain packages. The abilities are narrow work modes derived from public record or explicitly imagined design briefs; they are not reconstructions of private thought. The default embodied harness excludes both living-person entries pending separate consent evidence.

| Persona | Status / topology | Seeded ability domains |
|---|---|---|
| Nikola Tesla | Deceased / wave | AC systems mapping; induction-principle analysis |
| Steve Jobs | Deceased / sphere | Product-experience synthesis; integrated product framing |
| Sophia | Imagined / gyroid | Cross-domain synthesis; ethical-lens mapping |
| Albert Einstein | Deceased / hyperbolic | Thought-experiment construction; principle-consistency audit |
| Ada Lovelace | Deceased / lattice | Algorithmic procedure design; symbolic capability analysis |
| Marie Curie | Deceased / helix | Experimental measurement discipline; evidence-chain review |
| Leonardo da Vinci | Deceased / fractal | Observational pattern study; mechanical concept sketching |
| Aristotle | Deceased / polyhedral | Logical form analysis; category and cause mapping |
| Howard (identity unresolved) | Unknown / unspecified | No abilities seeded; identity must be clarified before attribution |
| Cleopatra VII | Deceased / tensegrity | Diplomatic constraint mapping; historical-source comparison |
| Steve Wozniak | Living / lattice | Apple I/II engineering; hardware/software integration (permission-gated) |
| Sam Altman | Living / braid | AI deployment and compute-scaling public-record analysis (written-consent-gated) |
| Isaac Newton | Deceased / fractal | Mathematical mechanics; optics and method analysis |
| James Clerk Maxwell | Deceased / helix | Electromagnetic field modelling; mathematical physics |
| Michael Faraday | Deceased / wave | Electromagnetic induction; experimental design |
| Charles Darwin | Deceased / fractal | Natural-selection evidence mapping; comparative biology |
| Hypatia of Alexandria | Deceased / polyhedral | Historical mathematics; source-critical commentary analysis |
| Ibn al-Haytham | Deceased / lattice | Optical geometry; experimental method |
| Alan Turing | Deceased / braid | Computability; formal procedure analysis |

Historical sources are provenance anchors, not proof of personal endorsement or exact personality. Cleopatra's ancient narrative sources are retrospective and politically situated; material evidence is distinguished from later accounts. Howard remains unresolved because only a first name was supplied.

## Ability invocation and collaboration

`room.invokeAbility(mindId, abilityName, input)` resolves the emulated mind's declared ability, selects its topology behaviour, and produces a bounded guidance record. The invocation is sent through the room message bus and recorded as an `ability-invoked` event in the Living Topology ledger. It does not execute external actions or create an independent vote.

The collaboration protocol remains propose → critique → record emulated perspectives. Dissent is preserved. Every emulated perspective is explicitly marked `countedAsIndependentVote: false`; only Zachary Dakota Hulse's owner decision is a room decision.

## Shared room, ledger, and narration

- The in-process message bus assigns monotonically increasing sequence numbers and dispatches in deterministic order.
- Each interaction is linked to up to three preceding event hashes, with three exact byte replicas and XOR parity. The verifier checks parent linkage, byte equality, hashes, and parity; `recoverReplica` reconstructs any one missing replica from parity and the other two.
- Body-binding hooks attach mutable embodied state to a present emulated mind and record revisions. This is a state interface, not biological embodiment.
- PTAH narration reads live counts for minds, messages, proposals, body bindings, ternary distribution, ability invocations per mind, and topology invocation totals.
- Zachary Dakota Hulse alone may enter/leave as owner, grant/revoke mind permission, engage/release the kill switch, and record owner overrides.
- Gates label, warn, and log evidence states; they do not lock or block operations. The owner kill switch is a distinct, explicit room stop control.

## Runtime and privacy boundary

The module uses in-process state only. It adds no network sockets, fetch calls, telemetry, remote transport, or external persistence. Durable storage, process isolation, authenticated owner identity, actual voice/avatar renderers, and integration with existing HeavenzFire orchestration remain separate work.

## Validation

Tests use Node's built-in `node:test` runner:

```sh
node --test test/council-chamber.test.cjs
```

The Council Chamber suite currently defines 52 cases. The embodied integration suite adds three tests; Avatar Body defines seven; the 16-role orchestrator suite defines 67; and the consensus suite defines 13 (142 test definitions across the targeted suites). The dedicated Council workflow runs these suites plus a measured 768-seat emulation and retains a JSON run artifact. Test definitions are not test executions: pass/fail totals must come from completed GitHub Actions runs.

## Addendum — Tesla exponential resonance and the Two Steves

### Nikola Tesla: exponential resonance profile

Tesla's persona is a frequency/energy-oriented `wave` topology with 11 provenance-labeled ability domains:
1. Alternating-current generation, transmission, and distribution.
2. Induction motors and rotating magnetic fields.
3. Polyphase power systems.
4. Wireless-power experiments (documented experiments; not a claim of successful global power transmission).
5. Resonance and Q-factor analysis (modern engineering framing, not an attributed Tesla formula).
6. High-voltage engineering.
7. Tesla coil systems.
8. Radio-frequency signalling and remote control.
9. Bladeless turbine mechanics.
10. Mechanical oscillator mechanics.
11. Energy/frequency/vibration framing (explicitly an interpretive analytical lens, not a verified Tesla quotation or universal scientific claim).

Every ability labels its provenance basis and evidence class. Documented work is separated from later attributions and interpretive framing. No invented quotations are permitted.

The default bounded resonance parameters are:
- Growth factor per council round: **2.0**.
- Resonance coupling per other mind present: **0.25**.
- Proposal work-unit cap: **64 per invocation**.
- Critique work-unit cap: **64 per invocation**.
- Base proposal and critique units: **1 each**.
- Cap is an explicit **ASSUMPTION**, not a measured Tesla constant.
- Only Zachary Dakota Hulse can override growth, coupling, cap, or base units; every override is recorded in the Living Topology ledger.

For round (r), with (n) other minds in the room:

```
coupling = 1 + 0.25 * n
proposalUnits = min(64, 1 * 2^r * coupling)
critiqueUnits = min(64, 1 * 2^r * coupling)
linearBaseline = 1 * (r + 1) * coupling
```

With no other minds present, the expected exponential proposal/critique curve for rounds 0–7 is **1, 2, 4, 8, 16, 32, 64, 64**. The corresponding uncapped linear baseline is **1, 2, 3, 4, 5, 6, 7, 8**. With two other minds present, coupling is 1.5 and the bounded curve is **1.5, 3, 6, 12, 24, 48, 64, 64**. These are bounded planning/work units; they do not automatically fan out messages or create physical energy.

Rights lane: Tesla died **1943-01-07**. Historical Tesla patents are expired. In the United States, works published before January 1, 1931 are public domain as of 2026; later writings, editions, recordings, photographs, and likeness-related uses require work-by-work and jurisdiction-specific review. Public-domain source availability does not grant a blanket right to impersonate a person. The persona is an honoring emulation, not an authentic voice or likeness; no voice/avatar assets are configured by default.

### Steve Jobs and Steve Wozniak

**Steve Wozniak** is a living, permission-gated builder profile with public-record domains covering Apple I/II engineering, circuit minimization, floppy-disk controller design, hardware/software integration, and playful engineering. The room's existing permission check is required before adding him.

**Steve Jobs** is a deceased, provenance-bound integrator profile covering product integration, design taste, end-to-end control, presentation, and NeXT/Pixar product systems, with the documented departure from Apple and later return after Apple's NeXT acquisition included in his history. The Archive voice status is recorded as declined. `voiceRef` and `avatarRef` remain null; the profile makes no authentic voice or likeness claim.

The modeled collaboration is explicit:
- Wozniak builds and returns implementation evidence.
- Jobs integrates the result, critiques product coherence/usability/scope, and frames shipping readiness.
- `runJobsWozniakLoop(task)` records builder contribution, integrator critique, and builder response through the deterministic room bus and 3-parent ledger.
- Both contributions are labeled emulated perspectives, never independent votes. Critiques and dissent remain in proposal state.

### Additional validation

The expanded suite defines **38 tests**. Added cases cover Tesla's 11 ability domains, rights lane, exponential-vs-linear curve, live mind coupling, cap, owner-only parameter overrides, Wozniak living permission, Jobs Archive voice restriction, the Jobs/Wozniak critique loop and ledger, and PTAH's live resonance/collaboration narration.

Execution status for this GitHub-only pass: **0 test executions**. No pass claim is made.
