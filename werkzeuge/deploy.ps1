# Baut das Paket wie das Release (Frontend + Rust-Kern für HA OS) nach C:\Users\User\.cache\multisite\paket.
# Mit -Ziel (z. B. ein per Netzlaufwerk erreichbarer HA-Konfigurationsordner) wird es zusätzlich dorthin kopiert,
# sonst den Ordner paket\multisite_panel (oder die ZIP) per Web-Add-on nach
# /homeassistant/custom_components/multisite_panel/ hochladen.
# Aufruf: powershell -ExecutionPolicy Bypass -File .\werkzeuge\deploy.ps1 [-Ziel "\\homeassistant.local\config"]
param(
  [string]$Ziel = ''
)
$ErrorActionPreference = 'Stop'
$repo = Resolve-Path (Join-Path $PSScriptRoot '..')
$cache = 'C:\Users\User\.cache\multisite'
$venv = Join-Path $cache 'venv\Scripts'
$paket = Join-Path $cache 'paket'
$ordner = Join-Path $paket 'multisite_panel'
Set-Location $repo # hier liegt .cargo\config.toml mit dem Build-Ordner auf C:

Push-Location (Join-Path $repo 'frontend')
npm run build
if ($LASTEXITCODE) { throw 'Frontend-Build fehlgeschlagen' }
Pop-Location

if (Test-Path $paket) { Remove-Item -Recurse -Force $paket }
Copy-Item -Recurse (Join-Path $repo 'custom_components\multisite_panel') $ordner
Get-ChildItem $ordner -Recurse -Directory -Filter __pycache__ | Remove-Item -Recurse -Force

foreach ($z in @(@('x86_64-unknown-linux-musl', 'musllinux_x86_64'), @('aarch64-unknown-linux-musl', 'musllinux_aarch64'))) {
  $wheels = Join-Path $cache "wheels\$($z[1])"
  if (Test-Path $wheels) { Remove-Item -Recurse -Force $wheels }
  & (Join-Path $venv 'maturin.exe') build -q --release --strip -m (Join-Path $repo 'rust\py\Cargo.toml') --target $z[0] --zig -i 3.13 -o $wheels
  if ($LASTEXITCODE) { throw "Rust-Kern für $($z[1]) fehlgeschlagen" }
  $native = Join-Path $ordner "native\$($z[1])"
  New-Item -ItemType Directory -Force $native | Out-Null
  $whl = Get-ChildItem $wheels -Filter *.whl | Select-Object -First 1
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $zip = [System.IO.Compression.ZipFile]::OpenRead($whl.FullName)
  $so = $zip.Entries | Where-Object { $_.FullName -like 'multisite_core/*.so' } | Select-Object -First 1
  [System.IO.Compression.ZipFileExtensions]::ExtractToFile($so, (Join-Path $native 'multisite_core.abi3.so'), $true)
  $zip.Dispose()
}

# tar statt Compress-Archive: das schreibt \ in die Pfade, Linux macht daraus Dateinamen statt Ordner
& "$env:SystemRoot\System32\tar.exe" -a -c -f (Join-Path $paket 'multisite_panel.zip') -C $ordner (Get-ChildItem $ordner -Name)
if ($LASTEXITCODE) { throw 'ZIP fehlgeschlagen' }
$version = (Get-Content (Join-Path $ordner 'manifest.json') -Raw | ConvertFrom-Json).version
Write-Output "Paket $version liegt in $paket"

if ($Ziel) {
  $dest = Join-Path $Ziel 'custom_components\multisite_panel'
  if (-not (Test-Path $Ziel)) { throw "Ziel $Ziel ist nicht erreichbar." }
  New-Item -ItemType Directory -Force $dest | Out-Null
  Copy-Item (Join-Path $ordner '*') $dest -Recurse -Force
  Write-Output "Kopiert nach $dest. Home Assistant neu starten."
}
