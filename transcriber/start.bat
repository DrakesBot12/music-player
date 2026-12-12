@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title msc - помощник авторасшифровки
set "VPY=.venv\Scripts\python.exe"
if exist "%VPY%" goto run

echo [msc] Первый запуск: ставлю Python-окружение и faster-whisper (нужен интернет, 3-5 минут)...
set "PY="
for %%v in (3.12 3.11 3.13 3.10) do if not defined PY py -%%v -c "1" >nul 2>&1 && set "PY=py -%%v"
if not defined PY set "PY=python"
echo [msc] Python: %PY%
%PY% -m venv .venv
if errorlevel 1 goto fail
"%VPY%" -m pip install "pip==26.3" --quiet
"%VPY%" -m pip install -r requirements.txt
if errorlevel 1 goto fail
where nvidia-smi >nul 2>&1
if errorlevel 1 goto run
echo [msc] Нашёл видеокарту NVIDIA - ставлю библиотеки CUDA...
"%VPY%" -m pip install "nvidia-cublas-cu12==12.9.2.10" "nvidia-cudnn-cu12==9.29.0.40"

:run
"%VPY%" server.py %*
echo.
echo [msc] Помощник остановлен.
pause
exit /b 0

:fail
echo.
echo [msc] Установка не удалась. Что делать - в README.md (раздел «Если не запускается»).
rmdir /s /q .venv >nul 2>&1
pause
exit /b 1
