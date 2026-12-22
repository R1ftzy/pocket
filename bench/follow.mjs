// Benchmark: what following a chat open in VS Code costs the server.
// It copies part of a real transcript into a temporary Claude config folder, starts server.mjs on it, opens the chat
// like a phone, then appends the rest of the transcript in steps, as Claude Code does while it works.
// Usage: node bench/follow.mjs <transcript.jsonl> [rounds=20] [start=0.8]
// Run it once on each branch and compare. Nothing is sent anywhere; the copy is deleted at the end.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'

const [src, rounds = 20, start = 0.8] = [process.argv[2], +process.argv[3] || 20, +process.argv[4] || 0.8]
if (!src) { console.error('Usage: node bench/follow.mjs <transcript.jsonl> [rounds] [start fraction]'); process.exit(2) }
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const WebSocket = createRequire(path.join(ROOT, 'package.json'))('ws')
const id = path.basename(src, '.jsonl'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pocket-bench-'))
const lines = fs.readFileSync(src, 'utf8').split('\n').filter(Boolean)
const first = Math.floor(lines.length * start), step = Math.ceil((lines.length - first) / rounds)
const file = path.join(tmp, 'projects', '-bench', id + '.jsonl')
fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, lines.slice(0, first).join('\n') + '\n')

const port = 18000 + Math.floor(Math.random() * 1000)
const srv = spawn(process.execPath, [...(process.env.BENCH_NODE_FLAGS || '').split(' ').filter(Boolean), 'server.mjs'], {
  cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'],
  env: { ...process.env, CLAUDE_CONFIG_DIR: tmp, POCKET_STATE: path.join(tmp, 'state'), PORT: String(port) } })
const sleep = ms => new Promise(r => setTimeout(r, ms))
const proc = () => { const s = fs.readFileSync(`/proc/${srv.pid}/stat`, 'utf8').split(') ').pop().split(' '); return { cpu: (+s[11] + +s[12]) / 100, rss: +s[21] * 4096 } }
let peak = 0; const sampler = setInterval(() => { try { peak = Math.max(peak, proc().rss) } catch {} }, 50)
const open = () => new Promise((res, rej) => {
  const w = new WebSocket(`ws://127.0.0.1:${port}/`, { headers: { origin: `http://127.0.0.1:${port}` } })
  w.on('open', () => w.send(JSON.stringify({ t: 'open', id, limit: 150 })))
  w.on('error', rej)
  w.on('message', d => { w.bytes = (w.bytes || 0) + d.length; const m = JSON.parse(d); if (m.t === 'open') { w.items = m.items; res(w) } else if (m.t === 'items' && m.id === id) w.items.push(...m.items) })
})

try {
  let w; for (let i = 0; i < 50 && !w; i++) { await sleep(200); w = await open().catch(() => null) }
  if (!w) throw new Error('server did not start')
  const idle = proc(); w.bytes = 0; peak = idle.rss
  const t0 = Date.now()
  for (let r = 0, at = first; at < lines.length; r++, at += step) {
    fs.appendFileSync(file, lines.slice(at, at + step).join('\n') + '\n')
    await sleep(2500)                                       // the server looks every 2 s
  }
  const end = proc(), fresh = await open()                  // what a phone opening the chat now would see
  const strip = a => a.map(({ at, ...x }) => JSON.stringify(x))
  const same = JSON.stringify(strip(w.items).slice(-fresh.items.length)) === JSON.stringify(strip(fresh.items))
  console.log(JSON.stringify({
    transcriptMB: +(fs.statSync(src).size / 1e6).toFixed(1), rounds, seconds: Math.round((Date.now() - t0) / 1000),
    idleRssMB: +(idle.rss / 1e6).toFixed(1), peakRssMB: +(peak / 1e6).toFixed(1), endRssMB: +(end.rss / 1e6).toFixed(1),
    cpuSeconds: +(end.cpu - idle.cpu).toFixed(2), sentToPhoneKB: Math.round(w.bytes / 1024), phoneViewCorrect: same }))
  w.close(); fresh.close()
} finally { clearInterval(sampler); srv.kill(); fs.rmSync(tmp, { recursive: true, force: true }) }
