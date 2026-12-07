@echo off
setlocal
cd /d "%~dp0"
title Akash Portfolio & Admin CMS Server

where node >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Node.js was not found in PATH. Please install Node.js 22.5+ and try again.
    pause
    exit /b 1
)

if not exist "node_modules\" (
    echo Installing dependencies...
    call npm.cmd install
    if errorlevel 1 (
        echo [ERROR] npm install failed.
        pause
        exit /b 1
    )
)

netstat -ano | findstr ":3000 " | findstr "LISTENING" >nul 2>&1
if not errorlevel 1 (
    echo Portfolio server is already running on http://localhost:3000
    echo Opening Admin Dashboard...
    start "" "http://localhost:3000/admin"
    timeout /t 2 /nobreak >nul
    exit /b 0
)

echo Starting Portfolio & Admin CMS server at http://localhost:3000 ...
echo Keep this window open while using the portfolio or admin dashboard.
echo.

start "" /b powershell -NoProfile -WindowStyle Hidden -Command "for ($i=0; $i -lt 30; $i++) { try { $c = New-Object System.Net.Sockets.TcpClient('127.0.0.1', 3000); $c.Close(); Start-Process 'http://localhost:3000/admin'; break } catch { Start-Sleep -Milliseconds 300 } }"

node server\server.js
if errorlevel 1 (
    echo.
    echo [ERROR] Server stopped unexpectedly.
    pause
)
