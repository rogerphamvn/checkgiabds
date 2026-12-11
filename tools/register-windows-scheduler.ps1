# Đăng ký Windows Scheduled Task tự động chạy ngầm khi mở máy (OnLogon) + 09:30 hằng ngày
# Script Python bên trong tự kiểm tra chu kỳ (3 ngày cho Thị trường, 1 ngày cho Tin nóng, 30 ngày cho Giá NN & Quy hoạch)

$TaskName = "CheckGiaBDS-AutoRefresh"
$WorkDir = "d:\antigravity\app 27 - check giá đất"
$ScriptPath = "$WorkDir\tools\auto-refresh-scheduler.py"
$PythonExe = (Get-Command pythonw.exe -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source)
if (-not $PythonExe) {
    $PythonExe = (Get-Command python.exe -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source)
}

if (-not $PythonExe) {
    Write-Error "Không tìm thấy python.exe trên PATH."
    exit 1
}

$Action = New-ScheduledTaskAction -Execute $PythonExe -Argument "`"$ScriptPath`"" -WorkingDirectory $WorkDir
$TriggerLogon = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$TriggerDaily = New-ScheduledTaskTrigger -Daily -At 9:30AM
$Settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -StartWhenAvailable `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 20)

try {
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
} catch {}

Register-ScheduledTask `
    -TaskName $TaskName `
    -Action $Action `
    -Trigger @($TriggerLogon, $TriggerDaily) `
    -Settings $Settings `
    -Description "Tự động kiểm tra và làm mới dữ liệu Định Giá Đất khi mở máy (Thị trường mỗi 3 ngày, Tin nóng mỗi ngày, Giá NN & Quy hoạch mỗi 30 ngày)." | Out-Null

Get-ScheduledTask -TaskName $TaskName | Select-Object TaskName, State, Description | Format-List
Get-ScheduledTaskInfo -TaskName $TaskName | Select-Object NextRunTime, LastRunTime | Format-List
