$ErrorActionPreference = 'Stop'
$projectPath = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$stagePath = [IO.Path]::GetFullPath((Join-Path $projectPath 'release/win-unpacked'))
if (-not $stagePath.StartsWith($projectPath + [IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)) { throw 'Invalid staging path' }
$binaryPath = Join-Path $projectPath 'target/release/SnapTrans.exe'
if (-not (Test-Path -LiteralPath $binaryPath)) { throw 'Run build:tauri first' }
$targetExe = Join-Path $stagePath 'SnapTrans.exe'
$releaseRoot = [IO.Path]::GetFullPath((Join-Path $projectPath 'release')) + [IO.Path]::DirectorySeparatorChar
# Windows reports the launch path even when the running exe's directory was renamed.
$running = @(Get-Process -Name SnapTrans -ErrorAction SilentlyContinue | Where-Object {
    $_.Path -and $_.Path.StartsWith($releaseRoot, [StringComparison]::OrdinalIgnoreCase)
})
if ($running.Count) { throw 'Close the running project release version of SnapTrans before packaging' }
New-Item -ItemType Directory -Path $stagePath -Force | Out-Null
Copy-Item -LiteralPath $binaryPath -Destination $targetExe -Force
Copy-Item -LiteralPath (Join-Path $projectPath 'docs/migration/licenses/languagedetect.txt') -Destination (Join-Path $stagePath 'ThirdPartyLicenses.txt') -Force
Write-Output ('Tauri executable: ' + (Join-Path $stagePath 'SnapTrans.exe'))

