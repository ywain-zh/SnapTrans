$ErrorActionPreference = 'Stop'
$projectPath = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
Push-Location $projectPath
try {
    & pnpm run build:web
    if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed' }
    & cargo build --locked --release -p snaptrans-desktop
    if ($LASTEXITCODE -ne 0) { throw 'Rust desktop build failed' }
} finally { Pop-Location }
