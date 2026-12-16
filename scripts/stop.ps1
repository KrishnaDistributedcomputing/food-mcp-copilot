# Stops the server listening on port 3104 (or $env:PORT).
$port = if ($env:PORT) { $env:PORT } else { '3104' }
Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force; Write-Host "Stopped PID $($_.OwningProcess)" }
