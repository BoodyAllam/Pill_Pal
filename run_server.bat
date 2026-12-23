@echo off
setlocal enabledelayedexpansion
title PillPal - Integrated Global Server Manager

set "SCRIPT_DIR=%~dp0"
set "BACKEND_DIR=%SCRIPT_DIR%backend"
set "PORTAL_DIR=%SCRIPT_DIR%portal"

cls
echo =====================================================================
echo              PILLPAL GLOBAL SERVER & TUNNEL LAUNCHER
echo =====================================================================
echo.

:: Check Node.js
where node >nul 2>&1
if %errorlevel% neq 0 (
    echo [ERROR] Node.js is not found on your PATH!
    echo Please install Node.js 20+ from https://nodejs.org/ and try again.
    echo.
    pause
    exit /b 1
)

:: Automatically free ports 3000 and 4173 from previous runs to prevent EADDRINUSE errors
echo [INFO] Ensuring ports 3000 and 4173 are free...
for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":3000" ^| findstr "LISTENING"') do (
    taskkill /F /PID %%a >nul 2>&1
)
for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":4173" ^| findstr "LISTENING"') do (
    taskkill /F /PID %%a >nul 2>&1
)

:: Find Local Wi-Fi / LAN IP
set "LOCAL_IP=127.0.0.1"
for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /c:"IPv4 Address" ^| findstr /v "127.0.0.1"') do (
    set "LOCAL_IP=%%a"
    goto :ip_found
)
:ip_found
set "LOCAL_IP=%LOCAL_IP: =%"

:: Ensure .env exists in backend
if not exist "%BACKEND_DIR%\.env" (
    if exist "%BACKEND_DIR%\.env.example" (
        echo [INFO] Creating backend\.env from .env.example...
        copy "%BACKEND_DIR%\.env.example" "%BACKEND_DIR%\.env" >nul
    )
)

:: Ensure backend node_modules are installed
if not exist "%BACKEND_DIR%\node_modules" (
    echo [INFO] Installing backend dependencies...
    pushd "%BACKEND_DIR%"
    call npm install
    popd
    if %errorlevel% neq 0 (
        echo [ERROR] Failed to install backend dependencies!
        pause
        exit /b 1
    )
)

:: Set default environment variables
set "PORT=3000"
set "PUBLIC_BASE_URL=http://localhost:3000"
set "CORS_ORIGINS=*"
set "SEED_DEMO=true"
set "ENABLE_DEMO=true"
set "PORTAL_PORT=4173"
set "API_BASE_URL=http://localhost:3000"

echo [1/3] Starting PillPal Backend API on port 3000...
start "PillPal Backend API (Port 3000)" cmd /k "cd /d "%BACKEND_DIR%" && title PillPal Backend API :3000 && node src/server.js"

echo [2/3] Starting PillPal Staff Web Portal on port 4173...
start "PillPal Staff Portal (Port 4173)" cmd /k "cd /d "%PORTAL_DIR%" && title PillPal Staff Portal :4173 && node server.js"

echo [3/3] Starting Global Internet Tunnel (Localtunnel on :3000)...
start "PillPal Global Internet Tunnel" cmd /k "title PillPal Global Internet Tunnel :3000 && echo Starting tunnel to make your server accessible globally over the Internet... && echo. && npx --yes localtunnel --port 3000"

echo.
echo =====================================================================
echo               ALL PILLPAL SERVERS ARE RUNNING!
echo =====================================================================
echo.
echo   - Local REST API:       http://localhost:3000
echo   - Local Wi-Fi API:      http://%LOCAL_IP%:3000
echo   - Staff Web Portal:     http://localhost:4173
echo   - Global Internet URL:  (Check the 'PillPal Global Internet Tunnel' window)
echo.
echo ---------------------------------------------------------------------
echo   HOW YOUR FRIENDS / ANY DEVICE CAN CONNECT:
echo ---------------------------------------------------------------------
echo   1. In the PillPal Mobile App:
echo      - Tap the [Server Icon] on the top-right of Login screen, OR
echo      - Tap [Change Server Address] if connection fails.
echo.
echo   2. Enter either:
echo      - Global URL:  Copy the https://xxx.loca.lt URL from the Tunnel window
echo      - Same Wi-Fi:  http://%LOCAL_IP%:3000
echo      - Emulator:    http://10.0.2.2:3000
echo.
echo ---------------------------------------------------------------------
echo   DEMO CREDENTIALS (Password: Password1 , OTP: 123456)
echo ---------------------------------------------------------------------
echo   - Mobile App (Member):      Phone: 01000000000   Pass: Password1
echo   - Staff Portal (Reviewer):  Phone: 01111111111   Pass: Password1
echo   - Staff Portal (Admin):     Phone: 01555555555   Pass: Password1
echo.
echo =====================================================================
echo   To stop all servers, run 'stop_server.bat' or close the windows.
echo =====================================================================
echo.
pause
