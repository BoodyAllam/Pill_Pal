@echo off
setlocal enabledelayedexpansion
title PillPal - Stop Servers

echo =====================================================================
echo                    STOPPING PILLPAL SERVERS
echo =====================================================================
echo.

:: Kill processes listening on port 3000 (Backend)
for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":3000" ^| findstr "LISTENING"') do (
    echo Stopping process on port 3000 (PID: %%a)...
    taskkill /F /PID %%a >nul 2>&1
)

:: Kill processes listening on port 4173 (Portal)
for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":4173" ^| findstr "LISTENING"') do (
    echo Stopping process on port 4173 (PID: %%a)...
    taskkill /F /PID %%a >nul 2>&1
)

echo.
echo All PillPal servers on port 3000 and 4173 have been stopped.
echo =====================================================================
echo.
pause
