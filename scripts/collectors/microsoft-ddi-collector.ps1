<#
  SyNECC Microsoft DDI collector (catalogue M04.3, read-only).

  Runs on a Windows host in the customer network with the DhcpServer and DnsServer RSAT modules (and IpamServer
  when IPAM is deployed), under an account with read-only rights (DHCP Users, DnsAdmins read, IPAM Users).
  It ONLY calls Get-* cmdlets and writes tab-separated files in the same format as the IPAM export the SyNECC
  importer reads (IPAM_<Kind>_<yyyyMMdd_HHmmss>.csv). Copy the output folder to the SyNECC drop folder, or let
  the SyNECC worker read it from a share. Nothing is ever changed on the DHCP, DNS or IPAM servers.

  Usage:
    .\microsoft-ddi-collector.ps1 -DhcpServers dhcp01,dhcp02 -DnsServers dns01 -OutDir C:\SyNECC\export [-IncludeIpam]
#>
[CmdletBinding()]
param(
  [string[]]$DhcpServers = @(),
  [string[]]$DnsServers = @(),
  [Parameter(Mandatory = $true)][string]$OutDir,
  [switch]$IncludeIpam
)
$ErrorActionPreference = "Stop"
$stamp = Get-Date -Format "yyyyMMdd_HHmmss"
$folder = Join-Path $OutDir "IPAM_Export_$stamp"
New-Item -ItemType Directory -Force $folder | Out-Null
$log = New-Object System.Collections.Generic.List[string]

function Write-Export([string]$Kind, $Rows, [string[]]$Columns) {
  $path = Join-Path $folder "IPAM_${Kind}_$stamp.csv"
  $lines = New-Object System.Collections.Generic.List[string]
  $lines.Add((($Columns | ForEach-Object { '"' + $_ + '"' }) -join "`t"))
  foreach ($r in $Rows) {
    $lines.Add((($Columns | ForEach-Object { $v = $r.$_; if ($null -eq $v) { $v = "" }; '"' + ([string]$v).Replace('"', '""') + '"' }) -join "`t"))
  }
  [IO.File]::WriteAllLines($path, $lines, (New-Object Text.UTF8Encoding $false))
  $log.Add("$Kind`t$($lines.Count - 1) rows")
}

function Try-Collect([string]$What, [scriptblock]$Block) {
  try { & $Block } catch { $log.Add("ERROR`t$What`t$($_.Exception.Message)") }
}

# ---------- DHCP (read-only) ----------
$scopes = @(); $exclusions = @(); $reservations = @(); $options = @(); $leases = @(); $failovers = @()
function Add-Options($Values, [string]$Server, [string]$Level, [string]$ScopeId, [string]$Mask, [string]$ReservedIP) {
  foreach ($o in $Values) {
    $script:options += [pscustomobject]@{ ServerName = $Server; Level = $Level; ScopeId = $ScopeId; SubnetMask = $Mask; ReservedIP = $ReservedIP; OptionId = $o.OptionId; Name = $o.Name
      Value = (@($o.Value) -join ", "); VendorClass = $o.VendorClass; UserClass = $o.UserClass }
  }
}
foreach ($s in $DhcpServers) {
  Try-Collect "Failover on $s" {
    foreach ($f in Get-DhcpServerv4Failover -ComputerName $s) {
      $failovers += [pscustomobject]@{ ServerName = $s; Name = $f.Name; PartnerServer = $f.PartnerServer; Mode = $f.Mode; State = $f.State; ScopeIds = (@($f.ScopeId) -join ",") }
    }
  }
  Try-Collect "Server options on $s" { Add-Options (Get-DhcpServerv4OptionValue -ComputerName $s -All) $s "server" "" "" "" }
  Try-Collect "DHCP scopes on $s" {
    foreach ($sc in Get-DhcpServerv4Scope -ComputerName $s) {
      $scopes += [pscustomobject]@{ ScopeId = $sc.ScopeId; Name = $sc.Name; StartIPAddress = $sc.StartRange; EndIPAddress = $sc.EndRange; SubnetMask = $sc.SubnetMask; State = $sc.State; ServerName = $s; Description = $sc.Description; LeaseDuration = $sc.LeaseDuration; AddressFamily = "IPv4" }
      Try-Collect "Exclusions $($sc.ScopeId) on $s" {
        foreach ($ex in Get-DhcpServerv4ExclusionRange -ComputerName $s -ScopeId $sc.ScopeId) {
          $exclusions += [pscustomobject]@{ DHCP_Server = $s; ScopeId = $sc.ScopeId; ScopeName = $sc.Name; ExclusionStartIP = $ex.StartRange; ExclusionEndIP = $ex.EndRange }
        }
      }
      Try-Collect "Reservations $($sc.ScopeId) on $s" {
        foreach ($rv in Get-DhcpServerv4Reservation -ComputerName $s -ScopeId $sc.ScopeId) {
          $reservations += [pscustomobject]@{ ServerName = $s; ScopeId = $sc.ScopeId; ScopeName = $sc.Name; IPAddress = $rv.IPAddress; ClientId = $rv.ClientId; Name = $rv.Name; Type = $rv.Type; Description = $rv.Description }
          Try-Collect "Options of reservation $($rv.IPAddress) on $s" { Add-Options (Get-DhcpServerv4OptionValue -ComputerName $s -ReservedIP $rv.IPAddress) $s "fixed" "$($sc.ScopeId)" "$($sc.SubnetMask)" "$($rv.IPAddress)" }
        }
      }
      Try-Collect "Options of scope $($sc.ScopeId) on $s" { Add-Options (Get-DhcpServerv4OptionValue -ComputerName $s -ScopeId $sc.ScopeId -All) $s "network" "$($sc.ScopeId)" "$($sc.SubnetMask)" "" }
      Try-Collect "Leases $($sc.ScopeId) on $s" {
        foreach ($l in Get-DhcpServerv4Lease -ComputerName $s -ScopeId $sc.ScopeId) {
          $leases += [pscustomobject]@{ ServerName = $s; ScopeId = $sc.ScopeId; IPAddress = $l.IPAddress; ClientId = $l.ClientId; HostName = $l.HostName; AddressState = $l.AddressState
            LeaseExpiryTime = $(if ($l.LeaseExpiryTime) { $l.LeaseExpiryTime.ToUniversalTime().ToString("o") } else { "" }) }
        }
      }
    }
  }
}
Write-Export "DhcpScopes_Enhanced" $scopes @("ScopeId", "Name", "StartIPAddress", "EndIPAddress", "SubnetMask", "State", "ServerName", "Description", "LeaseDuration", "AddressFamily")
Write-Export "DhcpExclusionRanges_Optimized" $exclusions @("DHCP_Server", "ScopeId", "ScopeName", "ExclusionStartIP", "ExclusionEndIP")
Write-Export "DhcpReservationsV4_Optimized" $reservations @("ServerName", "ScopeId", "ScopeName", "IPAddress", "ClientId", "Name", "Type", "Description")
Write-Export "DhcpOptionValues" $options @("ServerName", "Level", "ScopeId", "SubnetMask", "ReservedIP", "OptionId", "Name", "Value", "VendorClass", "UserClass")
Write-Export "DhcpFailover" $failovers @("ServerName", "Name", "PartnerServer", "Mode", "State", "ScopeIds")
Write-Export "DhcpLeasesV4" $leases @("ServerName", "ScopeId", "IPAddress", "ClientId", "HostName", "AddressState", "LeaseExpiryTime")

# ---------- DNS (read-only) ----------
$fwd = @(); $rev = @(); $records = @()
foreach ($d in $DnsServers) {
  Try-Collect "DNS zones on $d" {
    foreach ($z in Get-DnsServerZone -ComputerName $d) {
      if ($z.IsAutoCreated) { continue }
      $aging = $null; Try-Collect "Aging of $($z.ZoneName) on $d" { $aging = Get-DnsServerZoneAging -ComputerName $d -Name $z.ZoneName }
      $row = [pscustomobject]@{ ZoneName = $z.ZoneName; ZoneType = $z.ZoneType; ServerName = $d; IsReverseLookupZone = $z.IsReverseLookupZone; IsSigned = $z.IsSigned
        DynamicUpdate = $z.DynamicUpdate; IsDsIntegrated = $z.IsDsIntegrated
        AgingEnabled = $(if ($aging) { $aging.AgingEnabled } else { "" })
        NoRefreshHours = $(if ($aging) { [int]$aging.NoRefreshInterval.TotalHours } else { "" })
        RefreshHours = $(if ($aging) { [int]$aging.RefreshInterval.TotalHours } else { "" }) }
      if ($z.IsReverseLookupZone) { $rev += $row } else { $fwd += $row }
      Try-Collect "Records of $($z.ZoneName) on $d" {
        foreach ($r in Get-DnsServerResourceRecord -ComputerName $d -ZoneName $z.ZoneName) {
          $data = switch ($r.RecordType) {
            "A" { $r.RecordData.IPv4Address.IPAddressToString }
            "AAAA" { $r.RecordData.IPv6Address.IPAddressToString }
            "PTR" { $r.RecordData.PtrDomainName }
            "CNAME" { $r.RecordData.HostNameAlias }
            "NS" { $r.RecordData.NameServer }
            "MX" { "$($r.RecordData.Preference) $($r.RecordData.MailExchange)" }
            "SRV" { "$($r.RecordData.Priority) $($r.RecordData.Weight) $($r.RecordData.Port) $($r.RecordData.DomainName)" }
            "TXT" { $r.RecordData.DescriptiveText }
            default { "" }
          }
          # Timestamp is set only on dynamic (aging) records; static records have none.
          $records += [pscustomobject]@{ RecordName = $r.HostName; RecordType = $r.RecordType; RecordData = $data; TimeToLive = [int]$r.TimeToLive.TotalSeconds
            Timestamp = $(if ($r.Timestamp) { $r.Timestamp.ToUniversalTime().ToString("o") } else { "" }); ZoneName = $z.ZoneName; ServerName = $d }
        }
      }
    }
  }
}
$zoneCols = @("ZoneName", "ZoneType", "ServerName", "IsReverseLookupZone", "IsSigned", "DynamicUpdate", "IsDsIntegrated", "AgingEnabled", "NoRefreshHours", "RefreshHours")
Write-Export "DnsForwardZones" $fwd $zoneCols
Write-Export "DnsReverseZones" $rev $zoneCols
Write-Export "DnsResourceRecords" $records @("RecordName", "RecordType", "RecordData", "TimeToLive", "Timestamp", "ZoneName", "ServerName")

# ---------- IPAM (optional, read-only) ----------
if ($IncludeIpam) {
  # CustomConfiguration carries the IPAM custom fields ("Site=London;Building=B1"): SyNECC reads location from them.
  Try-Collect "IPAM subnets" { Write-Export "Subnets" (Get-IpamSubnet -AddressFamily IPv4 | Select-Object Name, NetworkId, PrefixLength, AddressCategory, AddressFamily, VlanId, CustomConfiguration) @("Name", "NetworkId", "PrefixLength", "AddressCategory", "AddressFamily", "VlanId", "CustomConfiguration") }
  Try-Collect "IPAM blocks" { Write-Export "IPBlocks" (Get-IpamBlock -AddressFamily IPv4 | Select-Object Name, StartIPAddress, EndIPAddress, NetworkId, AddressCategory, AddressFamily, CustomConfiguration) @("Name", "StartIPAddress", "EndIPAddress", "NetworkId", "AddressCategory", "AddressFamily", "CustomConfiguration") }
  Try-Collect "IPAM addresses" { Write-Export "IPAddresses" (Get-IpamAddress -AddressFamily IPv4 | Select-Object IpAddress, AddressState, AssignmentType, DeviceName, MacAddress) @("IpAddress", "AddressState", "AssignmentType", "DeviceName", "MACAddress") }
}

[IO.File]::WriteAllLines((Join-Path $folder "IPAM_Export_Log_$stamp.txt"), $log, (New-Object Text.UTF8Encoding $false))
Write-Output "Export written to $folder"
$log | Write-Output
