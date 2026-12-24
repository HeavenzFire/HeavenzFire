[CmdletBinding()]
param(
    [string]$VaultRoot = (Join-Path $HOME 'SovereignVault'),
    [string]$SourceRoot
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$folders = @(
    '00-README-and-inventory',
    '01-original-exports/instagram',
    '01-original-exports/facebook',
    '01-original-exports/meta-ai-studio',
    '01-original-exports/muse',
    '01-original-exports/github',
    '02-verified-working-copies',
    '03-evidence-preservation/dossier',
    '03-evidence-preservation/testimony',
    '03-evidence-preservation/correspondence',
    '03-evidence-preservation/contacts',
    '03-evidence-preservation/photos-and-media',
    '03-evidence-preservation/code-and-projects',
    '04-local-ai/source-documents',
    '04-local-ai/indexes',
    '04-local-ai/prompts',
    '05-checksums',
    '06-offline-copy-log',
    '07-deletion-and-revocation-records'
)

$root = [System.IO.Path]::GetFullPath($VaultRoot)
New-Item -ItemType Directory -Path $root -Force | Out-Null

foreach ($relative in $folders) {
    $target = Join-Path $root $relative
    New-Item -ItemType Directory -Path $target -Force | Out-Null
}

Write-Output "Vault folders ready: $root"

if ([string]::IsNullOrWhiteSpace($SourceRoot)) {
    Write-Output 'No SourceRoot supplied; no files were read or hashed.'
    return
}

$source = (Resolve-Path -LiteralPath $SourceRoot).Path
if (-not (Test-Path -LiteralPath $source -PathType Container)) {
    throw "SourceRoot is not a directory: $source"
}
if ($source.TrimEnd('\') -eq $root.TrimEnd('\')) {
    throw 'SourceRoot and VaultRoot must be different directories.'
}

$manifestPath = Join-Path $root '05-checksums\sha256-manifest.csv'
$rows = [System.Collections.Generic.List[object]]::new()

Get-ChildItem -LiteralPath $source -File -Recurse -Force |
    Where-Object { ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) -eq 0 } |
    ForEach-Object {
        $item = $_
        $relativePath = $item.FullName.Substring($source.Length).TrimStart('\','/')
        $hash = Get-FileHash -LiteralPath $item.FullName -Algorithm SHA256
        $rows.Add([pscustomobject]@{
            RelativePath = $relativePath
            Bytes        = $item.Length
            SHA256       = $hash.Hash
        })
    }

$rows | Sort-Object RelativePath |
    Export-Csv -LiteralPath $manifestPath -NoTypeInformation -Encoding UTF8

Write-Output "Hashed files: $($rows.Count)"
Write-Output "Manifest: $manifestPath"
Write-Output 'Read-only source behavior: files were enumerated and hashed; no source files were changed, copied, uploaded, or deleted.'
