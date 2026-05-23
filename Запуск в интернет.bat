@echo off
chcp 65001 >nul
cd /d "%~dp0"
title окак — публичная ссылка

echo.
echo  Запуск сайта с публичной ссылкой...
echo  После старта появится адрес вида https://....loca.lt
echo  Им можно зайти с любого телефона (даже без Wi-Fi).
echo.

call npm run start:web
pause
