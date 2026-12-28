param([string[]]$Order=@('dx12','electron','vulkan','vulkan','electron','dx12'),[string]$Tag='stress',[switch]$Separate)
$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
New-Item -ItemType Directory -Force logs | Out-Null
$log="logs/$Tag"
$monitor=Start-Process nvidia-smi -ArgumentList '--query-gpu=timestamp,power.draw,clocks.gr,utilization.gpu,temperature.gpu --format=csv,noheader,nounits -lms 200' -RedirectStandardOutput "$log-gpu.csv" -WindowStyle Hidden -PassThru
try {
    $i=0
    foreach($mode in $Order){
        $i++
        $prefix="$log-$i-$mode"
        $exe='target/release/stress.exe'
        $flags=@("--$mode")
        if($mode -eq 'electron'){
            $exe='../node_modules/electron/dist/electron.exe'
            $flags=@('electron.cjs','--stress')
        }
        $expected=4
        if($Separate){$flags+='--separate';$expected=2}
        $p=Start-Process $exe -ArgumentList $flags -WorkingDirectory $PSScriptRoot -Environment @{ELECTRON_RUN_AS_NODE=$null} -WindowStyle Hidden -PassThru -RedirectStandardOutput "$prefix.txt" -RedirectStandardError "$prefix.err"
        if(!$p.WaitForExit(60000)){ $p.Kill($true); throw "$mode timeout" }
        $p.WaitForExit()
        Get-Content "$prefix.txt"
        if($p.ExitCode -or @(Select-String '^RESULT ' "$prefix.txt").Count -ne $expected){ Get-Content "$prefix.err" -Tail 12; throw "$mode failed" }
    }
    Start-Sleep -Milliseconds 500
} finally {
    if(!$monitor.HasExited){$monitor.Kill();$monitor.WaitForExit()}
}
