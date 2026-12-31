# Uses the built files the way a reader would: install, open, close and remove the program, then
# open the portable one as if it was downloaded. release.yml runs this before it keeps the files.
param(
    [string]$Dist = 'dist',
    [string]$Program = "$env:LOCALAPPDATA\Programs\DijitalKutuphane",
    [string]$Temp = $(if ($env:RUNNER_TEMP) { $env:RUNNER_TEMP } else { $env:TEMP })
)
$ErrorActionPreference = 'Stop'
$address = "http://127.0.0.1:$(if ($env:PORT) { $env:PORT } else { 8000 })"
$script:logs = $null

trap {
    Write-Host "::error::$_"
    if ($script:logs -and (Test-Path $script:logs)) { Get-ChildItem $script:logs -File | Get-Content -Tail 60 }
    exit 1
}

function Use-Program([string]$Folder, [string]$Library) {
    $script:logs = "$Library\logs"
    $app = Start-Process "$Folder\DijitalKutuphane.exe" -PassThru
    $null = $app.Handle  # keeps the exit code readable
    $deadline = (Get-Date).AddSeconds(120)
    while ($true) {
        if ($app.HasExited) { throw "The program ended with code $($app.ExitCode)" }
        try { $null = Invoke-RestMethod "$address/ready" -TimeoutSec 5; break }
        catch { if ((Get-Date) -gt $deadline) { throw "The library did not open: $_" } }
        Start-Sleep -Milliseconds 500
    }
    $null = Invoke-RestMethod "$address/api/books" -TimeoutSec 20
    if (-not (Test-Path "$Library\kutuphane.db")) { throw "The library is not in $Library" }

    Start-Sleep 5
    if ((Get-ChildItem "$Library\logs" -File | Get-Content) -match 'No window could be opened') {
        throw 'The program fell back to the browser'
    }
    $app.Refresh()
    if ($app.MainWindowHandle -eq 0) { throw 'The program has no window' }
    $null = $app.CloseMainWindow()
    if (-not $app.WaitForExit(20000)) { $app | Stop-Process -Force; throw 'The program did not close' }
}

$library = "$env:LOCALAPPDATA\DijitalKutuphane\veriler"
$quiet = '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART'
$setup = Start-Process "$Dist\DijitalKutuphane-Kurulum.exe" -ArgumentList ($quiet + "/DIR=`"$Program`"") -Wait -PassThru
if ($setup.ExitCode -ne 0) { throw "The installer ended with code $($setup.ExitCode)" }
Use-Program $Program $library
Start-Process "$Program\unins000.exe" -ArgumentList $quiet -Wait
if (Test-Path "$Program\DijitalKutuphane.exe") { throw 'The program was not removed' }
if (-not (Test-Path "$library\kutuphane.db")) { throw 'Removing the program also removed the library' }
Write-Host '::notice::Installed, opened in its own window, closed and removed; the library stayed.'

# Windows marks every file of a downloaded ZIP. The mark on the program itself only leads to the
# question "run anyway?", which nobody could answer here.
$portable = "$Temp\indirilen-$PID"
Expand-Archive "$Dist\DijitalKutuphane-Tasinabilir.zip" $portable
$portable += '\DijitalKutuphane'
Get-ChildItem $portable -Recurse -File | Where-Object Name -ne 'DijitalKutuphane.exe' | ForEach-Object {
    Set-Content -LiteralPath $_.FullName -Stream Zone.Identifier -Value "[ZoneTransfer]`r`nZoneId=3"
}
Use-Program $portable "$portable\veriler"
Write-Host '::notice::The downloaded portable program opened in its own window, with its library beside it.'
