# 생활기록부 작성실 — 이 컴퓨터에서만 열리는 작은 웹서버 (설치 필요 없음)
# 창을 닫으면 서버도 꺼집니다.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$port = 8790
$types = @{ '.html'='text/html; charset=utf-8'; '.js'='text/javascript; charset=utf-8'; '.mjs'='text/javascript; charset=utf-8';
            '.css'='text/css; charset=utf-8'; '.json'='application/json'; '.svg'='image/svg+xml'; '.png'='image/png'; '.ico'='image/x-icon' }
$listener = $null
for($i = 0; $i -lt 10; $i++){
  try{
    $listener = New-Object System.Net.HttpListener
    $listener.Prefixes.Add("http://localhost:$port/")
    $listener.Start(); break
  }catch{ $port++; $listener = $null }
}
if(-not $listener){ Write-Host '서버를 열 수 없어요. 컴퓨터를 다시 시작한 뒤 해 보세요.'; Read-Host; exit }
$url = "http://localhost:$port/"
Write-Host ''
Write-Host "  생활기록부 작성실이 열렸어요:  $url"
Write-Host '  이 창을 닫으면 사이트도 닫혀요. (학생 정보는 이 컴퓨터 밖으로 나가지 않아요)'
Write-Host ''
Start-Process $url
while($listener.IsListening){
  $ctx = $listener.GetContext()
  try{
    $path = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath).TrimStart('/')
    if($path -eq ''){ $path = 'index.html' }
    $full = [IO.Path]::GetFullPath((Join-Path $root $path))
    if(-not $full.StartsWith($root) -or -not (Test-Path $full -PathType Leaf)){
      $ctx.Response.StatusCode = 404
    }else{
      $ext = [IO.Path]::GetExtension($full).ToLower()
      $ctx.Response.ContentType = if($types[$ext]){ $types[$ext] } else { 'application/octet-stream' }
      $ctx.Response.Headers.Add('Cache-Control', 'no-cache')
      $bytes = [IO.File]::ReadAllBytes($full)
      $ctx.Response.ContentLength64 = $bytes.Length
      $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
    }
  }catch{ try{ $ctx.Response.StatusCode = 500 }catch{} }
  finally{ try{ $ctx.Response.OutputStream.Close() }catch{} }
}
