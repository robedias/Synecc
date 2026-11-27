<#
  SyNECC database backup (catalogue M19.2). Dev and single-host installs: runs pg_dump inside the PostgreSQL container
  and keeps the newest -Keep files in -OutDir (git-ignored). Production backups belong to the hosting platform
  (managed snapshots or the same pg_dump on a schedule) once hosting is decided.

  Usage:  .\scripts\backup.ps1 [-OutDir backups] [-Keep 14] [-Container synecc-dev-postgres-1]
#>
[CmdletBinding()]
param([string]$OutDir = "backups", [int]$Keep = 14, [string]$Container = "synecc-dev-postgres-1", [string]$Database = "synecc")
$ErrorActionPreference = "Stop"
$envFile = Join-Path $PSScriptRoot "..\.env"
$user = (Get-Content $envFile | Where-Object { $_ -match '^POSTGRES_USER=' }) -replace '^POSTGRES_USER=', ''
if (-not $user) { throw "POSTGRES_USER not found in .env" }
New-Item -ItemType Directory -Force $OutDir | Out-Null
$stamp = Get-Date -Format "yyyyMMdd_HHmmss"
$file = Join-Path $OutDir "synecc_$stamp.dump"
# Custom format (-Fc): compressed, restorable table by table with pg_restore.
docker exec $Container pg_dump -U $user -d $Database -Fc -f "/tmp/synecc_$stamp.dump"
if ($LASTEXITCODE -ne 0) { throw "pg_dump failed" }
docker cp "${Container}:/tmp/synecc_$stamp.dump" $file | Out-Null
docker exec $Container rm -f "/tmp/synecc_$stamp.dump"
$size = [math]::Round((Get-Item $file).Length / 1MB, 1)
Get-ChildItem $OutDir -Filter "synecc_*.dump" | Sort-Object Name -Descending | Select-Object -Skip $Keep | Remove-Item -Force
Write-Output "Backup written: $file ($size MB). Keeping the newest $Keep."
