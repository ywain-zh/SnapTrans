$ErrorActionPreference = 'Stop'
$projectPath = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$binary = Join-Path $projectPath 'release/win-unpacked/SnapTrans.exe'
if (-not (Test-Path -LiteralPath $binary)) { throw 'Run pnpm dist first' }
Start-Process -FilePath $binary -WindowStyle Hidden
