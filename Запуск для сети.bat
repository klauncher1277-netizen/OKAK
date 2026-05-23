@echo off
chcp 65001 >nul
cd /d "%~dp0"
title окак — для телефона по Wi-Fi

echo.
echo  ========================================
echo   окак — доступ с телефона по ссылке
echo  ========================================
echo.
echo  1. Подключите ПК и телефон к одной Wi-Fi
echo  2. После запуска откройте на ПК: http://localhost:3000
echo  3. Отсканируйте QR-код камерой телефона
echo.

netsh advfirewall firewall show rule name="okak LAN" >nul 2>&1
if errorlevel 1 (
  echo  Разрешаем доступ в брандмауэре...
  powershell -NoProfile -Command "Start-Process netsh -ArgumentList 'advfirewall firewall add rule name=\"okak LAN\" dir=in action=allow protocol=TCP localport=3000 profile=private,domain' -Verb RunAs -Wait"
)

echo  Запуск...
call npm run start:local
pause
