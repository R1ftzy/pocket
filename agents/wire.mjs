// JSON messages, one per line, over a program's stdin and stdout. Codex's app-server and the Agent Client Protocol both speak this way.
import { spawn } from 'node:child_process'

const LINE = 64 << 20
export class Wire {
  // asked(method, params) answers requests from the program, told(method, params) gets its notices, ended(error) is called once.
  constructor({ cmd, args = [], cwd, env, name, plain, asked, told, ended }) {
    this.n = 0; this.waits = new Map(); this.err = ''; this.name = name; this.plain = plain; this.over = false
    const p = this.p = spawn(cmd, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], detached: true })
    const end = why => {
      if (this.over) return; this.over = true
      const e = new Error(`${name} stopped${why ? `: ${why}` : ''}${this.err ? '\n' + this.err : ''}`)
      for (const w of this.waits.values()) w.no(e); this.waits.clear(); ended?.(this.shut ? null : e)
    }
    this.end = end
    p.on('error', e => end(e.code === 'ENOENT' ? `${cmd} was not found` : e.message))
    p.on('close', c => end(c ? `code ${c}` : ''))
    p.stdin.on('error', () => {})
    p.stderr.setEncoding('utf8').on('data', d => { this.err = (this.err + d).replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').slice(-800) })
    let rest = []; let size = 0
    p.stdout.setEncoding('utf8').on('data', d => {
      const l = d.split('\n')
      if (l.length === 1) { rest.push(d); size += d.length; if (size > LINE) { this.close(); end('it sent a message that is too large') } return }
      rest.push(l[0]); const first = rest.join(''), last = l.pop(); rest = [last]; size = last.length
      for (const x of [first, ...l.slice(1)]) this.got(x, asked, told)
    })
  }
  write(m) { if (!this.over) this.p.stdin.write(JSON.stringify(this.plain ? m : { jsonrpc: '2.0', ...m }) + '\n') }
  async got(line, asked, told) {
    let m; try { m = JSON.parse(line) } catch { return }          // some programs print a greeting first
    if (!m || typeof m !== 'object') return
    if (m.method == null) {
      const w = this.waits.get(m.id); if (!w) return; this.waits.delete(m.id)
      if (m.error) w.no(Object.assign(new Error(m.error.message || 'Unknown error'), { code: m.error.code, data: m.error.data })); else w.ok(m.result)
    } else if (m.id == null) { try { told?.(m.method, m.params || {}) } catch (e) { console.warn(this.name, m.method, e.message) } }
    else try { this.write({ id: m.id, result: await asked(m.method, m.params || {}) ?? null }) } catch (e) { this.write({ id: m.id, error: { code: e.code === -32601 ? -32601 : -32000, message: e.message } }) }
  }
  call(method, params = {}, ms) {
    if (this.over) return Promise.reject(new Error(`${this.name} is not running`))
    const id = ++this.n
    return new Promise((ok, no) => {
      const t = ms && setTimeout(() => { this.waits.delete(id); no(new Error(`${this.name} did not answer`)) }, ms)
      this.waits.set(id, { ok: v => { clearTimeout(t); ok(v) }, no: e => { clearTimeout(t); no(e) } }); this.write({ id, method, params })
    })
  }
  tell(method, params) { this.write(params === undefined ? { method } : { method, params }) }
  // The program and everything it started: CLIs installed with npm are often a small program that starts the real one.
  close() {
    if (this.shut) return; this.shut = true
    const kill = s => { try { process.kill(-this.p.pid, s) } catch {} }
    try { this.p.stdin.end() } catch {}
    if (this.p.pid) { kill('SIGTERM'); setTimeout(() => kill('SIGKILL'), 3000).unref() }
  }
}
export const unknown = m => Object.assign(new Error(`Pocket does not support ${m}`), { code: -32601 })

// A unified diff as the pairs of old and new text that the page draws.
export function hunks(diff) {
  const out = []; let h = null
  for (const l of String(diff || '').split('\n')) {
    if (l.startsWith('@@')) { h = { a: [], b: [] }; out.push(h) } else if (!h) continue
    else if (l[0] === '-') h.a.push(l.slice(1)); else if (l[0] === '+') h.b.push(l.slice(1))
    else if (l[0] === ' ') { h.a.push(l.slice(1)); h.b.push(l.slice(1)) }
  }
  return out.map(h => ({ old_string: h.a.join('\n'), new_string: h.b.join('\n') }))
}
