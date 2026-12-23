@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0"
where.exe node.exe >nul 2>nul
if errorlevel 1 goto missing
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)"
if errorlevel 1 goto missing
where.exe ssh.exe >nul 2>nul
if errorlevel 1 goto sshMissing
if not exist "node_modules\express\package.json" goto install
if not exist "node_modules\sharp\package.json" goto install
if not exist "node_modules\esbuild\package.json" goto install
if not exist "node_modules\qrcode-generator\package.json" goto install
goto run
:install
echo 首次运行需安装依赖，请保持联网。
call npm.cmd ci --omit=dev --no-audit --no-fund
if errorlevel 1 goto problem
:run
echo 正在检查课间公网入口。请勿在演示网站中使用真实个人信息。
echo 如由此窗口启动，请保持窗口开启，按 Ctrl+C 或双击“关闭公网”可停止。
node server\tunnel\run.js start
if errorlevel 1 goto problem
popd
pause
exit /b 0
:missing
echo 请先安装 Node.js 24 或更高版本。
goto problem
:sshMissing
echo 缺少 Windows OpenSSH 客户端，请在系统可选功能中安装后再试。
:problem
popd
pause
exit /b 1
