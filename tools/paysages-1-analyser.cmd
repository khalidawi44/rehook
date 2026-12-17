@echo off
rem Glisse une video sur ce fichier, ou double-clique (video par defaut : la video de paysages de 55 min).
cd /d "%~dp0.."
set "SRC=%~1"
if "%SRC%"=="" set "SRC=F:\REHOOK-sources\1346\source.mp4"
call npx tsx scripts/paysages.mts analyse "%SRC%"
pause
