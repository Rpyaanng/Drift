@echo off
cd /d "%~dp0"
if not exist target\release\drift-poc.exe (
  cargo build --locked --release
  if errorlevel 1 goto failed
)
echo Drift   /   Silk
echo.
echo   1   Native DirectX 12
echo   2   Native Vulkan
echo   3   Chromium texture
echo   4   Chromium mirrored on two displays
echo.
choice /c 1234 /m "Choose a mode. Press Esc in the scene to quit"
set "mode="
if errorlevel 2 set "mode=--vulkan"
if errorlevel 3 set "mode=--browser"
if errorlevel 4 set "mode=--browser --mirror"
target\release\drift-poc.exe %mode%
if not errorlevel 1 exit /b 0
:failed
pause
exit /b 1
