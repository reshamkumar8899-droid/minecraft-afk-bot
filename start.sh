#!/bin/sh
# Linux and macOS: installs what is missing, starts the bot and opens its page.
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null || ! node -e 'process.exit(parseInt(process.versions.node) >= 22 ? 0 : 1)'; then
  echo "This bot needs Node.js 22 or newer. Get it from https://nodejs.org and run this again."
  exit 1
fi
if ! cmp -s package-lock.json node_modules/.installed; then
  echo "Getting the bot ready..."
  npm ci --omit=dev --no-audit --no-fund || exit 1
  cp package-lock.json node_modules/.installed
fi
node index.js --setup --open
code=$?
if [ "$code" -eq 43 ]; then
  rm -f node_modules/.installed
  echo "Some files of the bot are missing. Run this again to repair it."
fi
exit "$code"
