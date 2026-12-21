# Single-command pull + install/update for Artis on Windows
$ErrorActionPreference = "Stop"

$repoUrl = "https://github.com/SHAHID8142/Artis.git"
$scriptPath = $MyInvocation.MyCommand.Path
$scriptDir = if ($scriptPath) { Split-Path -Parent $scriptPath } else { $null }

if ($scriptDir -and (Test-Path (Join-Path $scriptDir ".git"))) {
    $repoDir = $scriptDir
} elseif (Test-Path (Join-Path (Get-Location) ".git")) {
    $repoDir = (Get-Location).Path
} else {
    $repoDir = Join-Path $HOME "Artis"
}

if (Test-Path (Join-Path $repoDir ".git")) {
    Write-Host "Updating Artis in $repoDir..."
    git -C $repoDir pull --ff-only
} else {
    Write-Host "Cloning Artis into $repoDir..."
    git clone $repoUrl $repoDir
}

$installer = Join-Path $repoDir "install-windows.ps1"
& powershell -ExecutionPolicy Bypass -File $installer
