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

The seed set contains ten named entries. The abilities are narrow work modes derived from public record or explicitly imagined design briefs; they are not reconstructions of private thought.

| Persona | Status / topology | Seeded ability domains |
|---|---|---|
| Nikola Tesla | Deceased / torus | AC systems mapping; induction-principle analysis |
| Steve Jobs | Deceased / sphere | Product-experience synthesis; integrated product framing |
| Sophia | Imagined / gyroid | Cross-domain synthesis; ethical-lens mapping |
| Albert Einstein | Deceased / hyperbolic | Thought-experiment construction; principle-consistency audit |
| Ada Lovelace | Deceased / lattice | Algorithmic procedure design; symbolic capability analysis |
| Marie Curie | Deceased / helix | Experimental measurement discipline; evidence-chain review |
| Leonardo da Vinci | Deceased / fractal | Observational pattern study; mechanical concept sketching |
| Aristotle | Deceased / polyhedral | Logical form analysis; category and cause mapping |
| Howard (identity unresolved) | Unknown / unspecified | No abilities seeded; identity must be clarified before attribution |
| Cleopatra VII | Deceased / tensegrity | Diplomatic constraint mapping; historical-source comparison |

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

The test suite defines 28 cases covering the original room contract, test import path, persona identity/provenance, all 16 topology mappings, ability invocation, ledger recording, kill-switch handling, and PTAH ability counts. Tests were not executed by this GitHub-only editing session; execution count is 0 and no pass claim is made.
