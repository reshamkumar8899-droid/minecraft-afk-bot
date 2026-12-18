# Installs or updates the Minecraft AFK Bot on Windows with one command, in PowerShell:
#   irm https://raw.githubusercontent.com/reshamkumar8899-droid/minecraft-afk-bot/main/install.ps1 | iex
# Running it again updates the bot. Your settings (.env) are kept.

& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue' # downloads are much faster without the progress bar
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

  $zipUrl = 'https://github.com/reshamkumar8899-droid/minecraft-afk-bot/archive/refs/heads/main.zip'
  $dir = if ($env:AFK_BOT_DIR) { $env:AFK_BOT_DIR } else { Join-Path $HOME 'Minecraft AFK Bot' }
  $temp = Join-Path ([IO.Path]::GetTempPath()) ('afk-bot-' + [Guid]::NewGuid().ToString('N'))

  try {
    Write-Host 'Downloading the Minecraft AFK Bot...' -ForegroundColor Cyan
    New-Item -ItemType Directory -Path $temp | Out-Null
    $zip = Join-Path $temp 'bot.zip'
    Invoke-WebRequest -Uri $zipUrl -OutFile $zip -UseBasicParsing
    Expand-Archive -Path $zip -DestinationPath $temp
    $source = Join-Path $temp 'minecraft-afk-bot-main'

    $update = Test-Path (Join-Path $dir 'package.json')
    New-Item -ItemType Directory -Path $dir -Force | Out-Null
    # Program folders are replaced, so no old files are left behind. Settings and installed packages stay.
    foreach ($folder in 'src', 'public', 'docs', 'test') {
      $old = Join-Path $dir $folder
      if (Test-Path $old) { Remove-Item $old -Recurse -Force }
    }
    Get-ChildItem -Path $source -Force | ForEach-Object {
      $target = Join-Path $dir $_.Name
      if ($_.Name -eq 'tpa-patterns.json' -and (Test-Path $target)) { return } # may have own changes
      Copy-Item -Path $_.FullName -Destination $dir -Recurse -Force
    }
  } catch {
    Write-Host "Download failed: $($_.Exception.Message)" -ForegroundColor Red
    Write-Host 'Check your internet connection and try again.'
    return
  } finally {
    Remove-Item $temp -Recurse -Force -ErrorAction SilentlyContinue
  }

  $start = Join-Path $dir 'Start Bot.cmd'
  if ($update) { Write-Host "Updated the bot in $dir. Your settings are kept." -ForegroundColor Green }
  else { Write-Host "Installed the bot in $dir" -ForegroundColor Green }

  if ($env:AFK_BOT_NO_START) { return } # used by the tests

  try {
    $desktop = [Environment]::GetFolderPath('Desktop')
    $shell = New-Object -ComObject WScript.Shell
    $link = $shell.CreateShortcut((Join-Path $desktop 'Minecraft AFK Bot.lnk'))
    $link.TargetPath = $start
    $link.WorkingDirectory = $dir
    $link.Description = 'Start the Minecraft AFK Bot'
    $link.Save()
    Write-Host 'Next time, double-click "Minecraft AFK Bot" on your desktop.'
  } catch {
    Write-Host "Next time, open Start Bot in $dir"
  }

  Write-Host 'Starting the bot. Your browser opens the setup page in a moment.' -ForegroundColor Cyan
  Start-Process -FilePath $start -WorkingDirectory $dir
}
