@echo off
title Gerador de Executavel Windows - Validador Check-in
echo ============================================================
echo   Instalando dependencias e gerando .exe portatil...
echo ============================================================
call npm install
if %errorlevel% neq 0 (
    echo Erro ao executar npm install. Verifique se o Node.js 20+ esta instalado.
    pause
    exit /b 1
)
call npm run build:win
echo.
echo Concluido! Verifique a pasta dist\
pause
