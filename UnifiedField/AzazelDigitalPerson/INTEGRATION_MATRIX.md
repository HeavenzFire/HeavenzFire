# Azazel integration matrix

| Engine | Contract | Required acceptance evidence |
|---|---|---|
| Azazel Identity / W6-10 | Identity reference + keyring/recovery adapter; identity service owns keys | signature verification, recovery drill, no key duplication |
| W4-2 body | versioned BodyState adapter with units | joint bounds, posture transitions, schema compatibility |
| W4-3 physiology | synthetic state adapter | dimensional checks, range checks, calibration provenance |
| W4-4 sensory | SensoryFrame references + consent scope | modality validation, consent denial tests, private-media non-retention |
| W4-5 perception | normalized observations with confidence/provenance | adversarial input and uncertainty tests |
| W4-6 affect | bounded valence/arousal/dominance | bounds, stability, non-diagnostic labeling |
| W4-7 motor | animation intent only | no hardware actuator route; bounds and user approval |
| W4-8 research | versioned research result + citations | reproducibility, provenance, uncertainty |
| W4-9 commander | capability request through policy | deny-by-default, approval audit, no shell/clinical action |
| W4 PBPK | research-only model adapter | mass balance, convergence, parameter provenance, independent validation |

The listed W4 branches were discovered in the repository, but this worker branch does not merge or claim their implementation. Each adapter remains pending until its source branch and tests are inspected and a reviewed integration commit is made.
