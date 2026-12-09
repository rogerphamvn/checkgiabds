@echo off
chcp 65001 >nul
REM Đăng nhập Cloudflare cho dự án checkgiabds (lưu riêng, không đụng tài khoản wrangler khác trên máy)
set XDG_CONFIG_HOME=C:\Users\admin\.wrangler-checkgiabds
cd /d "%~dp0worker"
echo.
echo === Trinh duyet se mo trang Cloudflare. Dang nhap francisnguyenfr@gmail.com roi bam ALLOW ===
echo.
call npx wrangler login
echo.
call npx wrangler whoami
echo.
echo Xong. Quay lai chat nhan "xong" de agent deploy tiep.
pause
