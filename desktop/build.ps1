$ErrorActionPreference = 'Stop'
$desktopRoot = $PSScriptRoot
$projectRoot = Split-Path -Parent $desktopRoot
$devPython = Join-Path $projectRoot '.venv/Scripts/python.exe'
$cargoExe = Join-Path $env:USERPROFILE '.cargo/bin/cargo.exe'
if (!(Test-Path -LiteralPath $cargoExe)) { $cargoExe = (Get-Command cargo).Source }
$output = Join-Path $projectRoot 'release'
$build = Join-Path $desktopRoot '.build'
New-Item -ItemType Directory -Force -Path $output,$build | Out-Null

& $devPython (Join-Path $desktopRoot 'adapt_engine.py')
if ($LASTEXITCODE -ne 0) { throw 'Engine adaptation failed.' }

& $devPython -m PyInstaller --onefile --noconfirm --collect-all psycopg_binary --collect-all playwright --name groups-worker --distpath $output --workpath $build --specpath $build --paths (Join-Path $projectRoot 'engine') (Join-Path $desktopRoot 'worker.py')
if ($LASTEXITCODE -ne 0) { throw 'Python worker build failed.' }

& $cargoExe build --release --locked --features custom-protocol --manifest-path (Join-Path $desktopRoot 'src-tauri/Cargo.toml')
if ($LASTEXITCODE -ne 0) { throw 'Tauri build failed.' }

Copy-Item -LiteralPath (Join-Path $desktopRoot 'src-tauri/target/release/groups.exe') -Destination (Join-Path $output 'Groups.exe') -Force
Copy-Item -LiteralPath (Join-Path $projectRoot 'engine/LICENSE') -Destination (Join-Path $output 'LICENSE-engine.txt') -Force
