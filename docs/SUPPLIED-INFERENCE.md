# Supplied-result inference accounting

This path ingests two already-produced model-turn outputs; it does not invoke Gemini,
GPT, Ollama, or another inference endpoint.

## Acceptance

- Exactly one `gemini` supplied model-turn output and one `gpt` supplied model-turn output.
- Each output carries its model label, source turn reference, exact UTF-8 SHA-256
  output hash, and `sourceType: supplied-model-turn`.
- The manifest is Ed25519-signed. This proves integrity after ingestion; the
  signature and output hash do not independently authenticate the provider.
- Both outputs are assigned to the same 100 unique sampled Dot IDs.
- Accounting is exactly two model inferences, two inference events, and 200
  Dot assignments. There is one event per supplied model result, not one event
  per Dot.
- No live inference, model pull, external network call, or spend is permitted
  in this hosted proof workflow.

## Fail-closed source handling

The committed `artifacts/supplied-inference/supplied-results.json` is deliberately
`HOLD` until the actual Gemini and GPT output text is supplied. The Gemini
blueprint reference currently has no preserved Gemini-generated output. The
manifest records hashes of the source-reference descriptors separately from
output hashes; missing output hashes remain null. Synthetic test fixtures are
only used by tests and are never committed as production inference.

The hosted consumer emits a signed `InferenceReceipt` with HOLD, zero events,
and zero assignments when either source is missing or invalid. PASS requires
both genuine supplied outputs, valid output hashes and manifest signature,
exactly 100 unique sampled Dots, 2 events, 200 assignments, and zero model
pulls/network/spend.
