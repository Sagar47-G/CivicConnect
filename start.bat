@echo off
title CivicConnect Server
echo ======================================================
echo   CivicConnect - Community Issue Reporting System
echo ======================================================
echo Starting Node.js server and SQLite database...
echo Open http://127.0.0.1:3000 in your browser.
echo Press Ctrl+C to stop the server.
echo.
start "" http://127.0.0.1:3000
node server.js
pause
