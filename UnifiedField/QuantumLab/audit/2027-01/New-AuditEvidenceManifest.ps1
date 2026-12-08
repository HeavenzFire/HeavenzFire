[CmdletBinding()]
param([string]$OutputDirectory = $PSScriptRoot)
$ErrorActionPreference = 'Stop'
$quantumLab = 'C:\Users\rucke\HeavenzFire\UnifiedField\HeavenzFire\UnifiedField\QuantumLab'
$reports = Join-Path $quantumLab 'gtie\reports'
$targets = @()
if (Test-Path -LiteralPath $reports) {
    $targets += Get-ChildItem -LiteralPath $reports -File -Filter '*.json'
    $routeAudit = Join-Path $reports 'route-audit.jsonl'
    if (Test-Path -LiteralPath $routeAudit -PathType Leaf) { $targets += Get-Item -LiteralPath $routeAudit }
}
$targets += @(
    (Join-Path $quantumLab 'gtie\gtie-engine.cjs'),
    (Join-Path $quantumLab 'gtie\gtie-engine.test.cjs'),
    (Join-Path $quantumLab 'gtie\performance-optimizer.test.cjs')
) | ForEach-Object { if (Test-Path -LiteralPath $_ -PathType Leaf) { Get-Item -LiteralPath $_ } }
$targets = $targets | Sort-Object FullName -Unique
if (-not $targets) { throw 'No approved audit evidence files were found.' }
$collected = [DateTime]::UtcNow.ToString('o')
$records = foreach ($file in $targets) {
    $hash = Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256
    $identityInput = $file.FullName.ToLowerInvariant() + '|' + $hash.Hash
    $identityHash = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($identityInput)))
    [ordered]@{
        evidence_id = 'HF-' + $identityHash.Substring(0,16)
        source_path = $file.FullName
        file_name = $file.Name
        collected_at_utc = $collected
        source_last_write_utc = $file.LastWriteTimeUtc.ToString('o')
        size_bytes = $file.Length
        sha256 = $hash.Hash
        collector = 'New-AuditEvidenceManifest.ps1'
        classification = 'internal'
        review_status = 'unreviewed'
        source_revision = $null
        limitations = 'Hash establishes byte-level integrity from this collection point; it does not establish authenticity or truth.'
    }
}
New-Item -ItemType Directory -Force -Path $OutputDirectory | Out-Null
$stamp = [DateTime]::UtcNow.ToString('yyyyMMddTHHmmssZ')
$outFile = Join-Path $OutputDirectory "evidence-manifest-$stamp.jsonl"
if (Test-Path -LiteralPath $outFile) { throw "Refusing to overwrite existing manifest: $outFile" }
$lines = foreach ($record in $records) { $record | ConvertTo-Json -Compress -Depth 5 }
[System.IO.File]::WriteAllLines($outFile, [string[]]$lines, [System.Text.UTF8Encoding]::new($false))
$manifestHash = (Get-FileHash -LiteralPath $outFile -Algorithm SHA256).Hash
$hashFile = "$outFile.sha256"
$hashLine = "$manifestHash  $(Split-Path -Leaf $outFile)" + [Environment]::NewLine
[System.IO.File]::WriteAllText($hashFile, $hashLine, [System.Text.UTF8Encoding]::new($false))
[pscustomobject]@{
    manifest = $outFile
    manifest_sha256 = $manifestHash
    entries = $records.Count
    source_files_modified = 0
    original_files_copied = 0
} | Format-List
