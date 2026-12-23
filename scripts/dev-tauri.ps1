$ErrorActionPreference = 'Stop'
$projectPath = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
Push-Location $projectPath
$server = $null
try {
    $nodePath = (Get-Command node).Source
    $vitePath = Join-Path $projectPath 'node_modules\vite\bin\vite.js'
    $server = Start-Process -FilePath $nodePath -ArgumentList @(('"' + $vitePath + '"'),'--config','vite.config.ts') -WorkingDirectory $projectPath -WindowStyle Hidden -PassThru
    & cargo run --locked --no-default-features -p snaptrans-desktop
    if ($LASTEXITCODE -ne 0) { throw 'Tauri development process failed' }
} finally {
    if ($server -and -not $server.HasExited) { Stop-Process -Id $server.Id -Force }
    Pop-Location
}
