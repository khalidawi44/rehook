@echo off
rem Coupe les scenes choisies (data\paysages\choix.json) en clips pour les videos Miftah.
cd /d "%~dp0.."
call npx tsx scripts/paysages.mts couper
pause
