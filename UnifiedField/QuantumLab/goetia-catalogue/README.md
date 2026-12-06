# HeavenzFire Goetia Literary Catalogue

Version 0.1.0 — source-grounded reference dataset.

## Purpose

This module indexes the 72 numbered names in the **Ars Goetia**, the first book of the *Lemegeton* / *Lesser Key of Solomon*. It records the numbered sequence and the rank labels attributed in one named historical edition. It is a literature and manuscript-history resource, not an operational system.

## Tradition boundaries

- **Ars Goetia:** this catalogue contains the 72 numbered entries.
- **Shem HaMephorash:** a distinct 72-name tradition; it is not merged with the Goetia list.
- **Enochic Watchers:** the separate AZRAEL research emulator remains separate.
- The seven Goetic figures previously selected for HeavenzFire artwork (Bael, Paimon, Beleth, Purson, Asmoday, Vine, Balam) are a project-specific subset, not the complete set of Kings in this edition. The edition's classified list also places Zagan and Belial among the Kings.

## Provenance

Primary dataset basis:

- L. W. de Laurence (ed.), *The Lesser Key of Solomon, Goetia, the Book of Evil Spirits* (1916 edition).
- Project Gutenberg eBook 72679: <https://www.gutenberg.org/cache/epub/72679/pg72679-images.html>
- The numbered entries begin in the section headed “SHEMHAMPHORASH”; the classified list groups the 72 names by rank.

This is a transcription of names, order, and rank labels only. Spellings and classifications vary across manuscripts and editions. This catalogue does not claim that the text's legendary narrative is historical fact. It does not reproduce seals or operational ritual instructions.

## Data contract

Each record contains:
- `number`: source sequence number (1–72)
- `id`: stable lowercase identifier
- `name`: displayed source spelling
- `ranks`: one or more rank labels; multiple titles are retained where the edition assigns them
- `tradition`, `sourceEdition`, `sourceUrl`, `evidenceStatus`, `notes`

## Validation

Run with Node.js 20+:

```powershell
node --test UnifiedField/QuantumLab/goetia-catalogue/catalogue.test.cjs
```

The test suite checks exactly 72 records, sequence continuity, unique IDs/numbers, required provenance, permitted rank labels, and separation from the Shem HaMephorash and Enochic Watcher datasets.

## Safety and interpretation

Names, ranks, seals, and offices are documented as claims within historical texts and later editions. They are not evidence of autonomous entities, capabilities, or command channels. This repository module does not summon, contact, command, bind, or dispatch beings. It contains no ritual procedure, coercive instruction, harmful operational content, or autonomous agent integration.

The catalogue is a starting point for scholarly comparison. Before adding detailed descriptions or images, record the exact manuscript/edition, folio or page, variant readings, rights status, and editorial interpretation.


## Literary profile atlas

`profiles.json` adds one concise, source-indexed literary profile for each of the 72 numbered entries. Each profile records the displayed name, rank labels, the relevant line range in the cited Project Gutenberg transcription, a paraphrased description of appearance and textual role, and broad literary motifs. The profiles deliberately omit invocation, binding, dispatch, ritual, sigil, and harmful operational instructions. They summarize what this edition says; they do not assert that the described beings or powers exist.

The 1916 edition itself notes that its introductory description was collated from several manuscript codices and that variations exist. The profile atlas therefore identifies one edition rather than claiming a universal or manuscript-invariant canon. Compare source lines 327–328 and the 72 numbered entries at lines 393–505: <https://www.gutenberg.org/cache/epub/72679/pg72679-images.html>.


## Symbolism and provenance index

`symbolism-provenance.json` adds a one-to-one evidence ledger for all 72 catalogue entries. It reuses only the profile atlas's edition-specific literary motifs and source line ranges. It does **not** invent manuscript spellings or reproduce seal artwork.

For each entry:
- `nameVariants.status: not-yet-collated` and an empty `readings` array mean that no cross-manuscript witness has yet been verified. They do not imply that variants do not exist.
- `emblem.status: not-reproduced` records the absence of an included seal image. A future image requires a named manuscript/edition witness, folio or page, image provenance, and rights assessment.
- Literary motifs are interpretive labels for the cited edition, not evidence of supernatural properties or capabilities.

Run the complete Goetia catalogue checks with:

```powershell
node --test UnifiedField/QuantumLab/goetia-catalogue/catalogue.test.cjs UnifiedField/QuantumLab/goetia-catalogue/symbolism-provenance.test.cjs
```

The index preserves the separation between Ars Goetia, Shem HaMephorash, and the Enochic Watcher research corpus.
