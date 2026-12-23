param([string]$Executable = '', [int]$Trials = 20)
$ErrorActionPreference = 'Stop'
$projectPath = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
if (-not $Executable) { $Executable = Join-Path $projectPath 'release\win-unpacked\SnapTrans.exe' }
$Executable = [IO.Path]::GetFullPath($Executable)
$reportPath = Join-Path $projectPath 'docs\migration\evidence'
New-Item -ItemType Directory -Path $reportPath -Force | Out-Null
$dataPath = Join-Path $env:TEMP ('snaptrans-validation-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $dataPath -Force | Out-Null
$previousData = $env:SNAPTRANS_DATA_DIR
$env:SNAPTRANS_DATA_DIR = $dataPath
$trialsData = @()
try {
    for ($trial = 1; $trial -le $Trials; $trial++) {
        $resultPath = Join-Path $dataPath ('startup-' + $trial + '.json')
        $clock = [Diagnostics.Stopwatch]::StartNew()
        $process = Start-Process -FilePath $Executable -ArgumentList @('--benchmark',('"' + $resultPath + '"')) -WindowStyle Hidden -PassThru
        try {
            while (-not (Test-Path -LiteralPath $resultPath)) {
                if ($process.HasExited -or $clock.Elapsed.TotalSeconds -gt 20) { throw 'Tauri startup did not report readiness' }
                Start-Sleep -Milliseconds 10
            }
            $externalReadyMs = $clock.Elapsed.TotalMilliseconds
            Start-Sleep -Milliseconds 500
            $process.Refresh()
            $result = Get-Content -LiteralPath $resultPath -Raw | ConvertFrom-Json
            $trialsData += [pscustomobject]@{ trial=$trial; trayReadyMs=$result.trayReadyMs; externalReadyMs=$externalReadyMs; webviewCount=$result.webviewCount; workingSetMiB=$process.WorkingSet64/1MB; privateMiB=$process.PrivateMemorySize64/1MB }
        } finally { if (-not $process.HasExited) { Stop-Process -Id $process.Id -Force } }
    }
    $trialsData | ConvertTo-Json -Depth 20 | Set-Content -LiteralPath (Join-Path $reportPath 'tauri-startup.json') -Encoding utf8
    $smokePath = Join-Path $reportPath 'tauri-smoke.json'
    $smoke = Start-Process -FilePath $Executable -ArgumentList @('--smoke-test',('"' + $smokePath + '"')) -WindowStyle Hidden -PassThru
    $lifecycleMemory = @()
    $deadline = [DateTime]::UtcNow.AddMinutes(5)
    while (-not $smoke.HasExited -and [DateTime]::UtcNow -lt $deadline) {
        $processRows = @(Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId)
        $ownedIds = [Collections.Generic.HashSet[int]]::new()
        [void]$ownedIds.Add($smoke.Id)
        do {
            $changed = $false
            foreach ($row in $processRows) { if ($ownedIds.Contains([int]$row.ParentProcessId) -and $ownedIds.Add([int]$row.ProcessId)) { $changed = $true } }
        } while ($changed)
        $ownedProcesses = @(Get-Process -Id @($ownedIds) -ErrorAction SilentlyContinue)
        if (-not $ownedProcesses.Count) { continue }
        $lifecycleMemory += [pscustomobject]@{ time=[DateTime]::UtcNow.ToString('o'); count=$ownedProcesses.Count; workingSetMiB=($ownedProcesses | Measure-Object WorkingSet64 -Sum).Sum/1MB; privateMiB=($ownedProcesses | Measure-Object PrivateMemorySize64 -Sum).Sum/1MB }
        Start-Sleep -Milliseconds 500
    }
    $lifecycleMemory | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath (Join-Path $reportPath 'tauri-lifecycle-memory.json') -Encoding utf8
    if (-not $smoke.HasExited) { Stop-Process -Id $smoke.Id -Force; throw 'Window lifecycle validation timed out' }
    $result = Get-Content -LiteralPath $smokePath -Raw | ConvertFrom-Json
    if (-not $result.ok) { throw ('Window lifecycle validation failed: ' + $result.message) }
    Write-Output ('Validated ' + $Trials + ' startup trials and ' + $result.cycles.Count + ' window cycles')
} finally { $env:SNAPTRANS_DATA_DIR = $previousData }
