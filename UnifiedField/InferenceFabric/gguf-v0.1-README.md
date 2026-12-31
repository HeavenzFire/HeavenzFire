# GGUF v0.1 structural validator

This is a conservative **header and offset validator**, not a GGUF loader or numerical decoder.

## Checks performed

- Requires the four-byte `GGUF` magic and version 3.
- Reads the little-endian v3 header, metadata entries, and tensor descriptors with bounds checks.
- Uses `general.alignment` when present; otherwise defaults to 32 bytes.
- Requires alignment to be a positive multiple of eight.
- Treats each tensor offset as relative to the start of the tensor-data section.
- Requires tensor offsets to be alignment multiples, strictly increasing, unique by tensor name, and within the file.
- Accepts only the explicit tensor-type ID allowlist copied from the upstream `ggml.h` enum snapshot; removed/unknown IDs fail closed.

## Deliberate limits

- Tensor payload byte lengths are not calculated, and payloads are not decoded.
- This version assumes little-endian GGUF v3.
- It does not prove model architecture compatibility or that llama.cpp can load the file.
- The upstream enum can evolve. Before adding a new type ID, cross-check its name and block layout against the current upstream `ggml.h`; do not infer from a quantization label.
- No actual inference v0.1 ZIP was present in the repository or Library during this pass, so no archive hash or embedded manifest was verified.
- No llama.cpp binary or golden GGUF fixture was available. The current tests use synthetic structural fixtures only.

## Test

```sh
node --test UnifiedField/InferenceFabric/gguf-v0.1-validator.test.cjs
```

Upstream format references: [gguf.h](https://github.com/ggml-org/ggml/blob/master/include/gguf.h) and [ggml.h](https://github.com/ggml-org/ggml/blob/master/include/ggml.h).
