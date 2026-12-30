// Terminals. Each runs in the service, so closing the page leaves it running; opening it again shows what it printed meanwhile.
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'

const HERE = import.meta.dirname, KEEP = 512 << 10, MAX = 8
export const terms = new Map()
const kids = pid => { try { return fs.readFileSync(`/proc/${pid}/task/${pid}/children`, 'utf8').trim().split(' ').filter(Boolean) } catch { return [] } }

// Two terminals in the same folder get different names: work, work 2.
const free = t => { const used = new Set([...terms.values()].map(x => x.title)); let n = 1, s = t; while (used.has(s)) s = `${t} ${++n}`; return s }

export class Term {
  constructor({ cwd, title, cmd, env, cols = 80, rows = 24, chat, type }) {
    if (terms.size >= MAX) throw new Error(`Up to ${MAX} terminals can be open. Close one first`)
    this.id = randomUUID(); this.cwd = cwd; this.title = free(title); this.chat = chat; this.buf = []; this.len = 0; this.clients = new Set(); this.at = this.started = Date.now(); this.pid = 0; this.over = null
    this.p = spawn('python3', ['-u', path.join(HERE, 'ptyrun.py'), cols, rows, cwd, ...cmd].map(String), { env: { ...env, TERM: 'xterm-256color', COLORTERM: 'truecolor', LANG: env.LANG || 'C.UTF-8' }, stdio: ['pipe', 'pipe', 'pipe', 'pipe'] })
    this.p.stdout.on('data', b => { this.at = Date.now(); this.buf.push(b); this.len += b.length; while (this.len > KEEP && this.buf.length > 1) this.len -= this.buf.shift().length
      let full = false; for (const w of this.clients) { if (w.asleep) { if (w.missed) { w.missed.push(b); w.missedSize += b.length; if (w.missedSize > KEEP) w.missed = null } continue } w.send(b); if (w.bufferedAmount > 4 << 20) full = true }
      if (full) { this.p.stdout.pause(); setTimeout(() => this.p.stdout.resume(), 200) } })
    let err = ''; this.p.stderr.on('data', b => { err += b; this.pid ||= parseInt(err) || 0 })
    for (const s of [this.p.stdin, this.p.stdio[3]]) s.on('error', () => {})
    this.p.on('error', e => this.end(`Python 3 is needed for the terminal (${e.message})`)); this.p.on('close', c => this.end('', c))
    terms.set(this.id, this)
    // `type`: a command that is typed and left there. It waits until the shell has shown its prompt, and never presses Enter.
    if (type) { const t0 = Date.now(), t = setInterval(() => { if (this.over) return clearInterval(t); if (!(this.len && Date.now() - this.at > 350) && Date.now() - t0 < 5000) return; clearInterval(t); this.p.stdin.write(String(type).replace(/[\x00-\x1f\x7f]/g, ' ')) }, 100) }
  }
  end(why, code) { if (this.over) return; this.over = { why, code }; for (const w of this.clients) w.send(JSON.stringify({ over: why || `Ended${code ? ` with code ${code}` : ''}` })); terms.delete(this.id) }
  get busy() { return !!this.pid && kids(this.pid).length > 0 }          // something runs in the shell
  info() { return { id: this.id, title: this.title, cwd: this.cwd, busy: this.busy, started: this.started, chat: this.chat } }
  join(w) {
    this.clients.add(w); const all = () => { w.send(JSON.stringify({ hello: this.info() })); if (this.len) w.send(Buffer.concat(this.buf)); w.send(JSON.stringify({ ready: 1 })) }; all()
    w.on('message', raw => { let m; try { m = JSON.parse(raw) } catch { return } this.at = Date.now()
      if (typeof m.k === 'string') this.p.stdin.write(m.k); else if (Array.isArray(m.size)) { const [c, r] = m.size.map(x => Math.min(500, Math.max(2, x | 0))); this.p.stdio[3].write(`${c} ${r}\n`) } // A terminal nobody sees gets nothing; when it is seen again it gets what it missed.
      else if (m.see === 0) { if (!w.asleep) { w.asleep = true; w.missed = []; w.missedSize = 0 } } else if (m.see === 1) { if (w.asleep) { w.asleep = false; const x = w.missed; w.missed = null; if (!x) all(); else if (x.length) w.send(Buffer.concat(x)) } }
      else if (m.ping) w.send(JSON.stringify({ pong: m.ping })) })
    w.on('close', () => this.clients.delete(w)); w.on('error', () => {})
  }
  close() { this.p.kill('SIGTERM'); setTimeout(() => { if (!this.over) { try { process.kill(this.pid, 'SIGKILL') } catch {} this.p.kill('SIGKILL') } }, 1500).unref() }
}
// A terminal nobody looked at for a day, with nothing running in it, is closed.
setInterval(() => { for (const t of terms.values()) if (!t.clients.size && !t.busy && Date.now() - t.at > 24 * 3600e3) t.close() }, 600e3).unref()
