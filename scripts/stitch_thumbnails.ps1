<#
  Builds JPEG previews of every Stitch screen for the Build Panel "Stitch screens" tab.
  Read-only on the source zip. Output goes to docs/panel/stitch/ (git-ignored: the images are design
  references, published with the panel, not source code).

  Usage: powershell -File scripts/stitch_thumbnails.ps1 -Zip "<path to stitch_ddi_management_dashboards (1).zip>"
#>
param(
  [Parameter(Mandatory = $true)][string]$Zip,
  [int]$Width = 1000,
  [int]$Quality = 72
)
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.IO.Compression.FileSystem
Add-Type -AssemblyName System.Drawing

$root = Split-Path -Parent $PSScriptRoot
$out = Join-Path $root "docs\panel\stitch"
New-Item -ItemType Directory -Force $out | Out-Null
$codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object MimeType -eq "image/jpeg"
$params = New-Object System.Drawing.Imaging.EncoderParameters 1
$params.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), ([long]$Quality)

# Catalogue family of a Stitch folder: versions (_2, _v3) fold into one family; "synecc_" duplicates of a screen
# belong to the same family; logos and loose images are one "brand images" family.
$catalog = (Get-Content (Join-Path $root "docs\catalog\synecc-catalog.json") -Raw | ConvertFrom-Json).screens | ForEach-Object { $_[0] }
function Get-Family([string]$folder) {
  if ($folder -match "logo|^image\.png|^synecc\.png") { return "synecc_logo_and_brand_images" }
  $f = ($folder -replace "_\d+$", "") -replace "_v\d+$", ""
  if ($catalog -notcontains $f -and $f.StartsWith("synecc_") -and $catalog -contains $f.Substring(7)) { return $f.Substring(7) }
  return $f
}

$items = @()
$archive = [IO.Compression.ZipFile]::OpenRead($Zip)
try {
  foreach ($e in $archive.Entries | Where-Object Name -eq "screen.png") {
    $folder = $e.FullName.Split("/")[1]
    $safe = ($folder -replace "[^a-zA-Z0-9_.-]", "_")
    $target = Join-Path $out "$safe.jpg"
    $stream = $e.Open()
    try {
      $img = [System.Drawing.Image]::FromStream($stream)
      $w = [Math]::Min($Width, $img.Width); $h = [int]($img.Height * $w / $img.Width)
      $bmp = New-Object System.Drawing.Bitmap $w, $h
      $g = [System.Drawing.Graphics]::FromImage($bmp)
      $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
      $g.DrawImage($img, 0, 0, $w, $h)
      $bmp.Save($target, $codec, $params)
      $g.Dispose(); $bmp.Dispose()
      $items += [ordered]@{ folder = $folder; family = (Get-Family $folder); file = "stitch/$safe.jpg"; width = $w; height = $h; html = ($archive.GetEntry("stitch_ddi_management_dashboards/$folder/code.html") -ne $null) }
      $img.Dispose()
    } finally { $stream.Dispose() }
  }
} finally { $archive.Dispose() }

$json = ($items | Sort-Object { $_.family }, { $_.folder } | ConvertTo-Json -Depth 3 -Compress)
[IO.File]::WriteAllText((Join-Path $root "docs\panel\stitch.js"), "window.SYNECC_STITCH = $json;`n", (New-Object Text.UTF8Encoding $false))
$mb = [Math]::Round(((Get-ChildItem $out -Filter *.jpg | Measure-Object Length -Sum).Sum) / 1MB, 1)
Write-Output "$($items.Count) previews, $mb MB -> docs/panel/stitch/"
