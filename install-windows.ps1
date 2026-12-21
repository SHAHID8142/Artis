# Install Artis CEP Extension & Native Align Scripts on Windows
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

# Install 9 native Artis Align scripts into all installed Illustrator Presets\*\Scripts folders
$srcScripts = Join-Path $sourceDir "scripts\Artis Align"
if (Test-Path $srcScripts) {
    $aiRoots = Get-ChildItem -Path (Join-Path $env:ProgramFiles "Adobe") -Filter "Adobe Illustrator*" -Directory -ErrorAction SilentlyContinue
    foreach ($ai in $aiRoots) {
        $presets = Join-Path $ai.FullName "Presets"
        if (Test-Path $presets) {
            $locales = Get-ChildItem -Path $presets -Directory -ErrorAction SilentlyContinue
            foreach ($loc in $locales) {
                $scriptsDir = Join-Path $loc.FullName "Scripts"
                if (Test-Path $scriptsDir) {
                    $destAlign = Join-Path $scriptsDir "Artis Align"
                    New-Item -ItemType Directory -Path $destAlign -Force | Out-Null
                    Copy-Item -Path (Join-Path $srcScripts "*.jsx") -Destination $destAlign -Force
                    Write-Host "Installed Align scripts to: $destAlign" -ForegroundColor Cyan
                }
            }
        }
    }
}

# Copy Artis_Align.aia to Desktop and extension folder
$aiaSrc = Join-Path $sourceDir "scripts\Artis_Align.aia"
if (Test-Path $aiaSrc) {
    Copy-Item -Path $aiaSrc -Destination (Join-Path $targetDir "Artis_Align.aia") -Force
    $desktop = [Environment]::GetFolderPath("Desktop")
    if (Test-Path $desktop) {
        Copy-Item -Path $aiaSrc -Destination (Join-Path $desktop "Artis_Align.aia") -Force
    }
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
Write-Host "Action Set copied to Desktop\Artis_Align.aia (load once via Window > Actions > Load Actions)." -ForegroundColor Yellow
Write-Host "Restart Adobe Illustrator and open Window > Extensions (legacy) > Artis (or Window > Extensions > Artis)."
