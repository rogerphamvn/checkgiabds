$ErrorActionPreference = 'Continue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$env:PYTHONIOENCODING = 'utf-8'

$cfEnv = 'C:\Users\admin\.gemini\antigravity\brain\9bb7e597-1e3e-4b9c-b655-06c5c83c2e42\scratch\cfenv.ps1'
if (Test-Path $cfEnv) {
  . $cfEnv
}

Set-Location 'd:\antigravity\app 27 - check giá đất'
& python 'd:\antigravity\app 27 - check giá đất\tools\auto-refresh-scheduler.py'
exit $LASTEXITCODE
