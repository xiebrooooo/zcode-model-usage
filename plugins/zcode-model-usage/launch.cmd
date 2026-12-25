@echo off
setlocal
set "PLUGIN_ROOT=%~dp0"
if defined ZCODE_EXE if exist "%ZCODE_EXE%" goto run
set "ZCODE_EXE="
if exist "%LOCALAPPDATA%\Programs\ZCode\ZCode.exe" set "ZCODE_EXE=%LOCALAPPDATA%\Programs\ZCode\ZCode.exe"
if not defined ZCODE_EXE if exist "%ProgramFiles%\ZCode\ZCode.exe" set "ZCODE_EXE=%ProgramFiles%\ZCode\ZCode.exe"
if not defined ZCODE_EXE if exist "%ProgramFiles(x86)%\ZCode\ZCode.exe" set "ZCODE_EXE=%ProgramFiles(x86)%\ZCode\ZCode.exe"
if not defined ZCODE_EXE (
  echo ZCode.exe not found. Set ZCODE_EXE to the full path of ZCode.exe. 1>&2
  exit /b 1
)
:run
for %%I in ("%ZCODE_EXE%") do set "ZCODE_DIR=%%~dpI"
if not exist "%ZCODE_DIR%resources\glm\zcode.cjs" (
  echo zcode.cjs not found next to ZCode.exe: %ZCODE_DIR%resources\glm\zcode.cjs 1>&2
  exit /b 1
)
set "ELECTRON_RUN_AS_NODE=1"
"%ZCODE_EXE%" "%ZCODE_DIR%resources\glm\zcode.cjs" __zcode-plugin-host "%PLUGIN_ROOT%dist\server.mjs"
