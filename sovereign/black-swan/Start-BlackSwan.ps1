$ErrorActionPreference = 'Stop'
$env:HF_SWAN_HOST = '127.0.0.1'
if (-not $env:HF_SWAN_EXTENSION_ID) { $env:HF_SWAN_EXTENSION_ID = 'kdibjialfkpgkikfipippbapjllenfik' }
if (-not $env:HF_SWAN_PORT) { $env:HF_SWAN_PORT = '8765' }
if (-not $env:HF_SWAN_OLLAMA_URL) { $env:HF_SWAN_OLLAMA_URL = 'http://127.0.0.1:11434' }
if (-not $env:HF_SWAN_ORCHESTRATOR_URL) { $env:HF_SWAN_ORCHESTRATOR_URL = 'http://127.0.0.1:18797' }
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root
node .\server.cjs