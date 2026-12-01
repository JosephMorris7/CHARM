@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title CHARM - setup and run
echo ============================================================
echo   CHARM - one-click setup and run
echo ============================================================
echo.

rem ---------- 1. Python ----------
set "PY="
py -3 --version >nul 2>&1 && set "PY=py -3"
if not defined PY python --version >nul 2>&1 && set "PY=python"
if not defined PY goto :nopython

rem ---------- 2. Git LFS files must be real files, not tiny placeholders ----------
if not exist "pose_landmarker.task" goto :nolfsfile
set "SZ=0"
for %%F in ("pose_landmarker.task") do set "SZ=%%~zF"
if %SZ% GEQ 100000 goto :lfsok
echo [i] The model and character files are still Git LFS placeholders. Downloading them now...
git lfs install >nul 2>&1
git lfs pull
for %%F in ("pose_landmarker.task") do set "SZ=%%~zF"
if %SZ% GEQ 100000 goto :lfsok
goto :lfsfail
:lfsok

rem ---------- 3. Virtual environment and packages ----------
if not exist "venv\Scripts\python.exe" (
  echo [1/3] Creating a virtual environment...
  %PY% -m venv venv
  if errorlevel 1 goto :venvfail
)
call "venv\Scripts\activate.bat"
if exist "venv\.charm_ready" goto :pkgsok
echo [2/3] Installing packages. This is only needed the first time and can take a few minutes...
python -m pip install --upgrade pip >nul 2>&1
python -m pip install -r requirements.txt
if errorlevel 1 goto :pipfail
echo ok> "venv\.charm_ready"
:pkgsok

rem ---------- 4. Blender (optional, only needed for Studio rendering) ----------
if not defined CHARM_BLENDER (
  for /f "usebackq delims=" %%B in (`powershell -NoProfile -Command "Get-ChildItem 'C:\Program Files\Blender Foundation' -Directory -ErrorAction SilentlyContinue | Sort-Object Name -Descending | ForEach-Object { Join-Path $_.FullName 'blender.exe' } | Where-Object { Test-Path $_ } | Select-Object -First 1"`) do set "CHARM_BLENDER=%%B"
)
if defined CHARM_BLENDER echo [i] Blender found: %CHARM_BLENDER%
if not defined CHARM_BLENDER echo [i] Blender was not found. Live and the games still work. Studio rendering needs Blender: https://www.blender.org/download/

rem ---------- 5. Character previews (so Live and the games work without Blender) ----------
if not exist "outputs" mkdir "outputs"
powershell -NoProfile -Command "if (Test-Path 'docs\outputs') { Get-ChildItem 'docs\outputs\preview_*.glb' | ForEach-Object { $t = Join-Path 'outputs' $_.Name; if (-not (Test-Path $t)) { Copy-Item $_.FullName $t; (Get-Item $t).LastWriteTime = Get-Date } } }"

rem ---------- 6. Run ----------
echo.
echo [3/3] Starting CHARM. Your browser will open in a few seconds.
echo       Keep this window open. Press Ctrl+C here to stop.
echo.
start "" /min cmd /c "timeout /t 5 >nul & start http://127.0.0.1:5000/"
python app.py
echo.
echo CHARM has stopped.
pause
exit /b 0

:nopython
echo [!] Python was not found on this computer.
echo     1. Install Python 3.12 from https://www.python.org/downloads/
echo     2. In the installer, TICK the box "Add python.exe to PATH".
echo     3. Run this file again.
pause
exit /b 1

:nolfsfile
echo [!] pose_landmarker.task is missing. Run this file from inside the CHARM folder you cloned.
pause
exit /b 1

:lfsfail
echo [!] The large files could not be downloaded.
echo     Install Git LFS from https://git-lfs.com , then open PowerShell in this folder and run:
echo         git lfs install
echo         git lfs pull
echo     After that, run this file again.
pause
exit /b 1

:venvfail
echo [!] Could not create the virtual environment. Make sure Python 3.10 to 3.12 is installed.
pause
exit /b 1

:pipfail
echo [!] Installing packages failed.
echo     If your Python is version 3.13 or newer, install Python 3.12, delete the folder named venv, and run this file again.
echo     Otherwise send the red error text above to the project team.
pause
exit /b 1
