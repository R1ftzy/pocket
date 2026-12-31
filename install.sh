#!/usr/bin/env bash
# Installs Pocket for the user who runs it: copies it to ~/pocket, installs its packages, and starts it as a service.
# Options (environment): POCKET_DIR (default ~/pocket), PORT (default 8123), SERVICE (default pocket), POCKET_HOSTS (names it is opened under),
# POCKET_STATE (where Pocket keeps its own data), POCKET_USER=1 (a service of your user, without sudo).
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
dir=${POCKET_DIR:-$HOME/pocket}; port=${PORT:-8123}; svc=${SERVICE:-pocket}; me=$(id -un)
# The names Pocket may be opened under, besides 127.0.0.1. Found from code-server when this runs in its terminal.
hosts=${POCKET_HOSTS:-$(printf %s "${VSCODE_PROXY_URI:-}" | sed -nE 's#^https?://([^/:]+).*#\1#p')}
say() { printf '\n== %s\n' "$*"; }
die() { printf '\nStopped: %s\n' "$*" >&2; exit 1; }

say "Checking what Pocket needs"
command -v node >/dev/null || die "Node.js is not installed (version 20 or newer is needed)."
[ "$(node -p 'process.versions.node.split(".")[0]')" -ge 20 ] || die "Node.js $(node -v) is too old; version 20 or newer is needed."
command -v npm >/dev/null || die "npm is not installed."
claude=$(command -v claude || true); [ -n "$claude" ] || [ ! -x "$HOME/.local/bin/claude" ] || claude=$HOME/.local/bin/claude
[ -n "$claude" ] || echo "Note: Claude Code is not installed for $me. Pocket can still use other agents, such as Codex, Antigravity CLI or llama.cpp."
command -v python3 >/dev/null || echo "Note: Python 3 is not installed; the terminal in Pocket needs it."
# With sudo Pocket is a system service. Without it, a service of your user. Without systemd, you start it yourself.
how=none
if command -v systemctl >/dev/null && [ -d /run/systemd/system ]; then
  if [ -z "${POCKET_USER:-}" ] && command -v sudo >/dev/null && { sudo -n true 2>/dev/null || { [ -t 0 ] && sudo true; }; }; then how=system
  elif systemctl --user show-environment >/dev/null 2>&1; then how=user; fi
fi
ctl() { if [ $how = user ]; then systemctl --user "$@"; else systemctl "$@"; fi; }
root() { if [ $how = user ]; then "$@"; else sudo "$@"; fi; }
command -v zip >/dev/null || echo "Note: 'zip' is not installed; downloading folders from the file browser will not work until it is (sudo apt install zip)."
if [ $how != none ] && ctl cat "$svc" 2>/dev/null | grep -q "^WorkingDirectory=" && ! ctl cat "$svc" | grep -q "^WorkingDirectory=$dir$"; then
  die "A service called '$svc' already exists for another folder. Run again with SERVICE=another-name."
fi
if (exec 3<>/dev/tcp/127.0.0.1/$port) 2>/dev/null && ! { [ $how != none ] && ctl is-active -q "$svc"; }; then die "Port $port is in use. Run again with PORT=another-number."; fi

# An update from another terminal keeps the names of the service that is there; without them Pocket would refuse its own address.
if [ -z "$hosts" ] && [ $how != none ]; then hosts=$(ctl cat "$svc" 2>/dev/null | sed -nE 's/^Environment=(.* )?POCKET_HOSTS=([^ ]+).*/\2/p' | tail -n 1 || true); fi
[ -n "$hosts" ] || echo "Note: Pocket will open only at 127.0.0.1 and localhost. To use another address, run again with POCKET_HOSTS=your.address."

say "Copying Pocket to $dir"
mkdir -p "$dir"
if [ "$here" != "$dir" ]; then (cd "$here" && tar cf - --exclude=./node_modules --exclude=./.git .) | (cd "$dir" && tar xf -); fi
# The Claude package brings two more copies of Claude Code (600 MB). Pocket uses the one you have, so they are left out.
cd "$dir"; npm ci --omit=dev --omit=optional --no-audit --no-fund --loglevel=error

# The command: pocket pair, pocket status and so on.
bin=$HOME/.local/bin/$svc
if [ ! -e "$bin" ] || grep -q '^# Pocket command' "$bin" 2>/dev/null; then
  mkdir -p "$HOME/.local/bin"
  printf '#!/bin/sh\n# Pocket command\nPORT=%s%s%s exec %q %q "$@"\n' "$port" "${claude:+ CLAUDE_BIN=$(printf %q "$claude")}" "${POCKET_STATE:+ POCKET_STATE=$(printf %q "$POCKET_STATE")}" "$(command -v node)" "$dir/cli.mjs" > "$bin"; chmod +x "$bin"
else echo "Note: $bin belongs to something else, so the command was not installed. Use: node $dir/cli.mjs"; bin="node $dir/cli.mjs"; fi

if [ $how = none ]; then
  say "Pocket is installed"
  echo "There is no systemd here, so start Pocket yourself and leave it running: $bin start"
  echo "Then, in another terminal: $bin setup"; exit 0
fi
say "Installing the service '$svc'"
if [ $how = user ]; then unit=$HOME/.config/systemd/user/$svc.service; mkdir -p "$(dirname "$unit")"; want=default.target; else unit=/etc/systemd/system/$svc.service; want=multi-user.target; fi
# The programs you can start in this terminal must also be found by the service.
paths=$(dirname "$(command -v node)"); for c in "$claude" $(command -v codex agy opencode qwen copilot cursor-agent goose cloudflared tailscale 2>/dev/null || true); do [ -n "$c" ] && case ":$paths:" in *":$(dirname "$c"):"*) ;; *) paths=$paths:$(dirname "$c");; esac; done
root tee "$unit" >/dev/null <<UNIT
[Unit]
Description=Pocket: phone front end for coding agents
After=network.target
[Service]
$([ $how = user ] || echo "User=$me")
WorkingDirectory=$dir
Environment=HOME=$HOME PORT=$port${claude:+ CLAUDE_BIN=$claude}${hosts:+ POCKET_HOSTS=$hosts}${POCKET_STATE:+ POCKET_STATE=$POCKET_STATE} PATH=$paths:$HOME/.local/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
ExecStart=$(command -v node) server.mjs
ExecReload=/bin/kill -USR2 \$MAINPID
Restart=always
RestartSec=2
[Install]
WantedBy=$want
UNIT
[ $how = system ] || loginctl enable-linger "$me" 2>/dev/null || echo "Note: the service stops when you log out. To keep it on: sudo loginctl enable-linger $me"
as=$([ $how = user ] && echo "systemctl --user" || echo "sudo systemctl")
root $([ $how = user ] && echo "systemctl --user" || echo systemctl) daemon-reload
root $([ $how = user ] && echo "systemctl --user" || echo systemctl) enable -q "$svc"
root $([ $how = user ] && echo "systemctl --user" || echo systemctl) restart "$svc"
for i in $(seq 50); do curl -sf -o /dev/null "http://127.0.0.1:$port/" && break; sleep .2; done
curl -sf -o /dev/null "http://127.0.0.1:$port/" || { journalctl $([ $how = user ] && echo --user) -u "$svc" -n 20 --no-pager; die "Pocket did not start. The log is above."; }

say "Pocket is running on 127.0.0.1:$port (only this machine can reach it)"
if [ -n "${VSCODE_PROXY_URI:-}" ]; then echo "Open: ${VSCODE_PROXY_URI//\{\{port\}\}/$port}"
else echo "Open it through code-server: <your code-server address>/proxy/$port/   (or: ssh -L $port:127.0.0.1:$port this-machine, then http://127.0.0.1:$port/)"; fi
echo "Update later: copy new files into $dir, then: $as reload $svc   (waits until no chat is working)"
echo "Remove: $as disable --now $svc && $([ $how = user ] || echo "sudo ")rm $unit && rm -r $dir $HOME/.local/bin/$svc"
if [ -t 0 ] && [ -t 1 ] && [ -z "${NO_SETUP:-}" ]; then say "Setting up"; $bin setup || true
else echo "Next, to open it on your phone: $bin setup"; fi
