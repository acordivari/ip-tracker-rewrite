#!/usr/bin/env bash
#
# Runs a command with a new-enough Node on PATH.
#
# Wrangler requires Node >= 22. This machine's PATH pins an older Homebrew Node
# ahead of everything else, and nvm is a shell function that never loads in the
# non-interactive shells npm scripts run in — so neither `nvm use` nor the
# ambient `node` gets us there. This finds a suitable Node and prepends it,
# without touching anything outside this project.

set -euo pipefail

MIN_MAJOR=22

major_of() {
  "$1" -v 2>/dev/null | sed 's/^v//' | cut -d. -f1
}

is_new_enough() {
  local major
  major=$(major_of "$1") || return 1
  [ -n "$major" ] && [ "$major" -ge "$MIN_MAJOR" ] 2>/dev/null
}

# Nothing to do if whatever is already on PATH satisfies the minimum.
if command -v node >/dev/null 2>&1 && is_new_enough "$(command -v node)"; then
  exec "$@"
fi

# Otherwise take the highest version nvm or Homebrew has lying around.
for bin in \
  $(ls -d "$HOME"/.nvm/versions/node/v*/bin 2>/dev/null | sort -V -r) \
  $(ls -d /opt/homebrew/opt/node@*/bin 2>/dev/null | sort -V -r); do
  if [ -x "$bin/node" ] && is_new_enough "$bin/node"; then
    export PATH="$bin:$PATH"
    exec "$@"
  fi
done

cat >&2 <<EOF
error: this project needs Node >= $MIN_MAJOR (Wrangler's minimum), and none was found.

Install one with:
  nvm install $MIN_MAJOR
EOF
exit 1
