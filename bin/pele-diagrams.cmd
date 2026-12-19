@echo off
setlocal
set "CLI_ENTRY=%~dp0..\dist\cli.cjs"

if not defined NODE_USE_ENV_PROXY (
  if defined HTTPS_PROXY set "NODE_USE_ENV_PROXY=1"
  if defined HTTP_PROXY set "NODE_USE_ENV_PROXY=1"
  if defined https_proxy set "NODE_USE_ENV_PROXY=1"
  if defined http_proxy set "NODE_USE_ENV_PROXY=1"
  if defined ALL_PROXY set "NODE_USE_ENV_PROXY=1"
  if defined all_proxy set "NODE_USE_ENV_PROXY=1"
)

where node >nul 2>nul
if %ERRORLEVEL% EQU 0 (
  node "%CLI_ENTRY%" %*
  exit /b %ERRORLEVEL%
)

where agy-node >nul 2>nul
if %ERRORLEVEL% EQU 0 (
  agy-node "%CLI_ENTRY%" %*
  exit /b %ERRORLEVEL%
)

if exist "%APPDATA%\Antigravity\bin\agy-node.exe" (
  "%APPDATA%\Antigravity\bin\agy-node.exe" "%CLI_ENTRY%" %*
  exit /b %ERRORLEVEL%
)

if exist "%LOCALAPPDATA%\Programs\Antigravity\bin\agy-node.exe" (
  "%LOCALAPPDATA%\Programs\Antigravity\bin\agy-node.exe" "%CLI_ENTRY%" %*
  exit /b %ERRORLEVEL%
)

echo pele-diagrams: neither node nor agy-node.exe was found. 1>&2
exit /b 127
