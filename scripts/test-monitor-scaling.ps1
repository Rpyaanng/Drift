# Windows PowerShell 7.4+, with Drift's three displays ordered left, primary, right.
param([string]$OutputDir = (Join-Path ([IO.Path]::GetTempPath()) "Drift-scaling-$([guid]::NewGuid())"),
      [switch]$Settled, [ValidateRange(1,3)][int[]]$Counts = @(1,2,3,3,2,1))
$ErrorActionPreference='Stop'
$root=(Resolve-Path "$PSScriptRoot/..").Path
$exe=(Resolve-Path "$root/node_modules/electron/dist/electron.exe").Path
$dir=(New-Item -ItemType Directory -Force $OutputDir).FullName
Write-Host "Results in $dir"
$seconds=if($Settled){30}else{15}
$clip=Join-Path $dir "scaling-$seconds.mp4"
if(!(Test-Path $clip)){
    ffmpeg -v error -f lavfi -i "testsrc2=s=1920x1080:r=60:d=$seconds" -c:v libx264 -preset veryfast -crf 22 $clip
    if($LASTEXITCODE){throw 'ffmpeg failed'}
}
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
    $decode=0.0
    $g=0.0
    $m=0.0
    foreach ($k in $engines.Keys) {if ($k -match $pattern -and $k -like '*engtype_3d') {$g+=$engines[$k].RawValue}
        if ($k -match $pattern -and $k -like '*engtype_videodecode') {$decode+=$engines[$k].RawValue}}
    foreach ($k in $mem.Keys) {if ($k -match $pattern) {$m+=$mem[$k].RawValue}}
    $nvPower=$null; $nvClock=$null
    try {
        $nv=(nvidia-smi --query-gpu=power.draw,clocks.current.graphics --format=csv,noheader,nounits 2>$null | Select-Object -First 1)
        if ($nv) {
            $parts=$nv -split ','
            if ($parts.Count -ge 2) { $nvPower=[double]$parts[0].Trim(); $nvClock=[double]$parts[1].Trim() }
        }
    } catch {}
    [pscustomobject]@{
        time=[datetime]::UtcNow
        cpu=($procs | Measure-Object CPU -Sum).Sum
        privateMiB=($procs | Measure-Object PrivateMemorySize64 -Sum).Sum/1MB
        dedicatedMiB=$m/1MB
        decode=$decode/1e7
        gpu=$g/1e7
        powerW=$nvPower
        gpuMhz=$nvClock
        count=$procs.Count
    }
}

$i=0
$rows=foreach($n in $Counts){
    $i++
    $run=(New-Item -ItemType Directory (Join-Path $dir "run$i")).FullName
    $profile=(New-Item -ItemType Directory "$run/profile").FullName
    $off=@(0,1,2 | Where-Object { $_ -notin (@(1,2,0)[0..($n-1)]) })
    @{settingsVersion=7;displaysOff=$off;video=@{foldersInit=$true;folders=@()}} | ConvertTo-Json -Depth 4 | Set-Content "$profile/settings.json"
    if(Get-Process electron -ErrorAction SilentlyContinue | Where-Object {$_.Path -eq $exe}){throw "Existing $exe would interfere"}
    $envs=@{ELECTRON_RUN_AS_NODE=$null; DRIFT_USERDATA=$profile; DRIFT_SHOTS=$run; DRIFT_RENDER_MODE='--scaling'
        DRIFT_MUTE='1'; DRIFT_HIDDEN='1'; DRIFT_PERF_CLIP=$clip; DRIFT_FAKE_DISPLAYS='0'
        DRIFT_SCALING_SETTLED=[string][int]$Settled.IsPresent
        DRIFT_TESTRENDERPERF=[string][DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()}
    $proc=Start-Process $exe -WorkingDirectory $root -ArgumentList '.' -Environment $envs -PassThru -RedirectStandardOutput "$run/out.txt" -RedirectStandardError "$run/err.txt"
    $metrics=@{}
    foreach($phase in 'silk','video'){
        $timer=[Diagnostics.Stopwatch]::StartNew()
        while(!(Test-Path "$run/$phase")){
            if($proc.HasExited -or $timer.Elapsed.TotalSeconds -gt 35){throw "Missing $phase in $run"}
            Start-Sleep -Milliseconds 60
        }
        $samples=foreach($j in 0..4){
            if($j){Start-Sleep -Milliseconds 1500}
            Measure-DriftSample electron $exe
        }
        $samples | Export-Csv "$run/$phase.csv" -NoTypeInformation
        $metrics[$phase]=$samples
    }
    if(!$proc.WaitForExit(12000)){throw 'Timeout'}
    $proc.WaitForExit()
    $r=((Get-Content "$run/out.txt" | Where-Object {$_ -match '^\[render-perf\]'}) -replace '^\[render-perf\] ','') | ConvertFrom-Json
    if(!$r.ok -or $r.scene.Count -ne $n -or $proc.ExitCode){throw "Invalid run $run"}
    foreach($phase in 'silk','video'){
        $s=$metrics[$phase]
        $dt=($s[-1].time-$s[0].time).TotalSeconds
        $row=[pscustomobject]@{
            run=$i; monitors=$n; workload=$phase
            cpuCorePct=[math]::Round(100*($s[-1].cpu-$s[0].cpu)/$dt,2)
            privateMiB=[math]::Round(($s | Measure-Object privateMiB -Average).Average,1)
            gpu3DPct=[math]::Round(100*($s[-1].gpu-$s[0].gpu)/$dt,2)
            decodePct=[math]::Round(100*($s[-1].decode-$s[0].decode)/$dt,2)
            powerW=if($null -ne $s[0].powerW){[math]::Round(($s | Measure-Object powerW -Average).Average,2)}else{$null}
            gpuMhz=if($null -ne $s[0].gpuMhz){[math]::Round(($s | Measure-Object gpuMhz -Average).Average,0)}else{$null}
            dedicatedMiB=[math]::Round(($s | Measure-Object dedicatedMiB -Average).Average,1)
            processes=$s[-1].count
            fps=if($phase -eq 'silk'){($r.scene.fps -join '/')}
            p95ms=if($phase -eq 'silk'){($r.scene.p95 -join '/')}
            frames=if($phase -eq 'video'){($r.mirror | Measure-Object frames -Sum).Sum}
            drops=if($phase -eq 'video'){($r.mirror | Measure-Object dropped -Sum).Sum}
        }
        $row | ConvertTo-Json -Compress | Write-Host
        $row
    }
    Start-Sleep -Milliseconds 500
}
$rows | Export-Csv "$dir/scaling-results.csv" -NoTypeInformation
