$ErrorActionPreference = 'Stop'
$CliEntry = Join-Path (Split-Path -Parent $PSScriptRoot) 'dist\cli.cjs'

if ([string]::IsNullOrEmpty($env:NODE_USE_ENV_PROXY) -and (
  -not [string]::IsNullOrEmpty($env:HTTPS_PROXY) -or
  -not [string]::IsNullOrEmpty($env:HTTP_PROXY) -or
  -not [string]::IsNullOrEmpty($env:https_proxy) -or
  -not [string]::IsNullOrEmpty($env:http_proxy) -or
  -not [string]::IsNullOrEmpty($env:ALL_PROXY) -or
  -not [string]::IsNullOrEmpty($env:all_proxy)
)) {
  $env:NODE_USE_ENV_PROXY = '1'
}

$NodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $NodeCmd) { $NodeCmd = Get-Command agy-node -ErrorAction SilentlyContinue }

if ($NodeCmd) {
  & $NodeCmd.Source $CliEntry @args
  exit $LASTEXITCODE
}

$Candidates = @(
  (Join-Path $env:APPDATA 'Antigravity\bin\agy-node.exe'),
  (Join-Path $env:LOCALAPPDATA 'Programs\Antigravity\bin\agy-node.exe')
)
foreach ($Candidate in $Candidates) {
  if ($Candidate -and (Test-Path $Candidate)) {
    & $Candidate $CliEntry @args
    exit $LASTEXITCODE
  }
}

Write-Error 'pele-diagrams: neither node nor agy-node.exe was found.'
exit 127
