# Install Pocket with Claude Code

Open Claude Code in this folder and paste:

```
Install Pocket from this folder for me.

1. Read install.sh and README.md first, and tell me in two or three lines what the script will change on this machine.
2. Check what it needs: Node.js 20 or newer, npm, Claude Code installed and signed in for my user, systemd, and sudo.
   If something is missing, tell me how to fix it and stop.
3. If a service called "pocket" or port 8123 is already in use, ask me before choosing another name or port
   (the script takes SERVICE=..., PORT=... and POCKET_DIR=...).
4. Run ./install.sh and show me its output.
5. Check that the service is active and that the page loads on 127.0.0.1.
6. Give me the address to open, and tell me how to add it to my phone's home screen.
Do not change anything outside the install folder and the service file without asking me.
```
