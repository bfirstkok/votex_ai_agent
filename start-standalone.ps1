$ErrorActionPreference = "Stop"
Set-Location -LiteralPath $PSScriptRoot
node .\dist\cli.js --port 3100
