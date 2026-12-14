# HeavenzFire Local Learning System (Q22)

A local-first, offline-capable learning and competency-record foundation. No account, cloud service, telemetry, advertising, data extraction, or paid quota is required.

## Included
- `learning_core.py`: curriculum validation, lesson lookup, deterministic assessment scoring, and atomic local progress storage.
- `curricula/core.json`: foundational digital literacy, privacy, safety, and learning skills.
- `curricula/medical-foundations.json`: educational medical foundations with explicit non-clinical-use boundaries.
- `curricula/iot-systems.json`: IoT/OT fundamentals, simulation-first practice, and operational safety.
- `curricula/quota-free-computing.json`: offline computing, resource budgeting, open formats, and local model stewardship.
- `tests/test_learning_core.py`: standard-library unit tests.

## Quick start
Requires Python 3.10+; runtime uses only the Python standard library.

```python
from pathlib import Path
from education.learning_core import LearningSystem

system = LearningSystem(Path("education/curricula"))
catalog = system.list_courses()
lesson = system.get_lesson("iot-systems", "iot-101")
assessment = system.assess("iot-systems", "iot-101", {"q1": "b", "q2": "a"})
system.record_result(Path.home() / ".heavenzfire" / "learning-progress.json",
                     "local-learner", "iot-systems", "iot-101", assessment)
```

Run tests:
```sh
python -m unittest discover -s education/tests -v
```

## Data and privacy contract
- Progress is written only to the path explicitly supplied by the caller.
- No network, sockets, subprocesses, analytics, telemetry, or external dependencies.
- Never store patient records, protected health information, credentials, device secrets, or raw production telemetry in learner progress.
- Learner IDs should be local pseudonyms, not legal names or account identifiers.
- Progress writes use a temporary file and atomic replacement; back up the chosen local file separately.

## Curriculum and competency model
Each course contains versioned modules, measurable objectives, lessons, assessments, answer keys, and pass thresholds. Assessment results are educational signals, not professional certification or authorization to perform clinical or industrial work.

## Safety boundaries
**Medical:** educational content only. It does not diagnose, recommend treatment, replace accredited education, clinical supervision, licensure, institutional protocols, or emergency care. No patient-specific decision support is provided.

**IoT/OT:** exercises are conceptual or simulated. No device discovery, network transport, PLC writes, actuator control, safety bypass, or live-site operation is included. Physical work requires owner authorization, site procedures, qualified supervision, risk assessment, and independent safety validation.

**Quota-free:** this means the learning system itself has no metered API dependency. It does not bypass upstream provider limits or grant access to paid resources.

## Extension rules
- Keep curricula as versioned UTF-8 JSON with stable course/module IDs.
- Add assessment cases that test unsafe and ambiguous responses, not only recall.
- Preserve source attribution, review date, jurisdiction, and competency level when adding sourced medical or regulatory content.
- Never label a learner competent solely from a quiz score; practical observation and qualified sign-off are separate gates.
