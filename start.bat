@echo off
cd /d "%~dp0"
where py >nul 2>nul || (echo Install Python from python.org first & pause & exit /b 1)
if not exist .venv py -m venv .venv
.venv\Scripts\python -m pip install -q -r requirements.txt
if not exist .env (echo Create the .env file first & pause & exit /b 1)
.venv\Scripts\python bot.py
pause
