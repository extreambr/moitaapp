@echo off
title Gibimania - Instalador
if not exist "%~dp0arquivos\node.exe" (
  echo.
  echo  Extraia o ZIP inteiro antes: botao direito no ZIP, "Extrair tudo".
  echo  Depois abra o INSTALAR dentro da pasta extraida.
  echo.
  pause
  exit /b 1
)
fltmc >nul 2>&1
if errorlevel 1 (
  echo  Pedindo permissao de administrador...
  set "GIB_BAT=%~f0"
  powershell -NoProfile -Command "Start-Process -FilePath $env:GIB_BAT -Verb RunAs"
  exit /b
)
chcp 65001 >nul
"%~dp0arquivos\node.exe" --version >nul 2>&1
if errorlevel 1 (
  echo.
  echo  Este Windows nao consegue rodar o programa.
  echo  E preciso Windows Server 2016 ou mais novo, de 64 bits.
  echo.
  pause
  exit /b 1
)
"%~dp0arquivos\node.exe" "%~dp0arquivos\instalar.mjs"
