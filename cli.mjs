#!/usr/bin/env node
// The `pocket` command: set up, pair a device, and see what is going on. It talks to the running Pocket on this machine.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import readline from 'node:readline/promises'
import { fileURLToPath } from 'node:url'
import WebSocket from 'ws'
import { found, known } from './agents/index.mjs'
import { qr } from './gate.mjs'

const PORT = Number(process.env.PORT || 8123), STATE = process.env.POCKET_STATE || path.join(os.homedir(), '.local/state/pocket')
const [cmd = 'help', ...args] = process.argv.slice(2), out = s => console.log(s), tty = process.stdin.isTTY && process.stdout.isTTY

let ws, n = 0; const waits = new Map()
async function link() {
  if (ws) return
  const w = new WebSocket(`ws://127.0.0.1:${PORT}/ws`, { origin: `http://127.0.0.1:${PORT}` })
  await new Promise((ok, no) => { w.once('open', ok); w.once('error', () => no(new Error(`Pocket is not running on port ${PORT}. Start it with: pocket start   (or: sudo systemctl start pocket)`))) })
  w.on('message', d => { const m = JSON.parse(d); if (m.t === 're') { const x = waits.get(m.r); waits.delete(m.r); m.error ? x?.no(new Error(m.error)) : x?.ok(m.data) } }); w.on('error', () => {})
  w.on('close', () => { for (const x of waits.values()) x.no(new Error('Pocket closed the connection')) }); ws = w
}
async function ask(what, a = {}) { await link(); return new Promise((ok, no) => { const r = ++n; waits.set(r, { ok, no }); ws.send(JSON.stringify({ t: 'rpc', r, do: what, a })) }) }

// Two rows of the picture in one line of text. Drawn dark on light, whatever the colours of the terminal are.
function draw(url) {
  const m = qr(url), size = m.length + 4, at = (y, x) => m[y - 2]?.[x - 2] ?? false; let s = ''
  for (let y = 0; y < size; y += 2) { s += '\x1b[30;107m'; for (let x = 0; x < size; x++) { const a = at(y, x), b = at(y + 1, x); s += a && b ? '█' : a ? '▀' : b ? '▄' : ' ' } s += '\x1b[0m\n' }
  return s
}
async function pair() {
  const g = await ask('gate'); if (g.kind === 'off') { if (!tty) throw new Error('Turn on a tunnel first: pocket tunnel cloudflare'); await choose() }
  for (let i = 0; i < 25; i++) { const x = await ask('gate'); if (x.up) break; if (x.kind === 'off') return; if (x.error) throw new Error(x.error); await new Promise(r => setTimeout(r, 1000)) }
  const o = await ask('pair'), had = new Set((await ask('gate')).devices.map(d => d.id))
  out('\nPoint the camera of your phone at this:\n'); out(draw(o.url)); out(`Or open  ${o.site}\nand type  ${o.code}\n\nThe code works once, for five minutes. A paired device can do anything your user can do here.`)
  if (!tty) return
  out('Waiting for the device… (Ctrl+C to stop)')
  while (Date.now() < o.until) { await new Promise(r => setTimeout(r, 1500)); const d = (await ask('gate')).devices.find(x => !had.has(x.id)); if (d) return out(`Paired: ${d.name}`) }
  out('The code is too old now. Run `pocket pair` again.')
}
async function tunnel(kind, name) {
  if (kind === 'cloudflare') { const g = await ask('gate'); if (!g.have.cloudflared) { if (!await yes('This needs cloudflared (about 40 MB) from github.com/cloudflare. Download it?')) return; out('Downloading…'); await ask('tunnel', { kind: 'get' }) } }
  let token; if (kind === 'cloudflare' && name) { token = process.env.POCKET_TUNNEL_TOKEN; if (!token) throw new Error('Put the token of the tunnel in POCKET_TUNNEL_TOKEN') }
  const g = await ask('tunnel', { kind, name, token }); if (kind === 'off') return out('The tunnel is off.')
  out(g.up ? `Pocket is at ${g.url}   (paired devices only)` : `The tunnel is not up yet${g.error ? ': ' + g.error : ''}. Look again with: pocket status`); if (!g.fixed) out('This address changes when Pocket restarts; devices then pair again.')
  if (kind === 'own') out(`Point your proxy at 127.0.0.1:${g.port}, and pass the Host header on unchanged.`)
}
let rl; const question = async q => { rl ??= readline.createInterface({ input: process.stdin, output: process.stdout }); return (await rl.question(q)).trim() }
const yes = async q => args.includes('--yes') || tty && /^y/i.test(await question(q + ' [y/N] '))
async function choose() {
  out('\nHow should your phone reach Pocket?\n  1  Cloudflare   works anywhere, no account; the address changes at each restart\n  2  Tailscale    always the same address; needs the Tailscale app on the phone\n  3  Not now')
  const k = { 1: 'cloudflare', 2: 'tailscale' }[await question('Choose 1, 2 or 3: ')]; if (k) await tunnel(k)
}
async function agents() {
  const here = await found(STATE); out('Agents on this machine:')
  for (const a of [{ name: 'Claude Code', cmd: process.env.CLAUDE_BIN || path.join(os.homedir(), '.local/bin/claude') }].filter(a => fs.existsSync(a.cmd)).concat(here)) out(`  ${a.name.padEnd(14)}${a.cmd || a.url}`)
  const not = known(STATE).filter(a => !here.some(h => h.id === a.id)); if (not.length) out(`Not found: ${not.map(a => a.name).join(', ')}`)
}
const COMMANDS = {
  async start() { await import('./server.mjs'); return 'stay' },
  async setup() { await agents(); if (!tty) return out('\nNext: pocket tunnel cloudflare, then pocket pair'); const g = await ask('gate'); if (g.kind === 'off') await choose(); if ((await ask('gate')).kind !== 'off') await pair() },
  pair, agents,
  async tunnel() { const [k, name] = args.filter(a => !a.startsWith('--')); if (!k) throw new Error('Say which: pocket tunnel cloudflare | tailscale | own NAME | off'); await tunnel(k, name) },
  async devices() { const d = (await ask('gate')).devices; out(d.length ? d.map(x => `${x.id}  ${x.name}${x.on ? '  (connected)' : ''}  last here ${new Date(x.seen).toLocaleString()}`).join('\n') : 'No paired devices.') },
  async unpair() { if (!args[0]) throw new Error('Give the id from: pocket devices'); await ask('unpair', { device: args[0] }); out('Removed. That device has no access any more.') },
  async llama() { const r = await ask('llama', { url: args[0] || '', key: process.env.LLAMA_API_KEY || '' }); out(args[0] ? `llama.cpp is at ${r.llama.url}` : 'The address of llama.cpp was cleared.') },
  async deepseek() { const key = process.env.DEEPSEEK_API_KEY || (args[0] === 'off' ? '' : null); if (key == null) throw new Error('Give the key in the environment: DEEPSEEK_API_KEY=… pocket deepseek. To forget it: pocket deepseek off'); await ask('deepseek', { key: args[0] === 'off' ? '' : key }); out(args[0] === 'off' ? 'The DeepSeek key was removed.' : 'DeepSeek is ready.') },
  async status() { const g = await ask('gate'); out(`Pocket: running on 127.0.0.1:${PORT}\nTunnel: ${g.kind}${g.kind === 'off' ? '' : g.up ? ', up' : ', not up'}${g.url ? '  ' + g.url : ''}${g.error ? '\n  ' + g.error : ''}\nDevices: ${g.devices.length}`) },
  help() { out(`pocket setup                 find agents, turn on a tunnel, pair a phone
pocket pair                  show a QR code for a new device
pocket devices               the paired devices
pocket unpair ID             take a device's access away
pocket tunnel KIND           cloudflare, tailscale, own NAME, or off
pocket agents                the agents on this machine
pocket llama URL             the address of your llama.cpp server
pocket deepseek              use DeepSeek, with the key in DEEPSEEK_API_KEY
pocket status                what is running
pocket start                 run Pocket here, without a service`) },
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let stay = false; try { const f = Object.hasOwn(COMMANDS, cmd) ? COMMANDS[cmd] : null; if (!f) { COMMANDS.help(); process.exitCode = 1 } else stay = await f() === 'stay' } catch (e) { console.error(e.message); process.exitCode = 1 }
  if (!stay) { rl?.close(); ws?.close(); setTimeout(() => process.exit(), 200).unref() }
}
