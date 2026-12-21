# HeavenzFire Independent Research Note 002

## Numerical audit of the December 2025 Grant alpha equation

**Prepared by:** Zachary Dakota Hulse, a.k.a. HeavenzFire  
**Repository:** HeavenzFire/HeavenzFire  
**Status:** Internal research artifact; not sent, submitted, tagged, or publicly announced  
**Primary source:** Robert Edward Grant, *The Grant α Theorem: A Closed-Form Geometric Derivation of the Fine-Structure Constant from Harmonic Collapse, Phi Emergence, and the Real-Valued Imaginary* (December 2025), official PDF: https://robertedwardgrant.com/wp-content/uploads/2026/01/REG-Deriving-Alpha-Longform.pdf  
**Experimental reference:** CODATA 2022, inverse fine-structure constant 137.035999177(21).

### Question

Does the equation printed in the paper, evaluated literally, produce the paper's claimed value 137.0359991789?

### Frozen transcription

The paper defines:

```text
T1 = 1 + exp(-pi / sqrt(10))
T2 = 1 / (42 * 360)
T3 = [1 + (((1 - 1/phi) / 10^2) * phi)] * 10^-7
alpha_inverse_geometric = T1 + T2 + T3
alpha_inverse_physical = 10^2 * alpha_inverse_geometric
```

This transcription follows the displayed equation in section 2 (PDF page 3). The paper separately prints a decimal evaluation for T3 in section 3.3 (PDF page 4); that decimal is tested as a separate claim rather than silently substituted for the equation.

### Independent numerical result

Using IEEE-754 double precision in the Node.js verifier, with independent high-precision cross-check:

| Quantity | Literal equation / independent result |
|---|---:|
| T1 | 1.3702936918017719... |
| T2 | 0.00006613756613756614... |
| T3 from displayed symbolic expression | 0.0000001006180339887499... |
| T1 + T2 + T3 | 1.3703599299859435... |
| 100 × (T1 + T2 + T3) | 137.03599299859435... |
| Paper's claimed geometric sum | 1.370359991789... |
| Paper's claimed physical value | 137.0359991789... |
| CODATA 2022 inverse alpha | 137.035999177(21) |

The literal equation therefore does **not** reproduce the paper's reported geometric sum or claimed physical value. Its projected result is about 6.1784 × 10^-6 below CODATA, approximately 294.2 times the quoted CODATA standard uncertainty.

### Internal arithmetic discrepancies

1. **T3 decimal evaluation:** the displayed symbolic expression evaluates to approximately 1.0061803398875 × 10^-7. The paper prints approximately 1.000006180339887 × 10^-7 in section 3.3. These are not equal.
2. **Geometric sum:** the literal T1 + T2 + T3 sum is approximately 1.3703599299859435, not the reported 1.370359991789. The reported total is about 6.1803 × 10^-8 higher—roughly 100 times the phi-dependent increment present in the displayed T3 expression.
3. **N=10 sweep versus final value:** the paper's N=10 table gives 137.03599299856011. Its claimed final value is 137.0359991789, a difference of approximately 6.18033989 × 10^-6.
4. **Phi residual exponent:** the paper identifies that residual as 1/phi × 10^-6. Numerically, 1/phi × 10^-6 is approximately 6.180339887 × 10^-7. The stated residual instead corresponds to approximately 1/phi × 10^-5, a factor-of-ten discrepancy.
5. **CODATA difference:** 137.0359991789 - 137.035999177 = 1.9 × 10^-9, not the paper's stated 1.9 × 10^-12. The claimed final value is nevertheless within the CODATA 2022 uncertainty interval; that agreement does not repair the derivation's arithmetic.

### Ternary disposition

- **-1 (scoped):** the printed three-term equation, as transcribed, does not produce the reported geometric sum or claimed physical value.
- **-1 (scoped):** the printed T3 decimal evaluation does not equal the displayed symbolic T3 expression.
- **-1 (scoped):** the paper's stated exponents for the phi residual and CODATA difference do not match direct arithmetic.
- **+1:** the claimed final number 137.0359991789 is numerically within the CODATA 2022 uncertainty interval.
- **0 UNKNOWN:** whether a corrected equation has a physically justified derivation of alpha. The paper's numerical constructions do not by themselves derive the electromagnetic coupling from a physical model or explain why the projection factor and geometric inputs are required.

These are audits of exact numerical claims, not a judgment on the author or a disproof of every possible corrected model. No post-hoc correction is accepted as a successful prediction unless it is specified independently and tested on new data.

### Reproduction

From the repository root:

```sh
node --test Research/GrantEnigmas/alpha-theorem-audit.test.mjs
```

The audit uses Node.js built-ins only. The tests are deliberately scoped to the paper's displayed equation, printed decimal, reported sum, sweep value, residual, and CODATA comparison.


### Physical-structure checks (separate from arithmetic)

- The symbol `phi` appears explicitly in the displayed T3 formula and is held fixed in the N-sweep (PDF page 9). The sweep therefore does not independently discover phi; phi is already an input to the expression being swept.
- The proposed `i_harm = -1/sqrt(10)` is real and squares to 1/10, not -1. It is not the imaginary unit of ordinary complex arithmetic. It can be introduced as a new real parameter, but replacing `i` in complex-exponential identities requires a separately defined algebra and a physical derivation; the paper does not establish that replacement merely by naming it an imaginary unit.
- The factor `(sqrt(10))^4 = 100` is an arithmetic identity. The further claim that this is the physical projection from a harmonic domain into electromagnetic coupling requires an independently derived physical mapping. The numerical identity alone does not supply one.
- The formula is parameter-free only in the narrow sense of having no continuously fitted coefficient. The physical necessity of choosing 10, 42, 360, phi, and the factor 100 is not derived from an electromagnetic field model in the equations audited here.
- The electromagnetic coupling is scale-dependent in QED; a complete physical account must specify the scale and recover the known running of alpha. The NIST CODATA comparison here is specifically to the low-energy recommended inverse alpha.

These observations keep the physical-origin question at **0 UNKNOWN**. They do not establish that no future model could justify the construction.
