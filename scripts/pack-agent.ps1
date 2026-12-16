# Builds copilot-agent\build\appPackage.zip with placeholders filled from copilot-agent\env\.env.local
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$agent = Join-Path $root 'copilot-agent'
$envFile = Join-Path $agent 'env\.env.local'
if (-not (Test-Path $envFile)) { Copy-Item (Join-Path $agent 'env\.env.local.sample') $envFile; Write-Host "Created $envFile - edit MCP_BASE_URL before uploading." }
$vars = @{}
Get-Content $envFile | Where-Object { $_ -match '^\s*([A-Z_]+)=(.*)$' } | ForEach-Object { $vars[$Matches[1]] = $Matches[2] }
if (-not $vars['TEAMS_APP_ID']) {
  $vars['TEAMS_APP_ID'] = [guid]::NewGuid().ToString()
  (Get-Content $envFile) -replace '^TEAMS_APP_ID=.*$', ("TEAMS_APP_ID=" + $vars['TEAMS_APP_ID']) | Set-Content $envFile
}
Push-Location (Join-Path $root 'server'); node scripts/sync-tools.mjs; Pop-Location
$out = Join-Path $agent 'build\appPackage'
if (Test-Path $out) { Remove-Item $out -Recurse -Force }
New-Item -ItemType Directory -Force $out | Out-Null
Get-ChildItem (Join-Path $agent 'appPackage') -File | ForEach-Object {
  if ($_.Extension -eq '.json') {
    $text = Get-Content $_.FullName -Raw
    foreach ($k in $vars.Keys) { $text = $text.Replace('$' + '{{' + $k + '}}', $vars[$k]) }
    if ($text -match '\$\{\{([A-Z_]+)\}\}') { throw "Unfilled placeholder $($Matches[1]) in $($_.Name)" }
    $null = $text | ConvertFrom-Json
    [IO.File]::WriteAllText((Join-Path $out $_.Name), $text, (New-Object System.Text.UTF8Encoding $false))
  } else { Copy-Item $_.FullName $out }
}
$zip = Join-Path $agent 'build\appPackage.zip'
if (Test-Path $zip) { Remove-Item $zip }
Compress-Archive -Path (Join-Path $out '*') -DestinationPath $zip
Write-Host "Wrote $zip"
