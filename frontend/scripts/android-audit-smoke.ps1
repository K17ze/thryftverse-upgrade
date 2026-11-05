param(
  [Parameter(Mandatory = $true)]
  [string]$ApkPath,
  [string]$DeviceSerial = 'emulator-5554',
  [string]$PackageName = 'com.thryftverse.app',
  [string]$EvidencePath = '',
  [int]$SettleSeconds = 12,
  [string[]]$TapSequence = @(),
  [string[]]$DeepLinkPaths = @(),
  [switch]$NoScreenshots
)

$ErrorActionPreference = 'Stop'
$adb = Join-Path $env:LOCALAPPDATA 'Android\Sdk\platform-tools\adb.exe'
if (-not (Test-Path -LiteralPath $adb)) {
  throw "Android platform-tools adb.exe was not found at $adb"
}
if (-not (Test-Path -LiteralPath $ApkPath)) {
  throw "APK does not exist: $ApkPath"
}
if ([string]::IsNullOrWhiteSpace($EvidencePath)) {
  $EvidencePath = Join-Path $PSScriptRoot '..\..\docs\audits\2026-10-29-feature-parity\implementation\android-smoke'
}
$EvidencePath = [System.IO.Path]::GetFullPath($EvidencePath)
New-Item -ItemType Directory -Force -Path $EvidencePath | Out-Null

function Invoke-DeviceAdb {
  param([Parameter(ValueFromRemainingArguments = $true)][string[]]$Arguments)
  $output = & $adb -s $DeviceSerial @Arguments 2>&1
  $exitCode = $LASTEXITCODE
  if ($exitCode -ne 0) {
    throw "adb -s $DeviceSerial $($Arguments -join ' ') failed ($exitCode): $($output -join "`n")"
  }
  return ($output -join "`n")
}

$devices = & $adb devices -l 2>&1
if ($LASTEXITCODE -ne 0) { throw "adb devices failed: $($devices -join "`n")" }
$deviceLine = @($devices | Where-Object { $_ -match "^$([regex]::Escape($DeviceSerial))\s+device\b" })
if ($deviceLine.Count -ne 1) {
  throw "Expected exactly the authorized emulator '$DeviceSerial' in device state 'device'. Found: $($devices -join '; ')"
}

$bootComplete = (Invoke-DeviceAdb shell getprop sys.boot_completed).Trim()
if ($bootComplete -ne '1') { throw "Emulator $DeviceSerial is not fully booted (sys.boot_completed=$bootComplete)." }

$timestamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$apkName = [System.IO.Path]::GetFileName($ApkPath)
$apkHash = (Get-FileHash -LiteralPath $ApkPath -Algorithm SHA256).Hash.ToLowerInvariant()
$runPrefix = "android-$timestamp"
$summaryPath = Join-Path $EvidencePath "$runPrefix-summary.json"
$consolePath = Join-Path $EvidencePath "$runPrefix-console.txt"
Start-Transcript -LiteralPath $consolePath -Force | Out-Null
try {
  "Device: $DeviceSerial"
  "APK: $ApkPath"
  "APK SHA-256: $apkHash"
  "Install: adb install -r (preserves installed app data; this script never uninstalls or clears data)"
  Invoke-DeviceAdb install '-r' $ApkPath

  "Launch: $PackageName via launcher intent"
  Invoke-DeviceAdb shell monkey '-p' $PackageName '-c' 'android.intent.category.LAUNCHER' '1'
  Start-Sleep -Seconds $SettleSeconds

  $captures = [System.Collections.Generic.List[object]]::new()
  $captureStep = {
    param([string]$Label, [string]$DeepLink = '')
    $stepNumber = $captures.Count + 1
    $safeLabel = ($Label -replace '[^A-Za-z0-9_-]', '-')
    $stem = "$runPrefix-$('{0:D2}' -f $stepNumber)-$safeLabel"
    $remoteXml = "/sdcard/$stem.xml"
    $screenshot = $null
    if (-not $NoScreenshots) {
      $remotePng = "/sdcard/$stem.png"
      Invoke-DeviceAdb shell screencap '-p' $remotePng | Out-Null
      Invoke-DeviceAdb pull $remotePng (Join-Path $EvidencePath "$stem.png") | Out-Null
      $screenshot = "$stem.png"
    }
    Invoke-DeviceAdb shell uiautomator dump $remoteXml | Out-Null
    Invoke-DeviceAdb pull $remoteXml (Join-Path $EvidencePath "$stem.xml") | Out-Null
    $activity = Invoke-DeviceAdb shell dumpsys activity activities
    $activityMatch = ($activity -split "`n" | Select-String 'mResumedActivity|topResumedActivity' | Select-Object -First 1).Line.Trim()
    $captures.Add([pscustomobject]@{ step = $Label; deepLink = $DeepLink; screenshot = $screenshot; uiDump = "$stem.xml"; resumedActivity = $activityMatch })
  }

  & $captureStep 'launch'
  foreach ($tap in $TapSequence) {
    if ($tap -notmatch '^(?<x>\d+),(?<y>\d+)(:(?<label>.+))?$') {
      throw "TapSequence entry '$tap' must use x,y or x,y:label (based on observed emulator UI)."
    }
    $label = if ($Matches.label) { $Matches.label } else { "tap-$($Matches.x)-$($Matches.y)" }
    Invoke-DeviceAdb shell input tap $Matches.x $Matches.y | Out-Null
    Start-Sleep -Seconds 2
    & $captureStep $label
  }

  foreach ($deepLink in $DeepLinkPaths) {
    if ($deepLink -notmatch '^(?<path>[A-Za-z0-9_/-]+)(\|(?<label>[A-Za-z0-9_-]+))?$') {
      throw "DeepLinkPaths entry '$deepLink' must use path or path|label (scheme is added by the harness)."
    }
    $routePath = $Matches.path
    $label = if ($Matches.label) { $Matches.label } else { $routePath -replace '/', '-' }
    $uri = "thryftverse://$routePath"
    Invoke-DeviceAdb shell am start '-W' '-a' 'android.intent.action.VIEW' '-d' $uri | Out-Null
    Start-Sleep -Seconds 5
    & $captureStep "route-$label" $uri
  }

  $logcatPath = Join-Path $EvidencePath "$runPrefix-errors-logcat.txt"
  Invoke-DeviceAdb logcat '-d' '-t' '1200' '-v' 'time' 'ReactNativeJS:E' 'AndroidRuntime:E' 'Expo:E' '*:S' |
    Set-Content -LiteralPath $logcatPath -Encoding utf8
  $summary = [pscustomobject]@{
    runId = $runPrefix
    capturedAt = (Get-Date).ToString('o')
    device = $DeviceSerial
    package = $PackageName
    apk = $apkName
    apkSha256 = $apkHash
    installMode = 'adb install -r'
    appDataCleared = $false
    metroRequired = $false
    apiAvailability = 'Not asserted by this smoke harness; verify separately.'
    captures = @($captures)
    errorLog = [System.IO.Path]::GetFileName($logcatPath)
  }
  $summary | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $summaryPath -Encoding utf8
  "Evidence: $EvidencePath"
  "Summary: $summaryPath"
}
finally {
  Stop-Transcript | Out-Null
}
