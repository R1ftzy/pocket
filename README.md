# Pocket

I js wanted to claudemax my job while taking a shit, rest of the readme is claudeslop

A phone-friendly web front end for [Claude Code](https://claude.com/claude-code) and other coding agents, running on your own machine.

> Agents other than Claude Code, the tunnel and pairing with a QR code are new.
> [TESTING.md](TESTING.md) lists what was tested and what was not.

Claude Code's desktop and editor interfaces are hard to use on a small screen. Pocket is a small web app that
you open on your phone or laptop. It drives the Claude Code installed on your machine, with your own sign-in,
files and chat history.

## What you get

- **Chats** that keep running when you close the page, with the same history as your terminal and VS Code.
- **A home page** with chats that need an answer, chats at work, how full your plans are, and recent chats and folders.
- **The controls you expect:** models, thinking effort, permission modes, slash commands, photos and files,
  rewind, bookmarks, search and export.
- **Chats by project:** Pocket finds the project from the files a chat works on. You can move a chat, and give a project its own
  name and colour. With a background picture, projects take their colours from it. Chats at work stand above the projects.
- **Share a chat:** tap the chat's title, then Share chat. Pocket makes a read-only page of the messages you choose. With a key for
  pub.s1d.me on the machine (`~/.config/s1d/pub.env`), it puts the page there, and you can update or remove it later.
  Without a key you save the page as a file. Messages that look like they hold a key or password start left out, but Pocket
  can miss some, so read the list first. Commands, their output and your photos are never included.
- **Pictures in replies:** Claude can show pictures from your machine in the chat. Tap one to open it.
- **Tasks and agents:** watch progress, transcripts and command output, and stop them.
- **A file browser:** upload, download, rename, cut, copy, paste, delete (to the trash, with undo), and change the working folder.
- **A terminal** that keeps running when you close the page. Typing shows at once, even when the server is slow or far away.
  Open several and swipe between them.
- **Stats:** what your chats would cost at API prices, or their tokens, per day, agent, chat and model; how full the plans of Claude and Codex are; and what the machine is doing.
- **Agents map:** on a wide screen, a live picture of every chat at work, its subagents and theirs, and what each one is doing, with your other chats below them by project. Off at first: switch it on in Settings, Layout.
- **Git:** in Stats, the repositories you work in: branch, last commit, changed files, and what is left to push or pull.
- **Speak your message:** the microphone turns speech into text in the message bar. The browser does this, and it may send
  the sound to its maker, such as Google or Apple. Browsers without it, such as Firefox, show no microphone.
- **Connectors:** see, add, sign in to and remove MCP servers.
- **Notifications** when a chat finishes or needs you.
- **Your look:** a modern design, a classic one and a glass one, light, dark and OLED, colour themes, fonts, backgrounds and sizes.
- **Battery saver:** off, on, or automatic when the phone's battery is low.
- **Installable** on a phone or laptop from the browser.

## Before you install

You need:

- Linux. With systemd, Pocket runs as a service; without it, you start it with `pocket start`
- Node.js 20 or newer, and npm
- at least one agent, installed and signed in for your user: Claude Code, or one from [Agents](#agents)
- `sudo` for a system service. Without it, the installer makes a service of your user
- Python 3, for the terminal, and `zip`, only to download whole folders

## Install

```bash
git clone <this repository> pocket-src
cd pocket-src
git checkout agents
./install.sh
```

The script copies Pocket to `~/pocket`, installs its packages, and starts a service named `pocket` on port 8123.
If the name or port is taken:

```bash
PORT=8130 SERVICE=pocket2 POCKET_DIR=~/pocket2 ./install.sh
```

You can also ask Claude Code to do it: open it in this folder and paste the prompt from
[INSTALL-PROMPT.md](INSTALL-PROMPT.md).

At the end the installer offers to turn on a tunnel and shows a QR code for your phone. You can do that later with `pocket setup`.

## Agents

| Agent | How Pocket talks to it | Sign in with |
|---|---|---|
| Claude Code | Claude Agent SDK | `claude` |
| Codex | `codex app-server` | `codex login` |
| Antigravity CLI (Google; it replaced Gemini CLI) | ACP, `agy acp` | `agy login --no-browser` |
| opencode | ACP, `opencode acp` | `opencode auth login` |
| Qwen Code | ACP, `qwen --acp` | `qwen` |
| Copilot CLI, Cursor CLI, Goose | ACP | their own command |
| llama.cpp | the chat API of `llama-server` | nothing |
| DeepSeek | the DeepSeek API | your own API key |

ACP is the [Agent Client Protocol](https://agentclientprotocol.com). Pocket finds the installed agents by itself. Choose one on the home page,
under **With**, or in the model panel. The panel shows the three you used last; **More** turns it into a wheel with all of them, also those that
still need to be installed, signed in to or given a key. A chat stays with the agent it was started with.

**Switching in a chat.** Choose another agent in a chat and Pocket asks: continue with it, start empty, or stay. If you continue, the chat stays as it is
until you send. Then a new chat opens with that agent, which gets the talk so far (long chats are shortened) and the path of a file with all of it, in
`~/.local/state/pocket/handoffs`. The old chat is not changed. What you take along goes to the service of the new agent. Photos do not go along.

**Options.** Each agent has its own page: **Options** in the model panel, or Settings, Agents. For opencode you connect providers there (a key, a sign-in, or your
own server) and choose what it asks about. For Codex it shows the account and its limits, signs you in, and has its settings. For the others it has the options that the
agent itself offers, a key where it takes one, and its commands, typed into a terminal for you. Changes to opencode and Codex go into their own settings files.

**Stats.** Each agent has its own colour in the bars; tap its mascot to see only that one. Claude Code, Codex and opencode are counted wherever you use them on this
machine, from what they write down themselves. The others are counted for the chats in Pocket. A model without a known price counts in tokens only.

**llama.cpp.** Start a server with a model that can call tools: `llama-server -m model.gguf --jinja`. Pocket looks at `http://127.0.0.1:8080`;
for another address use Settings, Agents, or `pocket llama URL`. The model gets tools to read, search and edit files and to run commands.
It reads files in the chat's folder without asking, and asks before everything else.

**DeepSeek.** It has no program of its own, so Pocket gives it the same tools and the same questions as llama.cpp. Paste a key from platform.deepseek.com in
the wheel or in Settings, Agents, or run `DEEPSEEK_API_KEY=… pocket deepseek`. The key stays in `agents.json` on your machine, readable only by you. Your messages,
and the files it reads for you, go to DeepSeek's servers.

**Another ACP agent.** Add it to `~/.local/state/pocket/agents.json`:

```json
{ "agents": [{ "id": "mine", "name": "My agent", "command": "my-agent", "args": ["acp"] }] }
```

Chats of these agents have no rewind, side questions, copies, task list or connectors. Chats you start in the agent's own terminal
interface are not listed. "Ask first" shows you every request an agent makes, but the agent decides what it asks about. opencode, for example, asks about
little until you change that on its page.

## Pairing a phone

```bash
pocket setup      # turn on a tunnel and pair
pocket pair       # a QR code for one more device
pocket devices    # who has access; pocket unpair ID takes it away
```

The same is in the app under **Devices**. A code works once, for five minutes.

| Tunnel | Address | Needs |
|---|---|---|
| `pocket tunnel cloudflare` | new at each restart, so devices pair again | nothing; `cloudflared` is downloaded after you agree |
| `POCKET_TUNNEL_TOKEN=… pocket tunnel cloudflare pocket.example.com` | always the same | a Cloudflare tunnel of your own that leads to `http://localhost:8124` |
| `pocket tunnel tailscale` | always the same | Tailscale on the machine and on the phone |
| `pocket tunnel own pocket.example.com` | always the same | your own HTTPS proxy to `127.0.0.1:8124`, with the Host header unchanged |

The tunnel leads to a second port (8124, or `POCKET_GATE_PORT`) that lets only paired devices in. With Cloudflare, the traffic is decrypted at Cloudflare on its way.
An iPhone keeps the Home screen app apart from Safari, so it can ask for a code of its own.

## Opening Pocket

Pocket's main port listens on `127.0.0.1` only and has **no sign-in of its own**. Without a tunnel, put it behind one:

| How | Address |
|---|---|
| code-server | `<your code-server address>/proxy/8123/` |
| SSH tunnel | `ssh -L 8123:127.0.0.1:8123 you@machine`, then `http://127.0.0.1:8123/` |

To add it to your phone, use the browser menu, **Add to Home screen**. Notifications and installing need HTTPS
(or `127.0.0.1`). On iPhone, notifications work only from the Home screen app.

Haptics work on Android in Chrome and other Chromium browsers. iPhones and iPads have none in any browser, because
Apple's WebKit does not let web pages vibrate the device. There, a third button of your own takes the place of the Haptics button.

## Security

**Anyone who can open Pocket can do anything your user can do on the machine.** Claude Code runs commands, and
the file browser can read and download any file your user can read.

- Never expose the main port (8123) to the internet or your network without a sign-in that only you pass.
- The server refuses connections from other sites, and from names it does not know. Without `POCKET_HOSTS` it answers only to
  `127.0.0.1` and `localhost`, which is all an SSH tunnel needs. The installer finds code-server's name when you run it in code-server's
  terminal; otherwise run it with `POCKET_HOSTS=your.address ./install.sh` (several with commas). An update keeps the names.
- Bypass permissions is set for one chat at a time and is never the default.

## Updating

```bash
cd pocket-src
git pull
./install.sh        # stops chats that are working
```

To wait for working chats instead, copy the changed files into `~/pocket` and run `sudo systemctl reload pocket`.

## Removing

```bash
sudo systemctl disable --now pocket
sudo rm /etc/systemd/system/pocket.service
rm -r ~/pocket
```

Pocket's own data (notification keys, unread marks, bookmarks, uploads, cached fonts) is in
`~/.local/state/pocket`. Your chats belong to Claude Code and stay where they are.

## How it works

| File | What it does |
|---|---|
| `server.mjs` | Starts Claude Code through the Claude Agent SDK and serves a websocket |
| `extras.mjs` | Files, rewind, usage, MCP, rules, memory, search |
| `projects.mjs` | Finds the project of each chat |
| `git.mjs` | Reads the state of your repositories. It changes nothing |
| `share.mjs`, `public/share.js` | The shared page of a chat |
| `map.mjs`, `public/map.js` | The Agents map: what runs now, and the picture of it |
| `public/pets.js` | The pixel mascots of the other agents, and the changing dot of Codex |
| `handoff.mjs` | Takes a chat along to another agent |
| `agents/` | Agents other than Claude Code: `codex.mjs`, `acp.mjs`, `llama.mjs`, `deepseek.mjs`, and their chats in `index.mjs` |
| `gate.mjs`, `public/pair.*` | The port for paired devices, pairing and the tunnel |
| `cli.mjs` | The `pocket` command |
| `push.mjs`, `public/sw.js` | Notifications |
| `gfont.mjs` | Fetches Google fonts on the server, so the page loads nothing from other sites |
| `term.mjs`, `ptyrun.py`, `public/term.*` | The terminal |
| `stats.mjs` | Costs, from Claude Code's transcripts and the prices in this file, and from `agents/used.mjs` for the other agents; machine readings |
| `public/` | The page. Plain JavaScript and CSS, no build step |

Service commands: `sudo systemctl status pocket`, `journalctl -u pocket`.
`reload` waits until no chat is working and then restarts; `restart` stops working chats at once.

After a change, run `sudo systemctl reload pocket`. An open page reloads itself once.

## Good to know

- A chat with nothing running or scheduled is unloaded after 30 minutes. Your next message resumes it.
- Each loaded chat is a Claude Code process and uses roughly 300 MB of memory.
- Settings are saved in each browser.
- Frame rate: a page cannot set the screen's rate. "High" keeps the page drawing while you use it, so a screen with a changing rate
  stays fast (it uses more battery). "60 Hz" draws animations 60 times a second; scrolling still follows the screen.
- With "Match VS Code" on, new chats use the model and effort in `~/.claude/settings.json`.
- For chats open in VS Code, Pocket lists their agents but not their background commands, and cannot stop them.
- Not covered: plugins, sandbox and Chrome settings, voice, cloud sessions and diagrams.

Pocket is a personal project and is not made or endorsed by Anthropic. Claude, Claude Code and the Clawd mascot
belong to Anthropic.
