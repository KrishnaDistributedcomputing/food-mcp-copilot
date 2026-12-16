# One-time setup and start on Windows: download data, run tests, start the server on port 3104.
$ErrorActionPreference = 'Stop'
$server = Join-Path (Split-Path -Parent $PSScriptRoot) 'server'
Set-Location $server
if (-not (Test-Path 'data\recalls.json')) { node scripts/fetch-data.mjs }
npm test
if ($LASTEXITCODE -ne 0) { throw 'Tests failed' }
if (-not $env:PORT) { $env:PORT = '3104' }
node src/server.mjs
