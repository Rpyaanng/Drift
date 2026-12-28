param([string[]]$Tags=@('stress'), [string]$Output='stress-results.csv')
$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
$rows=foreach($tag in $Tags){
    $samples=foreach($line in Get-Content "logs/$tag-gpu.csv"){
        $parts=$line -split ', '
        if($parts.Count -ne 5){continue}
        $time=[DateTimeOffset]::ParseExact($parts[0],'yyyy/MM/dd HH:mm:ss.fff',[cultureinfo]::InvariantCulture)
        [pscustomobject]@{ms=$time.ToUnixTimeMilliseconds(); power=[double]$parts[1]; clock=[double]$parts[2]; busy=[double]$parts[3]; temp=[double]$parts[4]}
    }
    foreach($file in Get-ChildItem "logs/$tag-*-*.txt"){
        $mode=$file.BaseName.Split('-')[-1]
        foreach($line in Get-Content $file){
            if($line -notmatch '^RESULT (\S+) (\d+) (\d+) (\d+) ([\d.]+) ([\d.]+) (\[.*\])'){continue}
            $low=[long]$Matches[2]
            $high=[long]$Matches[3]
            $s=@($samples | Where-Object {$_.ms -ge $low -and $_.ms -lt $high})
            if($s.Count -lt 15){throw "Insufficient telemetry for $line"}
            $rate=[double]$Matches[4]/[double]$Matches[5]
            $power=($s | Measure-Object power -Average).Average
            [pscustomobject]@{
                run=$file.BaseName; backend=$mode; test=$Matches[1]; draws=[int]$Matches[4]
                elapsedSec=[double]$Matches[5]; drawsPerSec=[math]::Round($rate,2)
                batchP95ms=[double]$Matches[6]; pixel=$Matches[7].Replace(' ','')
                boardW=[math]::Round($power,2); mJperDraw=[math]::Round(1000*$power/$rate,3)
                clockMHz=[math]::Round(($s | Measure-Object clock -Average).Average)
                busyPct=[math]::Round(($s | Measure-Object busy -Average).Average,1)
                maxC=($s | Measure-Object temp -Maximum).Maximum; samples=$s.Count
            }
        }
    }
}
$rows | Export-Csv -NoTypeInformation $Output
$rows | Format-Table backend,test,drawsPerSec,batchP95ms,boardW,clockMHz,busyPct,samples
