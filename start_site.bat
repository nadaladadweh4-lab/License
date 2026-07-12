@echo off
title Node.js Server Auto-Restart
cd C:\Users\dc\Desktop\israa
:loop
node server.js
echo Server crashed! Restarting in 5 seconds...
timeout /t 5
goto loop