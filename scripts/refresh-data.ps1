# Re-downloads the public datasets and rebuilds the compact data files in server\data.
Set-Location (Join-Path (Split-Path -Parent $PSScriptRoot) 'server')
node scripts/fetch-data.mjs
