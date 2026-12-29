#!/bin/sh
set -eu
umask 077
cd "$(dirname "$0")/.."
dest="$HOME/.local/share/orca-codex-dictation"
unit=orca-codex-dictation.service
units="$HOME/.config/systemd/user"
export PATH="$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin"
test "$(uname -s)" = Linux && test "$(id -u)" != 0 || exit 1
node -e 'if (Number(process.versions.node.split(".")[0]) < 24) process.exit(1)'
if [ -e "$units/$unit" ] && ! cmp -s "linux/$unit" "$units/$unit"; then
  echo "Existing service definition differs. Review before changing it." >&2
  exit 1
fi
node linux/serve.mjs --init
mkdir -p "$dest/src" "$dest/linux" "$units"
install -m 600 src/codex.mjs src/server.mjs "$dest/src/"
install -m 600 linux/key.mjs linux/serve.mjs "$dest/linux/"
install -m 600 "linux/$unit" "$units/$unit"
systemctl --user daemon-reload
systemctl --user enable "$unit"
systemctl --user restart "$unit"
for i in 1 2 3 4 5; do
  sleep 1
  pid=$(systemctl --user show -p MainPID --value "$unit")
  if [ "$pid" -gt 1 ] && ss -H -ltnp 'sport = :18765' | grep -F '127.0.0.1:18765 ' | grep -Fq "pid=$pid,"; then
    echo "Local adapter ready."
    exit 0
  fi
done
echo "Cannot verify the local listener. Check systemctl --user status $unit." >&2
exit 1
