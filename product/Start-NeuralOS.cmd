@echo off
setlocal
cd /d "%~dp0"
if not exist node_modules\.bin\tsc.cmd (
  call npm.cmd ci --ignore-scripts --no-audit --no-fund
  if errorlevel 1 goto failed
)
call npm.cmd run build
if errorlevel 1 goto failed
call npm.cmd start
if errorlevel 1 goto failed
exit /b
:failed
echo Check Node.js 24.14 or later and npm. See README.md.
pause
exit /b 1
