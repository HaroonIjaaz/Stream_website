@echo off
setlocal
cd /d "%~dp0"
if not exist build\StreamServer.exe call build.bat
if errorlevel 1 exit /b %errorlevel%
build\StreamServer.exe
endlocal
