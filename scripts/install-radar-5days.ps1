<#
.SYNOPSIS
  Cài đặt lịch chạy Rada cập nhật giá đất tự động mỗi 5 ngày trên Windows (schtasks).

.DESCRIPTION
  Bổ trợ cho Cloudflare Cron 5 ngày trên cloud: chạy collector/radar.py từ máy IP Việt Nam
  để cào lịch sự các nguồn công khai (nhatot, homedy, alonhadat, mogi), đẩy idempotent lên D1
  và gọi POST /api/radar/snapshot ghi mốc lịch sử giá.

  Bảo mật:
  - Mật khẩu Super Admin được mã hoá bằng Windows DPAPI (ConvertFrom-SecureString) theo tài khoản
    Windows hiện tại và lưu ngoài repo (%LOCALAPPDATA%\DinhGiaDat\), không lộ trong schtasks /TR
    hay trong git.

.EXAMPLE
  .\scripts\install-radar-5days.ps1 -AppUrl "https://checkgiabds.checkgiabds-worker.workers.dev" -Email "admin@example.com"

.EXAMPLE
  .\scripts\install-radar-5days.ps1 -Uninstall
#>

[CmdletBinding()]
param(
    [string]$AppUrl = $env:DG_APP_URL,
    [string]$Email = $env:PB_ADMIN_EMAIL,
    [string]$Password = $env:PB_ADMIN_PASSWORD,
    [string]$Sources = "nhatot,homedy,alonhadat,mogi",
    [string]$Provinces = "key",
    [int]$Pages = 2,
    [string]$StartTime = "03:00",
    [string]$TaskName = "DinhGiaDat-Radar-5Days",
    [string]$PythonExe = "",
    [switch]$Uninstall,
    [switch]$RunNow
)

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RepoDir = (Resolve-Path (Join-Path $ScriptDir "..")).Path
$RadarPy = Join-Path $RepoDir "collector\radar.py"
$StateDir = Join-Path $env:LOCALAPPDATA "DinhGiaDat"
$LogDir = Join-Path $StateDir "logs"
$ConfigPath = Join-Path $StateDir "radar-config.json"
$SecretPath = Join-Path $StateDir "radar-secret.dpapi"
$RunnerPath = Join-Path $StateDir "run-radar-5days.ps1"

if ($Uninstall) {
    Write-Host "Đang gỡ Scheduled Task '$TaskName'..."
    $null = & schtasks /Delete /TN $TaskName /F 2>&1
    if ($LASTEXITCODE -eq 0) {
        Write-Host "Đã gỡ task '$TaskName'." -ForegroundColor Green
    } else {
        Write-Host "Không tìm thấy task '$TaskName' hoặc đã bị gỡ trước đó." -ForegroundColor Yellow
    }
    if (Test-Path $SecretPath) { Remove-Item $SecretPath -Force }
    if (Test-Path $RunnerPath) { Remove-Item $RunnerPath -Force }
    if (Test-Path $ConfigPath) { Remove-Item $ConfigPath -Force }
    Write-Host "Đã dọn tệp cấu hình cục bộ tại $StateDir (giữ lại thư mục logs nếu có)."
    exit 0
}

if (-not (Test-Path $RadarPy)) {
    throw "Không tìm thấy $RadarPy"
}

if (-not $PythonExe) {
    $pyCmd = Get-Command python -ErrorAction SilentlyContinue
    if (-not $pyCmd) {
        $pyCmd = Get-Command python3 -ErrorAction SilentlyContinue
    }
    if (-not $pyCmd) {
        throw "Không tìm thấy python trong PATH. Hãy truyền -PythonExe 'C:\Path\To\python.exe'."
    }
    $PythonExe = $pyCmd.Source
}

if (-not $AppUrl) {
    $AppUrl = Read-Host "Nhập URL ứng dụng (--app, vd https://checkgiabds.checkgiabds-worker.workers.dev)"
}
$AppUrl = $AppUrl.Trim().TrimEnd("/")
if (-not $AppUrl) {
    throw "Thiếu -AppUrl."
}

if (-not $Email) {
    $Email = Read-Host "Nhập email Super Admin"
}
$Email = $Email.Trim()
if (-not $Email) {
    throw "Thiếu -Email."
}

if (-not $Password) {
    $sec = Read-Host "Nhập mật khẩu Super Admin (sẽ được mã hoá DPAPI theo user Windows)" -AsSecureString
} else {
    $sec = ConvertTo-SecureString -String $Password -AsPlainText -Force
}

if ($StartTime -notmatch '^\d{2}:\d{2}$') {
    throw "StartTime phải có định dạng HH:mm (vd 03:00)."
}

New-Item -ItemType Directory -Path $LogDir -Force | Out-Null

# Lưu mật khẩu mã hoá DPAPI (chỉ user Windows hiện tại giải mã được)
$encPassword = ConvertFrom-SecureString -SecureString $sec
Set-Content -Path $SecretPath -Value $encPassword -Encoding UTF8

# Lưu cấu hình không chứa mật khẩu
$cfg = [ordered]@{
    repo_dir   = $RepoDir
    radar_py   = $RadarPy
    python_exe = $PythonExe
    app_url    = $AppUrl
    email      = $Email
    sources    = $Sources
    provinces  = $Provinces
    pages      = $Pages
    log_dir    = $LogDir
}
$cfg | ConvertTo-Json -Depth 4 | Set-Content -Path $ConfigPath -Encoding UTF8

# Tạo script chạy bọc ngoài (đọc cấu hình + giải mã DPAPI -> env, không đưa mật khẩu vào argv)
$runnerContent = @'
$ErrorActionPreference = "Stop"
$StateDir   = Join-Path $env:LOCALAPPDATA "DinhGiaDat"
$ConfigPath = Join-Path $StateDir "radar-config.json"
$SecretPath = Join-Path $StateDir "radar-secret.dpapi"

if (-not (Test-Path $ConfigPath) -or -not (Test-Path $SecretPath)) {
    throw "Thiếu cấu hình Rada tại $StateDir. Hãy chạy lại scripts\install-radar-5days.ps1."
}

$cfg = Get-Content -Path $ConfigPath -Raw -Encoding UTF8 | ConvertFrom-Json
$enc = (Get-Content -Path $SecretPath -Raw -Encoding UTF8).Trim()
$sec = ConvertTo-SecureString -String $enc
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
try {
    $plainPw = [Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr)
} finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
}

New-Item -ItemType Directory -Path $cfg.log_dir -Force | Out-Null
$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$logFile = Join-Path $cfg.log_dir ("radar-" + $stamp + ".log")
$reportFile = Join-Path $cfg.log_dir ("radar-" + $stamp + ".json")

$env:DG_APP_URL        = [string]$cfg.app_url
$env:PB_ADMIN_EMAIL    = [string]$cfg.email
$env:PB_ADMIN_PASSWORD = $plainPw
$env:PYTHONIOENCODING  = "utf-8"

try {
    Push-Location $cfg.repo_dir
    & $cfg.python_exe $cfg.radar_py `
        --app $cfg.app_url `
        --sources $cfg.sources `
        --provinces $cfg.provinces `
        --pages ([string]$cfg.pages) `
        --report-file $reportFile *>> $logFile
    $code = $LASTEXITCODE
} finally {
    $env:PB_ADMIN_PASSWORD = ""
    Pop-Location
}

# Dọn log cũ hơn 90 ngày
Get-ChildItem -Path $cfg.log_dir -File -ErrorAction SilentlyContinue |
    Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-90) } |
    Remove-Item -Force -ErrorAction SilentlyContinue

exit $code
'@

Set-Content -Path $RunnerPath -Value $runnerContent -Encoding UTF8

# Đăng ký Scheduled Task chạy mỗi 5 ngày (/SC DAILY /MO 5)
$taskCmd = "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$RunnerPath`""
Write-Host "Đang tạo Scheduled Task '$TaskName' (chu kỳ 5 ngày/lần lúc $StartTime)..."
& schtasks /Create /SC DAILY /MO 5 /ST $StartTime /TN $TaskName /TR $taskCmd /F
if ($LASTEXITCODE -ne 0) {
    throw "Tạo Scheduled Task thất bại (mã lỗi $LASTEXITCODE)."
}

Write-Host ""
Write-Host "CÀI ĐẶT THÀNH CÔNG RADA 5 NGÀY!" -ForegroundColor Green
Write-Host "  Task Name : $TaskName"
Write-Host "  Chu kỳ    : Mỗi 5 ngày lúc $StartTime (/SC DAILY /MO 5)"
Write-Host "  Nguồn     : $Sources | Tỉnh: $Provinces | Pages: $Pages"
Write-Host "  Runner    : $RunnerPath"
Write-Host "  Thư mục log: $LogDir"
Write-Host ""
Write-Host "Lệnh hữu ích:"
Write-Host "  Chạy thử ngay : schtasks /Run /TN `"$TaskName`""
Write-Host "  Xem trạng thái: schtasks /Query /TN `"$TaskName`" /V /FO LIST"
Write-Host "  Gỡ cài đặt    : .\scripts\install-radar-5days.ps1 -Uninstall"

if ($RunNow) {
    Write-Host "Đang kích hoạt chạy ngay theo yêu cầu (-RunNow)..."
    & schtasks /Run /TN $TaskName
}
