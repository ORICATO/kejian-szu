@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0"
node server\tunnel\run.js stop

popd
pause
