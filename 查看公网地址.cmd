@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0"
node server\tunnel\run.js status
if exist "data\tunnel\手机扫码.png" echo 当前二维码在 data\tunnel\手机扫码.png
popd
pause
