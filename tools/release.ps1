# Build module.zip and publish a GitHub release with module.json + module.zip.
# Usage (from the repo root):  powershell -File tools/release.ps1 -Version 0.1.0 [-Notes "text"]
param(
  [Parameter(Mandatory = $true)][string]$Version,
  [string]$Notes = ""
)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$repo = "goatb/wod20-combat-automation"
$tag = "v$Version"
$out = Join-Path $root "dist"

Push-Location $root
try {
  if (git status --porcelain) { throw "Working tree is not clean; commit first." }

  # module.json in the repo keeps the 'latest' download URL; the released copy points at this version's zip.
  $manifest = Get-Content module.json -Raw | ConvertFrom-Json
  if ($manifest.version -ne $Version) { throw "module.json version is $($manifest.version), expected $Version. Bump and commit it first." }

  if (Test-Path $out) { Remove-Item -Recurse -Force $out }
  New-Item -ItemType Directory $out | Out-Null

  $manifest.download = "https://github.com/$repo/releases/download/$tag/module.zip"
  $json = $manifest | ConvertTo-Json -Depth 20
  [System.IO.File]::WriteAllText((Join-Path $out "module.json"), $json, (New-Object System.Text.UTF8Encoding $false))

  # Stage the package so the zip holds the stamped module.json. tar writes forward-slash paths (Linux hosts need them).
  $stage = Join-Path $out "stage"
  New-Item -ItemType Directory $stage | Out-Null
  foreach ($p in "scripts", "templates", "styles", "lang", "icons", "data", "README.md") { Copy-Item -Recurse $p $stage }
  Copy-Item (Join-Path $out "module.json") $stage
  tar -a -c -f (Join-Path $out "module.zip") -C $stage module.json scripts templates styles lang icons data README.md
  if ($LASTEXITCODE -ne 0) { throw "zip failed" }

  git push origin HEAD
  if (-not $Notes) { $Notes = "Release $tag" }
  gh release create $tag (Join-Path $out "module.json") (Join-Path $out "module.zip") --repo $repo --title $tag --notes $Notes
}
finally {
  Pop-Location
}
