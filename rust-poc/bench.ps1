param([ValidateRange(1,20)][int]$Rounds=1,[switch]$VulkanOnly)
$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
New-Item -ItemType Directory -Force logs | Out-Null
$gpu=[Diagnostics.PerformanceCounterCategory]::new('GPU Engine')
$vram=[Diagnostics.PerformanceCounterCategory]::new('GPU Process Memory')
$null=$gpu.ReadCategory()
$null=$vram.ReadCategory()
function Measure-DriftSample($name,$exe) {
    $procs=@(Get-Process -Name $name -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe })
    if (!$procs.Count) {throw "No $name processes"}
    $pattern='^pid_('+($procs.Id -join '|')+')_'
    $engines=$gpu.ReadCategory()['running time']
    $mem=$vram.ReadCategory()['dedicated usage']
    $g=0.0
    $m=0.0
    foreach ($k in $engines.Keys) {if ($k -match $pattern -and $k -like '*engtype_3d') {$g+=$engines[$k].RawValue}}
    foreach ($k in $mem.Keys) {if ($k -match $pattern) {$m+=$mem[$k].RawValue}}
    [pscustomobject]@{
        time=[datetime]::UtcNow
        cpu=($procs | Measure-Object CPU -Sum).Sum
        privateMiB=($procs | Measure-Object PrivateMemorySize64 -Sum).Sum/1MB
        dedicatedMiB=$m/1MB
        gpu=$g/1e7
        count=$procs.Count
    }
}
$results=foreach($round in 1..$Rounds){
    $cases=@('electron','native','cef','mirror')
    if($VulkanOnly){$cases=@("vulkan")}
    if($round%2 -eq 0){[array]::Reverse($cases)}
    foreach($case in $cases){
        $exe=(Resolve-Path target/release/drift-poc.exe).Path
        $flags=@('--bench')
        if($case -eq "vulkan"){$flags+="--vulkan"}
        if($case -in 'cef','mirror'){$flags+='--browser'}
        if($case -eq 'mirror'){$flags+='--mirror'}
        if($case -eq 'electron'){
            $exe=(Resolve-Path ../node_modules/electron/dist/electron.exe).Path
            $flags=@('electron.cjs')
        }
        $name=[IO.Path]::GetFileNameWithoutExtension($exe)
        if(Get-Process -Name $name -ErrorAction SilentlyContinue | Where-Object {$_.Path -eq $exe}){throw "Close the existing $exe before measuring"}
        $log="logs/$case-$round"
        $proc=Start-Process -Environment @{ELECTRON_RUN_AS_NODE=$null} $exe -ArgumentList $flags -RedirectStandardOutput "$log.txt" -RedirectStandardError "$log.err" -PassThru -WorkingDirectory $PSScriptRoot
        Start-Sleep -Seconds 4
        $samples=foreach($i in 0..4){
            if($i){Start-Sleep -Milliseconds 1500}
            Measure-DriftSample $name $exe
        }
        if(!$proc.WaitForExit(20000)){throw "$case timeout"}
        $proc.WaitForExit()
        $samples | Export-Csv "$log.csv" -NoTypeInformation
        $duration=($samples[-1].time-$samples[0].time).TotalSeconds
        $line=(Get-Content "$log.txt" | Where-Object {$_ -match 'frames='}) -join ''
        if($proc.ExitCode -ne 0 -or $line -notmatch 'fps=([\d.]+) p95_ms=([\d.]+)'){throw "Failed $case. Check $log.txt and $log.err"}
        $row=[pscustomobject]@{
            mode=$case; round=$round; fps=[double]$Matches[1]; p95ms=[double]$Matches[2]
            cpuCorePct=[math]::Round(100*($samples[-1].cpu-$samples[0].cpu)/$duration,2)
            privateMiB=[math]::Round(($samples | Measure-Object privateMiB -Average).Average,1)
            gpu3DPct=[math]::Round(100*($samples[-1].gpu-$samples[0].gpu)/$duration,2)
            dedicatedMiB=[math]::Round(($samples | Measure-Object dedicatedMiB -Average).Average,1)
            processes=$samples[-1].count
        }
        $row | Format-Table | Out-String | Write-Host
        $row
    }
}
$out=if($VulkanOnly){"logs/vulkan.csv"}else{"logs/results.csv"}
$results | Export-Csv $out -NoTypeInformation
