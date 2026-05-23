@echo off
chcp 65001 >nul
cd /d "%~dp0"
title окак — сайт на этом компьютере

echo.
echo  окак — откройте в браузере:
echo  http://localhost:3000
echo.
echo  Вход и регистрация — на этой же странице.
echo.

start "" "http://localhost:3000"
call npm run start:local
