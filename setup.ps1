# Prepares Mama Coco on a Windows 10 or 11 computer and starts it.
#
#   setup.bat            check the tools, install what is missing, then start
#   setup.bat -NoStart   install only
#   start.bat            start (later, for daily use)
#
# Tools are downloaded from their official sites in a fixed version and checked by their SHA-256 hash.
# They go to %USERPROFILE%\.project-tools and change nothing else on the computer. No administrator is needed.
# Finished steps are skipped, so setup.bat can be run again after an interruption.
param([switch]$NoStart, [switch]$Start)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$tools = if ($env:PROJECT_TOOLS) { $env:PROJECT_TOOLS } else { Join-Path $env:USERPROFILE '.project-tools' }
$downloads = Join-Path $tools 'downloads'

function Write-Step($text) { Write-Host "`n$text" -ForegroundColor Cyan }
function Write-Done($text) { Write-Host "  OK  $text" -ForegroundColor Green }

function Get-Download($name, $url, $file, $hash, $signer) {
    # Continues after an interruption, and accepts a file only with the right hash or signature.
    New-Item -ItemType Directory -Force -Path $downloads | Out-Null
    $target = Join-Path $downloads $file
    foreach ($try in 1..6) {
        if (-not (Test-Path -LiteralPath $target)) {
            Write-Host "  Downloading $name ..."
            & "$env:WINDIR\System32\curl.exe" -f -L -C - --connect-timeout 30 --progress-bar -o "$target.part" $url
            if ($LASTEXITCODE -ne 0) {
                if ($LASTEXITCODE -in 22, 33 -and (Test-Path -LiteralPath "$target.part")) { Remove-Item -LiteralPath "$target.part" }
                Write-Host "  The download stopped (curl code $LASTEXITCODE). Trying again ..."
                Start-Sleep -Seconds 3
                continue
            }
            Move-Item -LiteralPath "$target.part" -Destination $target
        }
        if ($hash) { $good = (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash -eq $hash }
        else {
            $signature = Get-AuthenticodeSignature -LiteralPath $target
            $good = $signature.Status -eq 'Valid' -and $signature.SignerCertificate.Subject -match "(^|, )O=`"?$([regex]::Escape($signer))"
        }
        if ($good) { return $target }
        Remove-Item -LiteralPath $target
        Write-Host '  The file was damaged. Trying again ...'
    }
    throw "$name could not be downloaded. Check the internet connection and run setup.bat again."
}

function Expand-Package($archive, $folder, $inside) {
    # Unpacks beside the final place first, so an interrupted run never leaves half a program behind.
    $temporary = "$folder.unpacking"
    if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary -Recurse -Force }
    New-Item -ItemType Directory -Force -Path $temporary | Out-Null
    & "$env:WINDIR\System32\tar.exe" -xf $archive -C $temporary
    if ($LASTEXITCODE -ne 0) { throw "$archive could not be unpacked. Is the disk full?" }
    Move-Item -LiteralPath (Join-Path $temporary $inside) -Destination $folder
    Remove-Item -LiteralPath $temporary -Recurse -Force
    Remove-Item -LiteralPath $archive
}

function Get-Answer($file, $arguments) {
    # What a program prints, or nothing if it is missing or fails.
    $ErrorActionPreference = 'SilentlyContinue'
    $found = Get-Command $file | Select-Object -First 1
    if (-not $found) { return }
    $answer = & $found.Source @arguments 2>$null
    if ($LASTEXITCODE -eq 0) { return "$answer".Trim() }
}

function Use-Node {
    # The installed Node.js if it is new enough, otherwise a copy for these projects.
    $version = Get-Answer 'node.exe' @('-p', 'process.versions.node')
    $good = $version -and [version]$version -ge [version]'22.18.0' -and (Get-Command npm.cmd -ErrorAction SilentlyContinue)
    if (-not $good) {
        if ($version) { Write-Host "  Node.js $version is on this computer, but 22.18 or newer is needed. It stays as it is." }
        $own = Join-Path $tools 'node-26.15.1'
        if (-not (Test-Path -LiteralPath "$own\node.exe")) {
            $file = 'node-v26.15.1-win-x64'
            Expand-Package (Get-Download 'Node.js 26.15.1 (40 MB)' "https://nodejs.org/dist/v26.15.1/$file.zip" "$file.zip" 'D2547F11D5F9B9D227C73AE32CE7C47EA9ACFDF1FE77421268909C5E0C37DE1E') $own $file
        }
        $env:Path = "$own;$env:Path"
        $version = '26.15.1'
    }
    Write-Done "Node.js $version"
}

function Test-Port($port) {
    $client = New-Object Net.Sockets.TcpClient
    try { $client.Connect('localhost', $port); return $true } catch { return $false } finally { $client.Close() }
}

function Assert-Stopped($port) {
    if (Test-Port $port) { throw "Something already runs on port $port. If it is Mama Coco, use http://localhost:$port or close its window first." }
}

function Invoke-Checked($what, $command) {
    # The program's own output is shown. Out-Host keeps it out of a function's result.
    & $command | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "$what did not finish. The reason is above. If it is about the network, check the internet and run setup.bat again." }
}

function Install-Packages($folder) {
    # Exact versions from package-lock.json. Skipped when they are already there.
    $wanted = (Get-FileHash -LiteralPath (Join-Path $folder 'package-lock.json')).Hash
    $mark = Join-Path $folder 'node_modules\.setup-done'
    if ((Test-Path -LiteralPath $mark) -and (Get-Content -LiteralPath $mark -TotalCount 1) -eq $wanted) { return }
    Push-Location -LiteralPath $folder
    try { Invoke-Checked 'Installing the packages' { npm.cmd ci --no-audit --no-fund } } finally { Pop-Location }
    Set-Content -LiteralPath $mark -Value $wanted -Encoding ASCII
}

function Start-App($arguments, $port) {
    # Runs a Node.js program in this window, opens the browser when it answers, and waits until it ends.
    Assert-Stopped $port
    $env:NO_OPEN = if ($env:NO_OPEN) { $env:NO_OPEN } else { 'app' }
    $app = Start-Process -FilePath (Get-Command node.exe).Source -ArgumentList $arguments -WorkingDirectory $root -NoNewWindow -PassThru
    $null = $app.Handle
    try {
        $until = (Get-Date).AddSeconds(90)
        while (-not (Test-Port $port)) {
            if ($app.HasExited -or (Get-Date) -gt $until) { throw 'Mama Coco did not start. The reason is above.' }
            Start-Sleep -Milliseconds 400
        }
        Write-Host "`nMama Coco is running at http://localhost:$port" -ForegroundColor Green
        Write-Host 'Keep this window open. Press Ctrl+C or close it to stop.'
        if ($env:NO_OPEN -eq 'app') { Start-Process "http://localhost:$port" }
        $app.WaitForExit()
    }
    finally { if (-not $app.HasExited) { & "$env:WINDIR\System32\taskkill.exe" /PID $app.Id /T /F | Out-Null } }
}

function Use-Tools {
    Use-Node
}

function Test-Ready {
    return Test-Path -LiteralPath (Join-Path $root 'node_modules\.setup-done')
}

function Install-Project {
    Install-Packages $root
    Write-Done 'Packages'
}

function Start-Project {
    Start-App 'node_modules/vite/bin/vite.js' 5188
}

try {
    if (-not [Environment]::Is64BitOperatingSystem) { throw 'A 64-bit Windows is needed.' }
    if (-not (Test-Path "$env:WINDIR\System32\curl.exe")) { throw 'Windows 10 version 1803 or newer is needed.' }
    # Windows marks files from a downloaded ZIP and asks about each one. The person started this, so clear that here.
    Get-ChildItem -LiteralPath $root -File | Unblock-File
    if (-not $Start) {
        Write-Host 'Mama Coco setup' -ForegroundColor White
        Write-Host 'The first time needs internet. It takes a few minutes.'
        $free = [math]::Round((New-Object IO.DriveInfo ([IO.Path]::GetPathRoot($root))).AvailableFreeSpace / 1GB, 1)
        if ($free -lt 1) { throw "This drive has $free GB free. About 1 GB is needed." }
    }
    Write-Step 'Tools'
    Use-Tools
    if (-not $Start) {
        Install-Project
        Write-Host "`nSetup is complete. Next time, double-click start.bat." -ForegroundColor Green
    }
    elseif (-not (Test-Ready)) { throw 'Run setup.bat first.' }
    if (-not $NoStart) { Write-Step 'Starting Mama Coco'; Start-Project }
    exit 0
}
catch {
    Write-Host "`n$($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
