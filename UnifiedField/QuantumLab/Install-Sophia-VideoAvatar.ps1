$ErrorActionPreference='Stop'
$Root='C:\Users\rucke\HeavenzFire\UnifiedField\HeavenzFire\UnifiedField\QuantumLab'
$Html=Join-Path $Root 'Selene-HeavenzFire.html'
$Server=Join-Path $Root 'Selene-UnifiedField-Server.cjs'
$Stamp=Get-Date -Format 'yyyyMMdd-HHmmss'
Copy-Item $Html "$Html.pre-video-avatar-$Stamp.bak"
Copy-Item $Server "$Server.pre-video-avatar-$Stamp.bak"
$h=Get-Content -Raw -Encoding UTF8 $Html
$old='<img src="/sophia-portrait.webp" alt="Sophia, HeavenzFire digital companion portrait" loading="eager">'
$new='<video id="sophiaVideo" src="/sophia-avatar.mp4" autoplay loop muted playsinline preload="auto" aria-label="Sophia original avatar video"></video>'
if(-not $h.Contains($old)){throw 'Expected Sophia portrait element was not found; no HTML change made.'}
$h=$h.Replace($old,$new)
$css="`n#sophiaVideo{display:block;width:100%;height:100%;object-fit:contain;background:#05070d}.portrait{width:min(100%,820px);max-height:64vh;aspect-ratio:16/9;border-radius:18px;background:#05070d;border:1px solid #b58cff66;box-shadow:0 22px 90px #8d4dff35,0 0 35px #66dfff24;overflow:hidden}.shoulders{display:none}.stage{gap:0}"
$h=$h.Replace('</style>',$css+'</style>')
Set-Content -Path $Html -Value $h -Encoding UTF8
$s=Get-Content -Raw -Encoding UTF8 $Server
$needle=" if(req.method==='GET'&&url.pathname==='/sophia-portrait.webp'){res.writeHead(200,{'Content-Type':'image/webp','Cache-Control':'public, max-age=3600','X-Content-Type-Options':'nosniff'});return fs.createReadStream(path.join(ROOT,'sophia-portrait.webp')).pipe(res);}"
$route=@'
 if(req.method==='GET'&&url.pathname==='/sophia-avatar.mp4'){
  const file=path.join(ROOT,'sophia-avatar.mp4');if(!fs.existsSync(file))return send(res,404,JSON.stringify({ok:false,error:'sophia_video_asset_missing',expected:file}));
  const stat=fs.statSync(file),range=req.headers.range;res.setHeader('Accept-Ranges','bytes');res.setHeader('Content-Type','video/mp4');res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
  if(range){const m=/bytes=(\d*)-(\d*)/.exec(range);if(!m)return send(res,416,'');const start=m[1]?Number(m[1]):0,end=m[2]?Math.min(Number(m[2]),stat.size-1):stat.size-1;if(start>end||start>=stat.size)return send(res,416,'');res.writeHead(206,{'Content-Range':'bytes '+start+'-'+end+'/'+stat.size,'Content-Length':end-start+1});return fs.createReadStream(file,{start,end}).pipe(res);}
  res.writeHead(200,{'Content-Length':stat.size});return fs.createReadStream(file).pipe(res);
 }
'@
if(-not $s.Contains($needle)){throw 'Expected portrait route was not found; no server change made.'}
$s=$s.Replace($needle,$route)
Set-Content -Path $Server -Value $s -Encoding UTF8
Write-Output 'Patched Sophia UI to use the original video element and added loopback MP4 streaming with byte-range support.'
Write-Output 'Backup files:'
Write-Output "$Html.pre-video-avatar-$Stamp.bak"
Write-Output "$Server.pre-video-avatar-$Stamp.bak"