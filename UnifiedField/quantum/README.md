# UnifiedField Quantum Subsystem

This directory contains two distinct computational tracks:

- `soft_bowl.py`: a classical finite-difference simulation of a quantum harmonic oscillator.
- `bridge/`: a bounded Qiskit Aer circuit execution bridge. The current provider is a local classical simulator, not physical quantum hardware.

## Relationship to the existing quantum bridge

The dependency-free reference simulator remains in `../QuantumLab/quantum-bridge`. It provides a bounded statevector implementation and canonical execution records without third-party packages. This directory adds a separate Qiskit/Aer-backed execution path and a stronger Bell acceptance suite with X/Z correlations and CHSH measurements. Neither path claims physical QPU access. The next integration increment should register these as distinct providers behind one shared execution contract rather than silently replacing one implementation with the other.

## Verified Windows environment

The verified isolated environment in this checkout is currently `.venv-conda-probe`:

```powershell
$python = ".\.venv-conda-probe\Scripts\python.exe"
& $python -c "import qiskit, qiskit_aer, pennylane, symengine, numpy, scipy; print(qiskit.__version__, qiskit_aer.__version__, pennylane.__version__, symengine.__version__)"
& $python -m pip check
```

It uses Python 3.12.3 and the pinned dependencies in `requirements.txt`. Its `pyvenv.cfg` has `include-system-site-packages = false`; packages are installed inside the virtual environment.

The requested `.venv` directory was already occupied by existing files, including files locked by another process. It was not overwritten. Use the verified `.venv-conda-probe` environment in this checkout until the existing `.venv` directory can be safely reconciled.

### Native Windows DLL handling

The standalone Python 3.12.7 interpreter at `C:\Python312` could not load the Qiskit Aer and SymEngine native extensions. The working Python 3.12.3 base is the local Miniconda interpreter. The venv's local `sitecustomize.py` adds only its base interpreter's `Library\bin` directory to that process's Windows DLL search path; it also caps OpenMP, BLAS, and Qiskit Aer parallelism at one thread to avoid native-runtime memory spikes on the 8 GB Windows host. It does not alter machine-wide PATH, registry settings, or install a machine-wide redistributable.

For a clean checkout where `.venv` does not already exist, run:

```powershell
.\setup_venv.ps1
```

The setup script refuses to overwrite an existing environment, requires Python 3.12 with its Conda runtime directory, installs the pinned dependencies, and checks package consistency. Do not use the standalone `C:\Python312\python.exe` on this machine for Aer until its runtime dependencies are resolved.

## Orchestrator API integration

The local orchestrator in `../LocalOrchestrator/orchestrator.cjs` calls this runner through a fixed child-process boundary. The request is JSON only; the runner validates a bounded gate allowlist, 12-qubit maximum, 256-operation maximum, 100,000-shot maximum, and explicit backend selection. The API is authenticated by the orchestrator's existing bearer-token middleware and permits one quantum job at a time.

Endpoints:

- `GET /api/quantum/health`
- `POST /api/quantum/execute`

See `../QuantumLab/README-16-ROLE-ORCHESTRATOR.md` for the request example and runtime limits.

## Run acceptance tests

From this directory:

```powershell
$python = ".\.venv-conda-probe\Scripts\python.exe"
& $python -m unittest discover -s tests -p "test_*.py" -v
```

The suite covers the existing harmonic-oscillator regression tests and the real Qiskit Aer Bell circuit: state-vector normalization, Z-basis and X-basis correlations, a two-correlator entanglement witness, CHSH violation and the Tsirelson bound, seeded simulator repeatability, shot conservation, probability normalization, JSON-safe compile metadata, circuit validation, and SHA-256 record attestation.

## Generate a reproducible Bell report

```powershell
& $python .\run_bell_acceptance.py
```

The report is written to `reports/bell-acceptance-report.json` with raw counts, correlation values, CHSH statistics, validation checks, backend metadata, and a SHA-256 provenance digest.

## Evidence boundaries

- Aer execution is simulation on classical hardware.
- A Bell-state simulation validates the circuit implementation; it does not demonstrate access to a physical QPU.
- Seeded simulator repeatability is a simulator reproducibility check, not a claim that quantum measurement outcomes are physically deterministic.
- The CHSH result is a finite-shot simulation estimate; it is not a physical-device Bell test.
- The 144 Hz field is not used as a quantum-coherence mechanism. No physical coherence measurement or quantum-network entanglement is claimed.
- The SHA-256 digest proves integrity of the canonicalized record supplied to the attestation function; it does not independently prove that the record is truthful or hardware-originated.
- The Orchestrator-33 allocation remains a logical role map until actual worker processes and their telemetry are independently demonstrated.
