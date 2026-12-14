# Translation evaluation protocol

Use frozen, human-reviewed parallel corpora per language pair. Record source, reference, domain, reviewer provenance, and corpus version. Exclude personal data.

Measure corpus-level chrF++ or COMET when installed locally, plus human adequacy/fluency, critical-error categories, glossary compliance, named-entity/number/date preservation, latency, peak RAM/VRAM, model size, and cold-start time. Do not compare scores across different corpora as equivalent.

No translation-quality benchmark or model accuracy is claimed in this initial slice. Unit tests use a fake backend and do not measure translation quality.
