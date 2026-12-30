# Testing the `agents` branch

`npm test` takes about 20 seconds and downloads nothing. It starts Pocket with stand-ins for the agents, llama.cpp and cloudflared.
It uses its own folder in `/tmp`, so it does not touch a Pocket that is running.

## Try it next to your normal Pocket

```bash
git clone -b agents https://github.com/R1ftzy/pocket.git && cd pocket
npm ci --omit=optional          # about 95 MB instead of 700 MB
PORT=8130 POCKET_STATE=~/.local/state/pocket-agents node cli.mjs start
```

Use the same `PORT` and `POCKET_STATE` for the other commands, such as `node cli.mjs pair`.

## Checked already

| What | How |
|---|---|
| Codex 0.164 | The real program with a stand-in model: approval, a command, reply, resume |
| Antigravity CLI 1.6, Qwen Code 0.35, opencode 1.19 | The real programs, first contact only. opencode also opened a session |
| ACP, llama.cpp and DeepSeek chats | Stand-ins only |
| Pairing, removing a device, strangers, wrong codes | Automatic tests, with a stand-in for cloudflared |
| The page | Chromium at phone and laptop size |

## Please check

- [ ] Codex, signed in: a chat, an approval, Stop, an effort level, a photo
- [ ] Antigravity CLI, signed in: the same, then Plan mode, then restart Pocket and go on with the chat
- [ ] opencode or Qwen Code: the same
- [ ] Copilot CLI, Cursor CLI, Goose: never started from Pocket. Their options come from their documentation
- [ ] llama.cpp: a small model with `--jinja` (1 to 2 GB is enough), an edit, a command, Stop
- [ ] llama.cpp without `--jinja`: a note appears and the chat goes on without tools
- [ ] DeepSeek with a real key: a wrong key is refused, a chat with tools and several messages, an effort level, go on after a restart
- [ ] On a real phone, with a picture as background: the model panel, More, `/` and + open and close smoothly
- [ ] The same with the keyboard open: the keyboard leaves and the panel opens as one movement (Chrome, Samsung Internet, and Safari on iPhone)
- [ ] `./install.sh` on a clean machine: with sudo, with `POCKET_USER=1`, and without Claude Code
- [ ] `pocket setup` with the real cloudflared: the download, the QR code, a phone on mobile data
- [ ] Tailscale: `pocket tunnel tailscale`, then `off`. It must leave other `tailscale serve` entries alone
- [ ] iPhone: pair in Safari, add to the Home screen, open it from there
- [ ] Notifications on a paired phone, and that they stop after the device is removed
- [ ] A wrong, a used and an old code: each is refused
