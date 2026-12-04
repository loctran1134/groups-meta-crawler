[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [string]$PostgresBin,
    [ValidateRange(1024, 65535)]
    [int]$Port = 55437
)

$ErrorActionPreference = 'Stop'
$bin = (Resolve-Path -LiteralPath $PostgresBin).Path
$local = Join-Path $env:LOCALAPPDATA 'com.seafarm.groups'
$data = Join-Path $local 'postgres'
$config = Join-Path $local 'postgres.conf'
$pass = Join-Path $local 'pgpass.conf'
$init = Join-Path $local 'postgres-init.tmp'

if ((Test-Path -LiteralPath $config) -or (Test-Path -LiteralPath $data)) {
    throw 'Groups already has a PostgreSQL configuration or data directory.'
}
if (!(Test-Path -LiteralPath (Join-Path $bin 'pg_ctl.exe'))) {
    throw 'PostgresBin must point to the PostgreSQL bin directory.'
}
$socket = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, $Port)
try { $socket.Start() } finally { $socket.Stop() }
New-Item -ItemType Directory -Force -Path $local | Out-Null

$adminSecret = [Guid]::NewGuid().ToString('N') + [Guid]::NewGuid().ToString('N')
$appSecret = [Guid]::NewGuid().ToString('N') + [Guid]::NewGuid().ToString('N')
[IO.File]::WriteAllText($init, $adminSecret)
try {
    & "$bin/initdb.exe" -D $data -U postgres --auth=scram-sha-256 --encoding=UTF8 --locale=C --pwfile=$init
    if ($LASTEXITCODE -ne 0) { throw 'PostgreSQL initdb failed.' }
} finally {
    Remove-Item -LiteralPath $init
}

Add-Content -LiteralPath "$data/postgresql.conf" -Value @(
    "listen_addresses = '127.0.0.1'"
    "port = $Port"
    'max_connections = 12'
    'shared_buffers = 32MB'
    'max_wal_size = 128MB'
    'min_wal_size = 32MB'
    "default_toast_compression = 'pglz'"
)

$log = Join-Path $local 'postgres.log'
& "$bin/pg_ctl.exe" -D $data -l $log -w start
if ($LASTEXITCODE -ne 0) { throw 'PostgreSQL failed to start.' }

$oldPass = $env:PGPASSFILE
try {
    [IO.File]::WriteAllText($init, "127.0.0.1:${Port}:postgres:postgres:$adminSecret`n")
    $env:PGPASSFILE = $init
    @"
SET log_statement = 'none';
CREATE ROLE groups_app LOGIN PASSWORD '$appSecret';
CREATE DATABASE groups_app OWNER groups_app;
"@ | & "$bin/psql.exe" -X -w -h 127.0.0.1 -p $Port -U postgres -d postgres -v ON_ERROR_STOP=1 -f -
    if ($LASTEXITCODE -ne 0) { throw 'Could not create the Groups database.' }
} finally {
    $env:PGPASSFILE = $oldPass
    Remove-Item -LiteralPath $init
}

[IO.File]::WriteAllText($pass, "127.0.0.1:${Port}:groups_app:groups_app:$appSecret`n")
$passPath = $pass.Replace('\', '/').Replace("'", "\'")
[IO.File]::WriteAllText($config, "host=127.0.0.1 port=$Port dbname=groups_app user=groups_app passfile='$passPath'")
[IO.File]::WriteAllText((Join-Path $local 'postgres-bin.conf'), $bin)
Write-Output "PostgreSQL for Groups is available on 127.0.0.1:$Port."
