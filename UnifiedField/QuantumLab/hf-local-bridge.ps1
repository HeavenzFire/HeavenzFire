param(
    [int]$Port = 8792,
    [string]$DispatcherUrl = 'http://127.0.0.1:8791/dispatch'
)

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://127.0.0.1:$Port/")
$listener.Start()
Write-Output "HF_POWERSHELL_BRIDGE_ONLINE http://127.0.0.1:$Port (PID $PID)"

while ($listener.IsListening) {
    $ctx = $listener.GetContext()
    $req = $ctx.Request
    $res = $ctx.Response
    $res.ContentType = 'application/json; charset=utf-8'
    $res.Headers.Add('Access-Control-Allow-Origin', '*')
    $res.Headers.Add('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    $res.Headers.Add('Access-Control-Allow-Headers', 'Content-Type')

    try {
        if ($req.HttpMethod -eq 'OPTIONS') {
            $res.StatusCode = 204
            $res.Close()
            continue
        }

        if ($req.HttpMethod -eq 'GET' -and $req.Url.AbsolutePath -eq '/health') {
            $payload = @{ status = 'ONLINE'; pid = $PID; port = $Port; upstream = $DispatcherUrl } | ConvertTo-Json -Compress
            $bytes = [Text.Encoding]::UTF8.GetBytes($payload)
            $res.StatusCode = 200
            $res.OutputStream.Write($bytes, 0, $bytes.Length)
            $res.Close()
            continue
        }

        $reader = New-Object IO.StreamReader($req.InputStream, $req.ContentEncoding)
        $rawBody = $reader.ReadToEnd()
        $body = if ($rawBody) { $rawBody | ConvertFrom-Json } else { [pscustomobject]@{} }

        if ($req.HttpMethod -eq 'POST' -and $req.Url.AbsolutePath -eq '/exec') {
            # Direct PowerShell bare-metal execution + hash-chained seal via 8791
            $sw = [Diagnostics.Stopwatch]::StartNew()
            $stdout = (Invoke-Expression $body.command 2>&1 | Out-String).Trim()
            $sw.Stop()

            $sealReq = @{
                task = if ($body.task) { $body.task } else { "PS Bare-Metal Exec: $($body.command.Substring(0, [Math]::Min(60, $body.command.Length)))" }
                mode = 'code-audit'
            } | ConvertTo-Json -Compress

            $seal = Invoke-RestMethod -Uri $DispatcherUrl -Method Post -Body $sealReq -ContentType 'application/json' -TimeoutSec 0

            $out = @{
                ok = $true
                duration_ms = $sw.ElapsedMilliseconds
                stdout = $stdout
                chain_tip = $seal.receipt.final_sealed_receipt_sha256
            } | ConvertTo-Json -Depth 5 -Compress

            $bytes = [Text.Encoding]::UTF8.GetBytes($out)
            $res.StatusCode = 200
            $res.OutputStream.Write($bytes, 0, $bytes.Length)
            $res.Close()
            continue
        }

        if ($req.HttpMethod -eq 'POST' -and $req.Url.AbsolutePath -eq '/forward') {
            # Direct zero-timeout relay to 127.0.0.1:8791/dispatch (browser-task, code-audit, fs-audit)
            $upstreamRes = Invoke-RestMethod -Uri $DispatcherUrl -Method Post -Body $rawBody -ContentType 'application/json' -TimeoutSec 0
            $out = $upstreamRes | ConvertTo-Json -Depth 10 -Compress
            $bytes = [Text.Encoding]::UTF8.GetBytes($out)
            $res.StatusCode = 200
            $res.OutputStream.Write($bytes, 0, $bytes.Length)
            $res.Close()
            continue
        }

        $err = '{"error":"Use GET /health, POST /exec, or POST /forward"}'
        $bytes = [Text.Encoding]::UTF8.GetBytes($err)
        $res.StatusCode = 404
        $res.OutputStream.Write($bytes, 0, $bytes.Length)
        $res.Close()
    }
    catch {
        $errObj = @{ ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress
        $bytes = [Text.Encoding]::UTF8.GetBytes($errObj)
        $res.StatusCode = 500
        $res.OutputStream.Write($bytes, 0, $bytes.Length)
        $res.Close()
    }
}