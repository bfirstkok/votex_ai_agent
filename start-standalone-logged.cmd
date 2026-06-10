@echo off
cd /d "%~dp0"
powershell.exe -ExecutionPolicy Bypass -File "%~dp0start-standalone.ps1" > "%~dp0standalone-server.log" 2> "%~dp0standalone-server.err.log"
