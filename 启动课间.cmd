@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0"
where.exe node.exe >nul 2>nul
if errorlevel 1 goto missing
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)"
if errorlevel 1 goto missing
if not exist "node_modules\express\package.json" goto install
if not exist "node_modules\multer\package.json" goto install
if not exist "node_modules\sharp\package.json" goto install
goto run
:install
echo 首次运行需安装依赖，请保持联网。
call npm.cmd ci --omit=dev --no-audit --no-fund
if errorlevel 1 goto problem
:run
echo 启动后在浏览器打开下方地址。请保持窗口开启，按 Ctrl+C 停止。
node server\index.js
if errorlevel 1 goto problem
popd
exit /b 0
:missing
echo 请先安装 Node.js 24 或更高版本后再试。
goto problem
:problem
echo 如果端口已经占用，请先查看 http://127.0.0.1:3000/ 或阅读 README.md。
popd
pause
exit /b 1
