<#
  Proves a backup can be restored (catalogue M19.2): restores it into a temporary database in the same PostgreSQL
  container, counts the rows of the main tables, compares them with the live database, then drops the copy.
  Nothing in the live database changes.

  Usage:  .\scripts\restore-check.ps1 [-File backups\synecc_<stamp>.dump]   (default: the newest backup)
#>
[CmdletBinding()]
param([string]$File, [string]$OutDir = "backups", [string]$Container = "synecc-dev-postgres-1", [string]$Database = "synecc")
$ErrorActionPreference = "Stop"
$envFile = Join-Path $PSScriptRoot "..\.env"
$user = (Get-Content $envFile | Where-Object { $_ -match '^POSTGRES_USER=' }) -replace '^POSTGRES_USER=', ''
if (-not $File) { $File = (Get-ChildItem $OutDir -Filter "synecc_*.dump" | Sort-Object Name -Descending | Select-Object -First 1).FullName }
if (-not $File -or -not (Test-Path $File)) { throw "No backup file found" }
$check = "synecc_restore_check"
docker cp $File "${Container}:/tmp/restore_check.dump" | Out-Null
docker exec $Container dropdb -U $user --if-exists $check
docker exec $Container createdb -U $user $check
docker exec $Container pg_restore -U $user -d $check --no-owner --exit-on-error /tmp/restore_check.dump
if ($LASTEXITCODE -ne 0) { throw "pg_restore failed" }
$sql = "SELECT 'customer', count(*) FROM synecc.customer UNION ALL SELECT 'ipam_subnet', count(*) FROM synecc.ipam_subnet UNION ALL SELECT 'dns_record', count(*) FROM synecc.dns_record UNION ALL SELECT 'audit_event', count(*) FROM synecc.audit_event ORDER BY 1"
$restored = docker exec $Container psql -U $user -d $check -At -c $sql
$live = docker exec $Container psql -U $user -d $Database -At -c $sql
docker exec $Container dropdb -U $user $check
docker exec $Container rm -f /tmp/restore_check.dump
Write-Output "Restored from $File"
Write-Output "table|restored|live"
for ($i = 0; $i -lt $restored.Count; $i++) { $a = $restored[$i].Split('|'); $b = $live[$i].Split('|'); Write-Output "$($a[0])|$($a[1])|$($b[1])" }
Write-Output "Restore check passed (the copy was dropped)."
