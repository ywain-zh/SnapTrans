$ErrorActionPreference = "Stop"

$projectRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$manifestPath = Join-Path $projectRoot "native\snaptrans-capture-helper\Cargo.toml"
$cargoPath = Join-Path $env:USERPROFILE ".cargo\bin\cargo.exe"

if (-not (Test-Path -LiteralPath $cargoPath)) {
  $cargoPath = "cargo"
}

& $cargoPath build --release --manifest-path $manifestPath
