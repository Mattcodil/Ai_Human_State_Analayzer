@echo off
rem Windows: double-click to install, download the models and start the site.
cd /d "%~dp0"
where python >nul 2>nul || (echo Python 3.12 or newer is required: https://www.python.org/downloads/ & pause & exit /b 1)
if not exist .venv python -m venv .venv || goto :error
call .venv\Scripts\activate.bat
python -m pip install -q -r requirements.txt || goto :error
python scripts\download_models.py || goto :error
echo.
echo Open http://localhost:5000 in your browser. Press Ctrl+C to stop.
python app.py
pause
exit /b 0
:error
echo.
echo Setup failed. Send the messages above to get help.
pause
exit /b 1
