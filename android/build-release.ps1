# Builds the release APK and signs it with the app's own key (kept outside the project, never in git).
#   powershell -ExecutionPolicy Bypass -File android\build-release.ps1
# Up to 0.7.1 the app was signed with the debug key. The lineage file proves to Android 9+ that the new key
# follows the old one, and older phones still get the old signature, so everybody can update without uninstalling.
$ErrorActionPreference = 'Stop'
$keys = 'D:\AndroidBuild\keys'
$env:JAVA_HOME = 'D:\AndroidBuild\jdk17'
$env:TEMP = 'D:\AndroidBuild\tmp'
$env:TMP = 'D:\AndroidBuild\tmp'
Set-Location $PSScriptRoot
cmd /c ".\gradlew.bat assembleRelease --no-daemon 2>&1" | Select-Object -Last 15
if ($LASTEXITCODE -ne 0) { exit 1 }

$out = Join-Path $PSScriptRoot 'app\build\outputs\apk\release'
$version = (Get-Content "$out\output-metadata.json" -Raw | ConvertFrom-Json).elements[0].versionName
$apk = "$out\NEXORA-Live-$version.apk"
$signer = (Get-ChildItem 'D:\AndroidBuild\sdk\build-tools' -Directory | Sort-Object Name | Select-Object -Last 1).FullName + '\apksigner.bat'
$p = @{}
Get-Content "$keys\nexora-live-signing.properties" | ForEach-Object { $k, $v = $_ -split '=', 2; if ($k) { $p[$k] = $v } }
$env:NXL_OLD = 'android'
$env:NXL_NEW = $p.storePassword
& $signer sign --out $apk --lineage "$keys\nexora-live-lineage.bin" --rotation-min-sdk-version 28 `
  --ks "$keys\debug.keystore.backup" --ks-key-alias androiddebugkey --ks-pass env:NXL_OLD `
  --next-signer --ks $p.storeFile --ks-key-alias $p.keyAlias --ks-pass env:NXL_NEW "$out\app-release.apk"
$ok = $LASTEXITCODE -eq 0
$env:NXL_NEW = $null
if (-not $ok) { exit 1 }
& $signer verify --verbose --print-certs $apk
Write-Output $apk
