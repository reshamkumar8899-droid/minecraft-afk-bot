#!/bin/sh
# Installs or updates the Minecraft AFK Bot on Linux and macOS with one command:
#   curl -fsSL https://raw.githubusercontent.com/reshamkumar8899-droid/minecraft-afk-bot/main/install.sh | sh
# Running it again updates the bot. Your settings (.env) are kept.

# Everything is inside a function, so a half-downloaded script does nothing
main() {
  url='https://github.com/reshamkumar8899-droid/minecraft-afk-bot/archive/refs/heads/main.tar.gz'
  dir="${AFK_BOT_DIR:-$HOME/minecraft-afk-bot}"

  echo "Downloading the Minecraft AFK Bot..."
  temp="$(mktemp -d)" || return 1
  if ! curl -fsSL "$url" | tar -xz -C "$temp"; then
    rm -rf "$temp"
    echo "Download failed. Check your internet connection and try again."
    return 1
  fi
  source="$temp/minecraft-afk-bot-main"

  update=''
  [ -f "$dir/package.json" ] && update=1
  mkdir -p "$dir" || return 1
  # Program folders are replaced, so no old files are left behind. Settings and installed packages stay.
  rm -rf "$dir/src" "$dir/public" "$dir/docs" "$dir/test"
  [ -f "$dir/tpa-patterns.json" ] && rm -f "$source/tpa-patterns.json" # may have own changes
  cp -R "$source/." "$dir/" || return 1
  rm -rf "$temp"

  if [ -n "$update" ]; then echo "Updated the bot in $dir. Your settings are kept."
  else echo "Installed the bot in $dir"; fi

  if ! command -v node >/dev/null 2>&1 || ! node -e 'process.exit(parseInt(process.versions.node) >= 22 ? 0 : 1)'; then
    echo
    echo "This bot needs Node.js 22 or newer, which is free:"
    echo "  macOS:  brew install node   (or download it from https://nodejs.org)"
    echo "  Linux:  https://nodejs.org/en/download"
    echo "Then start the bot with:  sh \"$dir/start.sh\""
    return 0
  fi

  [ -n "$AFK_BOT_NO_START" ] && return 0 # used by the tests
  echo "Next time, start it with:  sh \"$dir/start.sh\""
  sh "$dir/start.sh" </dev/null
}

main "$@"
