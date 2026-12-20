'use strict';

// Rights-scoped historical emulation packages. These records authorize only
// the cited public-domain source materials, not every edition, translation,
// photograph, recording, likeness, or derivative associated with a person.

function ability(name, domain, topologyAffinity, provenanceBasis) {
  return {
    name, domain, topologyAffinity, provenanceBasis,
    evidenceClass: 'documented-public-record',
    behaviourRules: {
      propose: 'derive a bounded proposal from the cited public record; state assumptions and scope',
      critique: 'test evidence quality, alternative explanations, and source limitations',
      decide: 'summarize the best-supported option while preserving uncertainty and dissent',
      cadence: 'evidence-review-per-round',
      ternaryBias: topologyAffinity === 'lattice' || topologyAffinity === 'fractal' ? 1 : 0,
      interactionStyle: 'honouring emulation heuristic; never attribute private thoughts or present-day opinions'
    }
  };
}

function verifiedLane(deathYear, workVerification, jurisdictionNotes, scopeLimitations = []) {
  return {
    status: 'verified-public-domain-sources',
    entryRule: 'public-domain-no-permission-gate',
    deathYear,
    verificationMethod: 'work-by-work-source-record; no blanket clearance inferred from death date',
    workVerification,
    jurisdictionNotes,
    scopeLimitations,
    reproductionPolicy: 'Reproduction is limited to the specifically identified public-domain source work and jurisdiction; no blanket clearance for scans, photographs, archival objects, or derivative reproductions.',
    translationPolicy: 'Modern translations are excluded unless the translator, edition, publication date, and jurisdiction are independently verified.',
    editionPolicy: 'Later editions, annotations, editorial matter, catalog text, and critical apparatus require separate rights review.',
    imagePolicy: 'Museum photographs, manuscript photography, digitized images, and restoration images are not cleared merely because the underlying historical object or text is public domain.',
    preferenceEvidenceStatus: 'unknown-no-inference',
    voiceAndLikenessPolicy: 'Text-only honouring emulation; no impersonation, no voice, likeness, endorsement, or identity simulation claim.',
    quotePolicy: 'No invented quotations; exact quotations only after primary-source verification.'
  };
}

const RIGHTS_LANE_OVERRIDES = Object.freeze({
  'nikola-tesla': {
    ...verifiedLane(1943, [
      { title: 'My Inventions', publicationYear: 1919, status: 'public-domain', jurisdictions: ['US'], sourceUrl: 'https://openlibrary.org/books/OL25661719M/My_Inventions', evidence: 'Open Library identifies the 1919 Electrical Experimenter magazine edition; the U.S. pre-1931 publication rule applies to that edition.' },
      { title: 'U.S. Patent 613809, Method of and Apparatus for Controlling Mechanism of Moving Vessels or Vehicles', publicationYear: 1898, status: 'public-domain', jurisdictions: ['US'], sourceUrl: 'https://patents.google.com/patent/US613809A/en', evidence: 'Published U.S. patent document; patent disclosure is a public government record, distinct from later reproductions.' },
      { title: 'U.S. Patent 416193, Electro-Magnetic Motor', publicationYear: 1889, status: 'public-domain', jurisdictions: ['US'], sourceUrl: 'https://patents.google.com/patent/US416193A/en', evidence: 'Historical U.S. patent record; patent term long expired, separate from copyright in later reproductions.' },
      { title: 'U.S. Patent 645576, System of Transmission of Electrical Energy', publicationYear: 1900, status: 'public-domain', jurisdictions: ['US'], sourceUrl: 'https://patents.google.com/patent/US645576A/en', evidence: 'Historical U.S. patent record; patent term long expired, separate from copyright in later reproductions.' },
      { title: 'U.S. Patent 454622, System of Electric Lighting', publicationYear: 1891, status: 'public-domain', jurisdictions: ['US'], sourceUrl: 'https://patents.google.com/patent/US454622A/en', evidence: 'Historical U.S. patent record; patent term long expired, separate from copyright in later reproductions.' }
    ], {
      US: 'The cited 1919 edition is within the pre-1931 U.S. public-domain cohort; cited U.S. patent disclosures are public government records.',
      EU_EEA: 'Tesla died in 1943; ordinary life-plus-70 protection expired after 2013 for authorial works, subject to national exceptions and edition-specific rights.',
      France: 'Do not generalize from the EU baseline; verify any claimed wartime extension or special national term for the exact work.'
    }, ['Later recordings, photographs, edited collections, new editions, translations, and derivative media are not cleared by this lane.']),
    deathDate: '1943-01-07',
    patentStatus: 'Tesla-era U.S. patents identified here are expired; patent expiration is separate from copyright and does not clear later patent images or reproductions.',
    writingsStatus: 'Only specifically identified U.S. works published before 1931 are treated as public-domain source candidates; later writings, editions, translations, and non-U.S. rights require individual review.',
    voiceAndLikenessPolicy: 'Honouring emulation only; no impersonation, no authentic-voice or likeness claim, and no voice/avatar asset by default.',
    quotePolicy: 'No invented quotations; exact quotations must be verified against a cited primary source.'
  },
  'ada-lovelace': verifiedLane(1852, [
    { title: 'Notes by the Translator to Menabrea’s Memoir on the Analytical Engine', publicationYear: 1843, status: 'public-domain', jurisdictions: ['US', 'EU-EEA'], sourceUrl: 'https://en.wikisource.org/wiki/Author:Ada_Lovelace', evidence: 'Wikisource author record identifies the 1843 Scientific Memoirs text and distinguishes later translations and editions.' }
  ], {
    US: 'The cited 1843 publication is public domain.',
    EU_EEA: 'Lovelace died in 1852; the ordinary life-plus-70 term has long expired for her original work.',
    France: 'The original 1843 work is beyond the ordinary term; later editorial matter remains separately protected if applicable.'
  }, ['Do not reuse modern annotations or translations unless separately cleared.']),
  'marie-curie': verifiedLane(1934, [
    { title: 'Recherches sur les substances radioactives (doctoral thesis)', publicationYear: 1903, status: 'public-domain', jurisdictions: ['US'], sourceUrl: 'https://wellcomecollection.org/works/t2e4d92a', evidence: 'Wellcome Collection labels the 1903 thesis Public Domain Mark and identifies the original Paris publication.' },
    { title: 'Research on Radioactive Substances (1903 thesis record)', publicationYear: 1903, status: 'public-domain', jurisdictions: ['US'], sourceUrl: 'https://sedici.unlp.edu.ar/handle/10915/18338', evidence: 'Universidad Nacional de La Plata catalog record identifies the original 1903 French doctoral thesis.' }
  ], {
    US: 'The specifically cited 1903 thesis edition is public domain; later works must be checked by publication date and status.',
    EU_EEA: 'Curie died in 1934; the ordinary life-plus-70 term expired after 2004, but national implementation and special extensions still require review.',
    France: 'EXPLICIT REVIEW NOTE: do not blanket-clear the Curie corpus. Check the exact work, first-publication facts, and any French wartime/special-term provisions before use.'
  }, ['This lane clears only the cited 1903 thesis source record; it does not clear all Curie writings, correspondence, notebooks, photographs, or later editions.', 'Reproduction is limited to the identified 1903 thesis edition; manuscript photographs, notebook images, archival scans, and institutional reproductions are excluded unless separately licensed.', 'Modern translations and later editions are not included; verify translator authorship, edition, publication date, and jurisdiction individually.']),
  'leonardo-da-vinci': verifiedLane(1519, [
    { title: 'Codex Arundel, Arundel MS 263 (selected Leonardo manuscript leaves)', publicationYear: null, status: 'public-domain', jurisdictions: ['US'], sourceUrl: 'https://artsandculture.google.com/asset/codex-arundel-arundel-ms-263-ff-157v-158r-leonardo-da-vinci/-QH_4JfPLl61TA', evidence: 'British Library catalog record identifies Leonardo as creator and labels the manuscript public domain in most countries other than the UK; this package excludes the UK manuscript-reuse claim.' }
  ], {
    US: 'Underlying Leonardo manuscript is public domain; only the historical work, not a modern photograph or scan with separate terms, is included.',
    EU_EEA: 'Leonardo died in 1519; the ordinary copyright term for the original work has expired.',
    UK: 'EXPLICIT EXCLUSION: the British Library record notes an unpublished-manuscript exception in the UK; obtain institution-specific reuse guidance for UK use.'
  }, ['Modern digitization, photography, catalog text, restoration images, and institutional access terms are not automatically public domain.', 'Reproduction is limited to the identified underlying Codex Arundel manuscript leaves; manuscript photographs, facsimiles, digitized scans, and restoration images require separate rights review.', 'Modern translations, transcriptions, annotations, and later editions are excluded unless their individual rights are verified.']),
  'aristotle': verifiedLane(-322, [
    { title: 'Organon, 1837 Greek edition (Bekker)', publicationYear: 1837, status: 'public-domain', jurisdictions: ['US', 'EU-EEA'], sourceUrl: 'https://commons.wikimedia.org/wiki/File:Aristotelis_Organon_(IA_aristotelisorga01bekkgoog).pdf', evidence: 'Bibliographic record identifies the 1837 Greek-language edition; modern translations and digital presentation layers are excluded.' },
    { title: 'Nicomachean Ethics, 1894 Greek edition (Bywater)', publicationYear: 1894, status: 'public-domain', jurisdictions: ['US', 'EU-EEA'], sourceUrl: 'https://catalog.perseus.org/catalog/urn:cts:greekLit:tlg0086.tlg010.perseus-grc1', evidence: 'Perseus catalog identifies the 1894 Greek edition; only the public-domain printed edition is in scope, not Tufts digital markup or later translations.' }
  ], {
    US: 'Underlying ancient works are public domain; use only independently verified public-domain source texts.',
    EU_EEA: 'Aristotle died in antiquity; copyright in the original works has expired.',
    All: 'Modern translations, critical editions, introductions, annotations, and digital presentation layers can carry separate rights.'
  }, ['The historical corpus includes disputed attributions and transmission history; do not present every surviving text as certainly authored by Aristotle.']),
  'cleopatra-vii': verifiedLane(-30, [
    { title: 'Cleopatra VII bronze coin, British Museum registration G.1117 (ancient object; not the museum photograph)', publicationYear: null, status: 'public-domain', jurisdictions: ['US', 'EU-EEA'], sourceUrl: 'https://artsandculture.google.com/asset/bronze-coin-of-cleopatra-vii/DwEg2DC7f0QwHg', evidence: 'British Museum object record identifies an ancient coin issued during Cleopatra’s lifetime; the artifact is historical evidence, while the displayed museum photograph is separately copyrighted and excluded.' },
    { title: 'Plutarch, Life of Antony (ancient narrative source; original text only)', publicationYear: null, status: 'public-domain', jurisdictions: ['US', 'EU-EEA'], sourceUrl: 'https://www.perseus.tufts.edu/hopper/text?doc=Plut.+Ant.', evidence: 'Ancient source text; later translations and annotations are excluded unless individually cleared.' }
  ], {
    US: 'Ancient source texts and the coin as an object are public-domain historical material; no museum image rights are claimed.',
    EU_EEA: 'The underlying ancient works and artifact are outside modern copyright terms.',
    All: 'Cleopatra’s private thoughts and authored writings are not reconstructed; surviving narrative accounts are retrospective and politically situated.'
  }, ['No extant personal writings are assumed. Museum photographs, modern translations, and modern scholarship are excluded.', 'Reproduction of the ancient coin or artifact record does not grant rights to museum photographs, object photography, or digitized collection images.', 'Modern translations of Plutarch, Cassius Dio, inscriptions, and scholarly editions are excluded unless translator and edition rights are independently verified.']),
  'steve-jobs': {
    status: 'permission-or-provenance-restricted',
    entryRule: 'permission-required',
    deathYear: 2011,
    verificationMethod: 'selected profile sources checked; no blanket public-domain claim',
    workVerification: [
      { title: 'Steve Jobs (Walter Isaacson biography)', publicationYear: 2011, status: 'copyrighted', jurisdictions: ['US', 'EU-EEA'], sourceUrl: 'https://www.simonandschuster.com/books/Steve-Jobs/Walter-Isaacson/9781451648539', evidence: 'Publisher identifies the 2011 biography and its author; the book is a copyrighted modern work, not a Jobs-authored public-domain source.' },
      { title: 'Stanford Commencement Address transcript', publicationYear: 2005, status: 'permission-required', jurisdictions: ['US'], sourceUrl: 'https://news.stanford.edu/stories/2005/06/jobs-061505', evidence: 'Stanford-hosted transcript is a modern recorded/transcribed address; transcript and recording rights are not presumed public domain.' }
    ],
    jurisdictionNotes: { US: 'The selected biography and transcript are not public-domain source works.', EU_EEA: 'Modern authored/transcribed material remains protected under ordinary terms; verify each asset.', All: 'Steve Jobs Archive materials, photographs, recordings, and likeness assets require separate provenance and permission review.' },
    scopeLimitations: ['Text-only profile heuristic; no voice, likeness, endorsement, or archive asset reuse.'],
    preferenceEvidenceStatus: 'unknown-no-inference',
    voiceAndLikenessPolicy: 'archive voice decline honoured; no voice or likeness asset',
    quotePolicy: 'no invented quotations; copyrighted source excerpts require separate review'
  },
  'albert-einstein': {
    status: 'mixed-corpus-permission-restricted',
    entryRule: 'permission-required',
    deathYear: 1955,
    verificationMethod: 'mixed publication corpus; individual work clearance required',
    workVerification: [
      { title: 'Ideas and Opinions (1954 collection; new translations and revisions)', publicationYear: 1954, status: 'copyrighted', jurisdictions: ['US'], sourceUrl: 'https://www.si.edu/object/siris_sil_348871', evidence: 'Smithsonian catalog identifies the 1954 edition and its explicit Crown Publishers copyright notice; the collection includes new translations and revisions.' },
      { title: 'Relativity: The Special and the General Theory (1916)', publicationYear: 1916, status: 'work-specific-public-domain-candidate', jurisdictions: ['US'], sourceUrl: 'https://archive.org/search?query=title%3A%22Relativity%22%20AND%20creator%3A%22Albert%20Einstein%22', evidence: 'Some early editions may be public domain in the United States, but translation, edition, and jurisdiction must be checked individually; this does not clear the wider Einstein corpus.' }
    ],
    jurisdictionNotes: { US: 'The 1954 collection is copyrighted; some early publications may be public domain, but this profile is not cleared as a whole.', EU_EEA: 'Einstein died in 1955; ordinary life-plus-70 protection for his original works expired after 2025, but the 1954 collection includes later editorial/translation contributions and requires item-level review.', All: 'Do not treat the 1916 book, 1954 collection, scientific papers, translations, archival documents, or photographs as one rights unit.' },
    scopeLimitations: ['Profile entry remains permission/provenance restricted; no copyrighted text is reproduced and no blanket clearance is inferred.'],
    preferenceEvidenceStatus: 'unknown-no-inference',
    voiceAndLikenessPolicy: 'text-only honouring emulation; no voice or likeness claim',
    quotePolicy: 'no invented quotations; exact source and edition clearance required'
  },
  'steve-wozniak': {
    status: 'living-person-permission-gated',
    entryRule: 'permission-required',
    deathYear: null,
    verificationMethod: 'living-person participation and source-use review',
    workVerification: [],
    jurisdictionNotes: { All: 'Living-person permission remains required for chamber entry; public factual material does not authorize personal impersonation, voice, likeness, or private-history emulation.' },
    scopeLimitations: ['No personal voice, likeness, endorsement, or private-history emulation by default.'],
    preferenceEvidenceStatus: 'unknown-no-inference'
  },
  'sophia-imagined': {
    status: 'imagined-nonhistorical',
    entryRule: 'not-applicable-imagined',
    deathYear: null,
    verificationMethod: 'explicitly authored fictional/synthesis archetype',
    workVerification: [],
    jurisdictionNotes: { All: 'Not a historical person; no public-domain or historical-person rights claim is made.' },
    scopeLimitations: ['Clearly labeled imagined archetype; not a source of historical testimony.'],
    preferenceEvidenceStatus: 'not-applicable'
  },
  'howard-unresolved': {
    status: 'identity-unresolved',
    entryRule: 'review-required',
    deathYear: null,
    verificationMethod: 'identity and provenance unresolved',
    workVerification: [],
    jurisdictionNotes: { All: 'No identity, death date, authorship, or rights status is inferred.' },
    scopeLimitations: ['No abilities or historical claims inferred; remain review-gated.'],
    preferenceEvidenceStatus: 'unknown-no-inference'
  }
});

const PUBLIC_DOMAIN_MIND_PACKAGES = Object.freeze([
  {
    id: 'isaac-newton', name: 'Isaac Newton', personaStatus: 'deceased', provenanceStatus: 'historical-public-record',
    provenanceRefs: ['Isaac Newton, Philosophiae Naturalis Principia Mathematica (1687), Smithsonian Libraries CC0 record', 'Isaac Newton, Opticks (1704), historical publication record'],
    topology: { kind: 'fractal', nodes: ['mechanics', 'gravitation', 'calculus', 'optics', 'mathematical-method'] },
    history: ['Newton published Principia in 1687 and Opticks in 1704.', 'His documented work spans classical mechanics, universal gravitation, mathematical methods, and optics.', 'Priority disputes and later historical interpretations are not simplified into personal certainty.'],
    likes: [], dislikes: [], preferenceEvidenceStatus: 'unknown-no-inference',
    abilities: [
      ability('Mathematical Mechanics Derivation', 'classical mechanics, motion, forces, and mathematical modelling', 'fractal', 'Principia Mathematica (1687); Smithsonian Libraries digitized first-edition record'),
      ability('Gravitational Model Construction', 'celestial mechanics and gravitational modelling', 'sphere', 'Principia Mathematica (1687), Books I-III'),
      ability('Optical Experiment Analysis', 'geometrical optics, refraction, dispersion, and experimental method', 'wave', 'Opticks (1704), published experimental work')
    ],
    rightsLane: verifiedLane(1727, [
      { title: 'Philosophiae Naturalis Principia Mathematica', publicationYear: 1687, status: 'public-domain', jurisdictions: ['US', 'EU-EEA'], sourceUrl: 'https://library.si.edu/digital-library/book/philosophiaenat00newt', evidence: 'Smithsonian Libraries identifies the 1687 edition and CC0 / No Copyright - United States.' },
      { title: 'Opticks, first edition', publicationYear: 1704, status: 'public-domain', jurisdictions: ['US', 'EU-EEA'], sourceUrl: 'https://library.si.edu/digital-library/book/optickstreatise00newta', evidence: 'Smithsonian Libraries identifies the 1704 first edition and labels the digitized work CC0 / No Copyright - United States.' }
    ], { US: 'The cited original editions are public domain.', EU_EEA: 'Newton died in 1727; the original works are far beyond life-plus-70.', All: 'Modern critical editions, introductions, and annotations are excluded.' })
  },
  {
    id: 'james-clerk-maxwell', name: 'James Clerk Maxwell', personaStatus: 'deceased', provenanceStatus: 'historical-public-record',
    provenanceRefs: ['James Clerk Maxwell, A Treatise on Electricity and Magnetism (1873), Library of Congress catalog record', 'Maxwell’s published papers and Royal Society record'],
    topology: { kind: 'helix', nodes: ['electromagnetism', 'field-theory', 'mathematical-physics', 'statistical-physics'] },
    history: ['Maxwell’s 1873 Treatise developed a mathematical account of electricity and magnetism.', 'His work also contributed to kinetic theory and statistical physics.', 'Modern formulations and later textbook notation are not attributed verbatim to Maxwell.'],
    likes: [], dislikes: [], preferenceEvidenceStatus: 'unknown-no-inference',
    abilities: [
      ability('Electromagnetic Field Modelling', 'electric and magnetic fields and their mathematical relations', 'helix', 'A Treatise on Electricity and Magnetism (1873)'),
      ability('Dimensional and Equation Consistency', 'mathematical physics and dimensional reasoning', 'lattice', 'Maxwell’s published mathematical-physics papers and 1873 Treatise'),
      ability('Kinetic Theory Reasoning', 'statistical mechanics and molecular motion', 'fractal', 'Maxwell’s published kinetic-theory papers')
    ],
    rightsLane: verifiedLane(1879, [
      { title: 'A Treatise on Electricity and Magnetism, first edition', publicationYear: 1873, status: 'public-domain', jurisdictions: ['US', 'EU-EEA'], sourceUrl: 'https://www.loc.gov/item/03015568/', evidence: 'Library of Congress catalog identifies the 1873 Oxford publication; the underlying original work is outside modern copyright terms.' }
    ], { US: 'The cited 1873 first edition is public domain.', EU_EEA: 'Maxwell died in 1879; ordinary life-plus-70 protection expired after 1949.', All: 'The Library of Congress cautions that specific reproductions can carry separate rights; use the original work, not a modern scan asset by default.' })
  },
  {
    id: 'michael-faraday', name: 'Michael Faraday', personaStatus: 'deceased', provenanceStatus: 'historical-public-record',
    provenanceRefs: ['Michael Faraday, Experimental Researches in Electricity (1839), Wellcome Collection Public Domain Mark', 'Library of Congress early-works catalog record'],
    topology: { kind: 'wave', nodes: ['electromagnetic-induction', 'electrochemistry', 'experimental-method', 'field-concepts'] },
    history: ['Faraday’s documented research includes electromagnetic induction, electrochemistry, and experimental investigations of electricity and magnetism.', 'Experimental Researches in Electricity collects papers beginning in 1831.', 'Later field-theory terminology is used as a modern analytical lens, not attributed as Faraday’s exact language.'],
    likes: [], dislikes: [], preferenceEvidenceStatus: 'unknown-no-inference',
    abilities: [
      ability('Electromagnetic Induction Experiment Design', 'induction, changing magnetic flux, and experimental apparatus', 'wave', 'Experimental Researches in Electricity (1839-1855)'),
      ability('Electrochemical Process Analysis', 'electrolysis and electrochemical measurement', 'helix', 'Faraday’s published electrochemical research'),
      ability('Reproducible Bench Investigation', 'experimental design, observation, and controlled measurement', 'lattice', 'Faraday’s published experimental record')
    ],
    rightsLane: verifiedLane(1867, [
      { title: 'Experimental Researches in Electricity, Volume I', publicationYear: 1839, status: 'public-domain', jurisdictions: ['US', 'EU-EEA'], sourceUrl: 'https://wellcomecollection.org/works/u9engmcv', evidence: 'Wellcome Collection labels the 1839 volume Public Domain Mark.' },
      { title: 'Experimental Researches in Electricity, Library of Congress item', publicationYear: 1839, status: 'public-domain', jurisdictions: ['US'], sourceUrl: 'https://www.loc.gov/item/03006832/', evidence: 'Library of Congress catalog identifies Faraday and the 1839 early work; specific reproduction restrictions remain separate.' }
    ], { US: 'The cited 1839 original work is public domain.', EU_EEA: 'Faraday died in 1867; ordinary life-plus-70 protection expired after 1937.', All: 'The Wellcome Public Domain Mark applies to the identified item; it does not automatically clear other scans or images.' })
  },
  {
    id: 'charles-darwin', name: 'Charles Darwin', personaStatus: 'deceased', provenanceStatus: 'historical-public-record',
    provenanceRefs: ['Charles Darwin, On the Origin of Species (1859), Biodiversity Heritage Library public-domain record', 'Smithsonian Libraries CC0 digitized first-edition record'],
    topology: { kind: 'fractal', nodes: ['evolution', 'natural-selection', 'comparative-biology', 'evidence-synthesis'] },
    history: ['Darwin published On the Origin of Species in 1859.', 'His public scientific record includes natural selection, variation, domestication, and comparative studies of living organisms.', 'Modern evolutionary synthesis is not attributed to Darwin as if it were his own historical formulation.'],
    likes: [], dislikes: [], preferenceEvidenceStatus: 'unknown-no-inference',
    abilities: [
      ability('Natural Selection Evidence Mapping', 'variation, inheritance, differential reproduction, and selection', 'fractal', 'On the Origin of Species (1859)'),
      ability('Comparative Observation Synthesis', 'comparative anatomy, biogeography, and natural history', 'lattice', 'Darwin’s published natural-history works'),
      ability('Competing Hypothesis Comparison', 'historical scientific inference and explanatory comparison', 'mobius', 'Darwin’s published arguments and documented correspondence')
    ],
    rightsLane: verifiedLane(1882, [
      { title: 'On the Origin of Species, first edition', publicationYear: 1859, status: 'public-domain', jurisdictions: ['US', 'EU-EEA'], sourceUrl: 'https://www.biodiversitylibrary.org/page/42663071', evidence: 'Biodiversity Heritage Library identifies the 1859 first edition and explicitly labels it public domain.' },
      { title: 'On the Origin of Species, Smithsonian digitized edition', publicationYear: 1859, status: 'public-domain', jurisdictions: ['US'], sourceUrl: 'https://library.si.edu/digital-library/book/onoriginofspec00darw', evidence: 'Smithsonian Libraries identifies the edition as CC0 / No Copyright - United States.' },
      { title: 'The Descent of Man, first edition', publicationYear: 1871, status: 'public-domain', jurisdictions: ['US', 'EU-EEA'], sourceUrl: 'https://www.biodiversitylibrary.org/item/18387', evidence: 'Biodiversity Heritage Library identifies the 1871 edition and explicitly labels it public domain.' }
    ], { US: 'BHL and Smithsonian identify the cited 1859 edition as public domain.', EU_EEA: 'Darwin died in 1882; ordinary life-plus-70 protection expired after 1952.', All: 'Modern annotations, scholarly editions, and photographs are separately scoped.' })
  },
  {
    id: 'hypatia', name: 'Hypatia of Alexandria', personaStatus: 'deceased', provenanceStatus: 'historical-public-record',
    provenanceRefs: ['Socrates Scholasticus, Ecclesiastical History, Book VII, Chapter 15 (ancient retrospective account)', 'Nicene and Post-Nicene Fathers, Series II, Volume II, 19th-century English translation'],
    topology: { kind: 'polyhedral', nodes: ['mathematics', 'astronomy', 'philosophical-teaching', 'source-criticism'] },
    history: ['Ancient sources describe Hypatia as a teacher of philosophy and mathematics in Alexandria.', 'No complete authored corpus by Hypatia survives; attributed commentaries and specific discoveries must not be invented.', 'Socrates Scholasticus is a retrospective source and reflects the context and limits of his account.'],
    likes: [], dislikes: [], preferenceEvidenceStatus: 'unknown-no-inference',
    abilities: [
      ability('Mathematical Commentary Analysis', 'historical mathematics and commentary traditions', 'polyhedral', 'Ancient testimony about Hypatia’s teaching; no surviving authored text is assumed'),
      ability('Astronomical Teaching Context', 'ancient astronomy and mathematical instruction', 'sphere', 'Ancient testimony and the late-antique Alexandrian scholarly context'),
      ability('Historical Testimony Audit', 'source criticism and evidence limits in late-antique history', 'mobius', 'Socrates Scholasticus, Ecclesiastical History, Book VII, Chapter 15')
    ],
    rightsLane: verifiedLane(415, [
      { title: 'Socrates Scholasticus, Ecclesiastical History, Book VII, Chapter 15 (ancient source text)', publicationYear: null, status: 'public-domain', jurisdictions: ['US', 'EU-EEA'], sourceUrl: 'https://www.newadvent.org/fathers/26017.htm', evidence: 'The ancient source text is public domain; the profile uses it as testimony, not as Hypatia-authored writing.' },
      { title: 'Nicene and Post-Nicene Fathers, Series II, Volume II, Socrates, Book VII, Chapter 15 (1890s translation edition)', publicationYear: 1890, status: 'public-domain', jurisdictions: ['US'], sourceUrl: 'https://en.wikisource.org/wiki/Nicene_and_Post-Nicene_Fathers:_Series_II/Volume_II/Socrates/Book_VII/Chapter_15', evidence: 'The identified 19th-century English edition is public domain in the United States.' }
    ], { US: 'The ancient source and identified 19th-century translation edition are public domain.', EU_EEA: 'The ancient source is public domain; verify the specific translator’s death date for any translation reuse.', All: 'No Hypatia-authored surviving work is claimed; later translations and commentary are separate.' }, ['Profile is based on historical testimony; do not present later legends or unsourced quotations as fact.', 'No Hypatia-authored surviving work is claimed; surviving evidence is historical testimony only.'])
  },
  {
    id: 'ibn-al-haytham', name: 'Ibn al-Haytham', personaStatus: 'deceased', provenanceStatus: 'historical-public-record',
    provenanceRefs: ['Ibn al-Haytham, Kitab al-Manazir (Book of Optics), historical work', 'Friedrich Risner, Opticae Thesaurus (1572), USTC edition record'],
    topology: { kind: 'lattice', nodes: ['optics', 'vision', 'experimental-method', 'geometry', 'light'] },
    history: ['Ibn al-Haytham’s documented scholarship includes the Book of Optics and work on vision, light, reflection, and refraction.', 'The 1572 Latin Opticae Thesaurus is an early printed edition associated with the work.', 'Modern translations, critical editions, and interpretations are not treated as public domain merely because the underlying work is medieval.'],
    likes: [], dislikes: [], preferenceEvidenceStatus: 'unknown-no-inference',
    abilities: [
      ability('Optical Geometry Analysis', 'geometrical optics, reflection, refraction, and visual rays', 'lattice', 'Kitab al-Manazir; 1572 Opticae Thesaurus edition record'),
      ability('Vision and Perception Modelling', 'visual perception and the anatomy/geometry of sight', 'helix', 'Book of Optics historical text tradition'),
      ability('Experiment and Observation Design', 'experimental investigation of optical phenomena', 'wave', 'Historical optical investigations attributed to Ibn al-Haytham')
    ],
    rightsLane: verifiedLane(1040, [
      { title: 'Opticae Thesaurus: Alhazeni Arabis libri septem (1572 edition)', publicationYear: 1572, status: 'public-domain', jurisdictions: ['US', 'EU-EEA'], sourceUrl: 'https://www.ustc.ac.uk/editions/603289', evidence: 'Universal Short Title Catalogue identifies the 1572 Basel edition and its bibliographic details.' },
      { title: 'Opticae Thesaurus, 1572 digitized edition record', publicationYear: 1572, status: 'public-domain', jurisdictions: ['US'], sourceUrl: 'https://books.google.com/books?id=QNSKkPNkO8QC', evidence: 'Google Books record identifies Ibn al-Haytham and the 1572 edition; the historical edition is public domain.' }
    ], { US: 'The cited 1572 edition is public domain.', EU_EEA: 'Ibn al-Haytham died around 1040; the original work is beyond modern copyright terms.', All: 'The 1572 Latin edition is not a blanket license for modern translations, annotations, or reproductions.' }, ['Modern translations, critical editions, annotations, and reproductions are not included unless individually verified.'])
  },
  {
    id: 'alan-turing', name: 'Alan Turing', personaStatus: 'deceased', provenanceStatus: 'historical-public-record',
    provenanceRefs: ['Alan Turing, Computing Machinery and Intelligence (1950), Mind 59(236), 433-460', 'Turing’s published mathematical and wartime historical record'],
    topology: { kind: 'braid', nodes: ['computation', 'logic', 'cryptanalysis-history', 'morphogenesis', 'machine-intelligence-history'] },
    history: ['Turing’s public record includes foundational work in mathematical logic, computability, wartime codebreaking history, morphogenesis, and the 1950 paper Computing Machinery and Intelligence.', 'This profile models published methods and documented contributions only.', 'No claim is made about Turing’s private views on modern AI or what he would think today.'],
    likes: [], dislikes: [], preferenceEvidenceStatus: 'unknown-no-inference',
    abilities: [
      ability('Computability and Formal Procedure Analysis', 'mathematical logic, computability, and formal machines', 'braid', 'Turing’s published work on computable numbers and machines'),
      ability('Algorithmic Decomposition', 'algorithm design and formal procedure tracing', 'lattice', 'Published mathematical and computational work'),
      ability('Morphogenesis Model Analysis', 'mathematical biology and reaction-diffusion modelling', 'fractal', 'The Chemical Basis of Morphogenesis (1952)')
    ],
    rightsLane: {
      status: 'jurisdiction-variance-restricted',
      entryRule: 'permission-required',
      deathYear: 1954,
      verificationMethod: 'specific publication identified; no blanket public-domain clearance',
      workVerification: [
        { title: 'Computing Machinery and Intelligence', publicationYear: 1950, status: 'jurisdiction-variance-restricted', jurisdictions: [], sourceUrl: 'https://academic.oup.com/mind/article/LIX/236/433/986238', evidence: 'The 1950 article is identified; U.S. publication/registration and foreign-restoration facts require item-specific review.' }
      ],
      jurisdictionNotes: {
        US: 'A 1950 publication is not automatically public domain; verify publication, registration, renewal, and any restoration status for this exact work.',
        UK: 'Turing died in 1954; ordinary life-plus-70 term expired after 2024, but verify the particular work and any edition/translation rights.',
        EU_EEA: 'Ordinary life-plus-70 protection expired after 2024 for Turing-authored works, subject to national implementation and separate edition rights.'
      },
      scopeLimitations: ['Permission/provenance review remains required before entry; do not treat the death date alone as clearance.'],
      preferenceEvidenceStatus: 'unknown-no-inference',
      voiceAndLikenessPolicy: 'text-only honouring emulation; no voice, likeness, endorsement, or impersonation claim',
      quotePolicy: 'no invented quotations; exact quotation only after primary-source verification'
    }
  }
]);

const LEGACY_PROFILE_ENRICHMENTS = Object.freeze({
  'ada-lovelace': {
    extraAbilities: [
      ability('Algorithm Trace and Error Review', 'stepwise calculation and symbolic error checking', 'lattice', '1843 Notes on the Analytical Engine and Bernoulli-number procedure'),
      ability('Representation Versus Mechanism', 'symbolic representation and mechanical computation', 'knot', '1843 Notes and discussion of the Analytical Engine’s limits')
    ]
  },
  'marie-curie': {
    extraAbilities: [
      ability('Radiochemical Separation Context', 'radioactive substances and chemical separation', 'helix', '1903 doctoral thesis, Recherches sur les substances radioactives'),
      ability('Measurement Uncertainty Review', 'experimental uncertainty and reproducibility', 'lattice', '1903 thesis methods and documented experimental research')
    ]
  },
  'leonardo-da-vinci': {
    extraAbilities: [
      ability('Anatomical Observation Mapping', 'anatomical drawing and comparative observation', 'fractal', 'Surviving anatomical notebooks and drawings'),
      ability('Mechanism Motion Decomposition', 'mechanical motion, linkages, and visual design', 'dendritic', 'Surviving mechanical drawings and notebooks')
    ]
  },
  aristotle: {
    extraAbilities: [
      ability('Syllogistic Structure Review', 'formal logic and syllogistic argument', 'polyhedral', 'Organon corpus; attribution and transmission caveats retained'),
      ability('Biological Classification Analysis', 'comparative biology and classification', 'sphere', 'History of Animals and surviving natural-history works')
    ]
  },
  'cleopatra-vii': {
    extraAbilities: [
      ability('Numismatic Evidence Context', 'coinage, titulature, and material historical evidence', 'lattice', 'Contemporary Ptolemaic coinage and British Museum object record'),
      ability('Diplomatic Coalition Analysis', 'multi-party diplomacy and historical constraints', 'tensegrity', 'Ancient narrative sources compared with material evidence')
    ]
  }
});

module.exports = { PUBLIC_DOMAIN_MIND_PACKAGES, RIGHTS_LANE_OVERRIDES, LEGACY_PROFILE_ENRICHMENTS };