# Uses the built files the way a reader would: install, open, close and remove the program, then
# open the portable one as if it was downloaded. release.yml runs this before it keeps the files.
param(
    [string]$Dist = 'dist',
    [string]$Program = "$env:LOCALAPPDATA\Programs\DijitalKutuphane",
    [string]$Temp = $(if ($env:RUNNER_TEMP) { $env:RUNNER_TEMP } else { $env:TEMP })
)
$ErrorActionPreference = 'Stop'
$script:logs = $null
$script:app = $null

function Get-OpenPort {
    # The program moves to the next port when the usual one is taken
    (Get-NetTCPConnection -State Listen -OwningProcess $script:app.Id -ErrorAction SilentlyContinue |
        Select-Object -First 1).LocalPort
}

trap {
    # Everything goes into one annotation: those can be read without signing in, the log cannot
    $lines = @("$_")
    if ($script:app -and -not $script:app.HasExited) {
        $script:app.Refresh()
        $lines += "window '$($script:app.MainWindowTitle)', port '$(Get-OpenPort)', processor $($script:app.CPU) s"
    }
    if ($script:logs -and (Test-Path $script:logs)) {
        $lines += Get-ChildItem $script:logs -File | ForEach-Object { "--- $($_.Name)"; Get-Content $_.FullName -Tail 30 -Encoding UTF8 }
    }
    Write-Host "::error::$(($lines -join "`n").Replace('%', '%25').Replace("`r", '').Replace("`n", '%0A'))"
    exit 1
}

function Use-Program([string]$Folder, [string]$Library) {
    $script:logs = "$Library\logs"
    $script:app = $app = Start-Process "$Folder\DijitalKutuphane.exe" -PassThru
    $null = $app.Handle  # keeps the exit code readable
    $deadline = (Get-Date).AddSeconds(120)
    while ($true) {
        if ($app.HasExited) { throw "The program ended with code $($app.ExitCode)" }
        if ((Get-Date) -gt $deadline) { throw 'The library did not open' }
        Start-Sleep -Milliseconds 500
        if (-not ($port = Get-OpenPort)) { continue }
        $address = "http://127.0.0.1:$port"
        try { $null = Invoke-RestMethod "$address/ready" -TimeoutSec 5; break } catch { continue }
    }
    $null = Invoke-RestMethod "$address/api/books" -TimeoutSec 20
    if (-not (Test-Path "$Library\kutuphane.db")) { throw "The library is not in $Library" }

    # A new computer prepares Edge's engine first, so the window may come long after the server
    while ($true) {
        $log = Get-Content "$Library\logs\pencere.log"
        if ($log -match 'No window could be opened') { throw 'The program fell back to the browser' }
        if ($log -match 'open in its own window') { break }
        if ((Get-Date) -gt $deadline) { throw 'The window stayed empty' }
        Start-Sleep 1
    }
    Start-Sleep 2
    $app.Refresh()
    if ($app.MainWindowHandle -eq 0) { throw 'The program has no window' }
    $null = $app.CloseMainWindow()
    if (-not $app.WaitForExit(20000)) { $app | Stop-Process -Force; throw 'The program did not close' }
    Write-Host "::notice::$Folder opened in its own window at $address"
}

$library = "$env:LOCALAPPDATA\DijitalKutuphane\veriler"
$quiet = '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART'
$setup = Start-Process "$Dist\DijitalKutuphane-Kurulum.exe" -ArgumentList ($quiet + "/DIR=`"$Program`"") -Wait -PassThru
if ($setup.ExitCode -ne 0) { throw "The installer ended with code $($setup.ExitCode)" }
Use-Program $Program $library
Start-Process "$Program\unins000.exe" -ArgumentList $quiet -Wait
if (Test-Path "$Program\DijitalKutuphane.exe") { throw 'The program was not removed' }
if (-not (Test-Path "$library\kutuphane.db")) { throw 'Removing the program also removed the library' }
Write-Host '::notice::Installed, closed and removed; the library stayed.'

# Windows marks every file of a downloaded ZIP. The mark on the program itself only leads to the
# question "run anyway?", which nobody could answer here.
$portable = "$Temp\indirilen-$PID"
Expand-Archive "$Dist\DijitalKutuphane-Tasinabilir.zip" $portable
$portable += '\DijitalKutuphane'
Get-ChildItem $portable -Recurse -File | Where-Object Name -ne 'DijitalKutuphane.exe' | ForEach-Object {
    Set-Content -LiteralPath $_.FullName -Stream Zone.Identifier -Value "[ZoneTransfer]`r`nZoneId=3"
}
Use-Program $portable "$portable\veriler"
