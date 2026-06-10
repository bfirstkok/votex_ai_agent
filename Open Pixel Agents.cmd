@echo off
setlocal
cd /d "%~dp0"

start "Pixel Agents Server" /min powershell.exe -NoExit -ExecutionPolicy Bypass -File "%~dp0start-standalone.ps1"

powershell.exe -NoProfile -ExecutionPolicy Bypass -Command ^
  "$url = 'http://127.0.0.1:3100';" ^
  "for ($i = 0; $i -lt 60; $i++) {" ^
  "  try {" ^
  "    Invoke-WebRequest -UseBasicParsing ($url + '/api/health') -TimeoutSec 1 | Out-Null;" ^
  "    Start-Process $url;" ^
  "    exit 0;" ^
  "  } catch {" ^
  "    Start-Sleep -Seconds 1;" ^
  "  }" ^
  "}" ^
  "Start-Process $url;"
