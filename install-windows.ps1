# Install Artis CEP Extension on Windows
$ErrorActionPreference = "Stop"

$sourceDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$cepRoot = Join-Path $env:APPDATA "Adobe\CEP\extensions"
$targetDir = Join-Path $cepRoot "Artis"

if (-not (Test-Path $cepRoot)) {
    New-Item -ItemType Directory -Path $cepRoot -Force | Out-Null
}

if (Test-Path $targetDir) {
    Remove-Item -Path $targetDir -Recurse -Force
}

New-Item -ItemType Directory -Path $targetDir -Force | Out-Null
Copy-Item -Path (Join-Path $sourceDir "CSXS") -Destination $targetDir -Recurse -Force
Copy-Item -Path (Join-Path $sourceDir "client") -Destination $targetDir -Recurse -Force
Copy-Item -Path (Join-Path $sourceDir "host") -Destination $targetDir -Recurse -Force
if (Test-Path (Join-Path $sourceDir ".debug")) {
    Copy-Item -Path (Join-Path $sourceDir ".debug") -Destination $targetDir -Force
}

# Enable PlayerDebugMode across CSXS 5 through 12 so unsigned extensions load in any Illustrator CC version
5..12 | ForEach-Object {
    $regPath = "HKCU:\Software\Adobe\CSXS.$_"
    if (-not (Test-Path $regPath)) {
        New-Item -Path $regPath -Force | Out-Null
    }
    New-ItemProperty -Path $regPath -Name "PlayerDebugMode" -Value "1" -PropertyType String -Force | Out-Null
}

Write-Host "Installed Artis to: $targetDir" -ForegroundColor Green
Write-Host "Restart Adobe Illustrator and open Window > Extensions (legacy) > Artis (or Window > Extensions > Artis)."
