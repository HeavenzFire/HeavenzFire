param(
    [string]$EnvironmentPath = ".venv",
    [string]$PythonBase = ""
)

$ErrorActionPreference = "Stop"

if ([string]::IsNullOrWhiteSpace($PythonBase)) {
    if (-not [string]::IsNullOrWhiteSpace($env:CONDA_PREFIX)) {
        $PythonBase = Join-Path $env:CONDA_PREFIX "python.exe"
    } else {
        $PythonBase = Join-Path $HOME "miniconda3\python.exe"
    }
}

if (-not (Test-Path -LiteralPath $PythonBase)) {
    throw "Conda Python was not found at '$PythonBase'. Pass -PythonBase with a Python 3.12 Conda interpreter."
}

$PythonBase = (Resolve-Path -LiteralPath $PythonBase).Path
$pythonVersion = & $PythonBase -c "import sys; print(f'{sys.version_info.major}.{sys.version_info.minor}')"
if ($LASTEXITCODE -ne 0 -or $pythonVersion.Trim() -ne "3.12") {
    throw "Expected a Python 3.12 Conda interpreter; found '$pythonVersion'."
}

$runtimeDirectory = & $PythonBase -c "import pathlib,sys; print(pathlib.Path(sys.prefix) / 'Library' / 'bin')"
if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $runtimeDirectory.Trim())) {
    throw "The selected interpreter does not expose its Conda Library\bin runtime directory. No environment was created."
}

$target = if ([System.IO.Path]::IsPathRooted($EnvironmentPath)) {
    $EnvironmentPath
} else {
    Join-Path $PSScriptRoot $EnvironmentPath
}
if (Test-Path -LiteralPath $target) {
    throw "Refusing to overwrite existing environment path '$target'. Move or reconcile it first."
}

& $PythonBase -m venv $target
if ($LASTEXITCODE -ne 0) {
    throw "Virtual environment creation failed."
}

$sitePackages = Join-Path $target "Lib\site-packages"
$bootstrap = @'
"""Local Windows DLL bootstrap for the Conda-based quantum venv."""
import os
import pathlib
import sys

# Keep numerical native runtimes bounded for the Windows local-model host.
for _thread_var in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS", "QISKIT_NUM_PROCS"):
    os.environ[_thread_var] = "1"
os.environ["OMP_DYNAMIC"] = "FALSE"

_runtime = pathlib.Path(sys.base_prefix) / "Library" / "bin"
_dll_directory_handle = os.add_dll_directory(str(_runtime)) if _runtime.is_dir() else None
'@
Set-Content -LiteralPath (Join-Path $sitePackages "sitecustomize.py") -Value $bootstrap -Encoding UTF8

$venvPython = Join-Path $target "Scripts\python.exe"
& $venvPython -m pip install -r (Join-Path $PSScriptRoot "requirements.txt")
if ($LASTEXITCODE -ne 0) {
    throw "Dependency installation failed. The environment is retained for diagnosis."
}

& $venvPython -m pip check
if ($LASTEXITCODE -ne 0) {
    throw "Dependency consistency check failed. The environment is retained for diagnosis."
}

Write-Host "Quantum environment ready: $target"
& $venvPython -c "import qiskit,qiskit_aer,pennylane,symengine; print('Qiskit',qiskit.__version__,'Aer',qiskit_aer.__version__,'PennyLane',pennylane.__version__,'SymEngine',symengine.__version__)"
