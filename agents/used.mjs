// What the agents other than Claude Code used. Codex and opencode write it down themselves, for all their chats on this machine.
// The others do not, so Pocket notes it for the chats it runs (`note`), in agents/used.jsonl.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// USD per million tokens: input, output, input from the cache; `1` at the end: twice as much for input and half as much again for output when
// a request has more than 272,000 tokens. From platform.openai.com/docs/pricing and models.dev on 2026-12-30.
// Raise RATES when this changes, so old numbers are worked out again.
const RATES = 1
const OPENAI = {
  'gpt-6.3-astra': [8, 40, .4, 1], 'gpt-6.2-astra': [8, 40, .4, 1], 'gpt-6-astra': [10, 50, 1, 1], 'gpt-6.2-sol': [2, 10, .1, 1], 'gpt-6.1-sol': [2, 10, .1, 1], 'gpt-6-sol': [2, 10, .2, 1], 'gpt-6.1-terra': [1, 5, .05, 1], 'gpt-6-luna': [.1, .5, .01, 1],
  'gpt-5.6': [5, 30, .5, 1], 'gpt-5.6-sol': [5, 30, .5, 1], 'gpt-5.6-terra': [2, 12, .2, 1], 'gpt-5.6-luna': [.2, 1.2, .02, 1], 'gpt-5.5': [5, 30, .5, 1], 'gpt-5.4': [2.5, 15, .25, 1], 'gpt-5.4-mini': [.75, 4.5, .075], 'gpt-5.4-nano': [.2, 1.25, .02], 'gpt-5.3-codex': [1.75, 14, .175], 'gpt-5.2': [1.75, 14, .175], 'gpt-5.1': [1.25, 10, .125],
}
// From api-docs.deepseek.com on 2026-12-30. Twice as much on weekdays from 1 to 4 and from 6 to 10 UTC. (Chinese holidays are cheaper too; that is not known here.)
const DEEPSEEK = { flash: [.15, .6, .003], pro: [.66, 1.98, .022] }
// `u`: in (without the cache), made (written to the cache), read (from the cache), out. No known price: null.
export function price(model, u, at = Date.now()) {
  const m = String(model || '').toLowerCase(), made = u.made || 0, all = u.in + made + u.read
  if (/^deepseek/.test(m)) { const p = DEEPSEEK[/pro/.test(m) ? 'pro' : 'flash'], d = new Date(at), h = d.getUTCHours(), busy = d.getUTCDay() % 6 && (h >= 1 && h < 4 || h >= 6 && h < 10); return ((u.in + made) * p[0] + u.out * p[1] + u.read * p[2]) / 1e6 * (busy ? 2 : 1) }
  const p = OPENAI[m] || OPENAI[m.replace(/-\d{4}-\d\d-\d\d$/, '')]; if (!p) return null
  const long = p[3] && all > 272e3; return ((u.in + made * 1.25) * p[0] * (long ? 2 : 1) + u.out * p[1] * (long ? 1.5 : 1) + u.read * p[2] * (long ? 2 : 1)) / 1e6
}

// One line for each message: when, which agent, which chat, how much. Only you may read it.
const file = STATE => path.join(STATE, 'agents', 'used.jsonl')
export function note(STATE, x) { try { fs.appendFileSync(file(STATE), JSON.stringify(x) + '\n', { mode: 0o600 }) } catch (e) { console.warn('usage could not be saved:', e.message) } }

const names = d => { try { return fs.readdirSync(d, { withFileTypes: true }) } catch { return [] } }
const lines = function* (f, from, to) {
  const fd = fs.openSync(f, 'r'), b = Buffer.alloc(4 << 20); let rest = Buffer.alloc(0)
  try { for (let at = from, n; at < to && (n = fs.readSync(fd, b, 0, b.length, at)); at += n) { const s = Buffer.concat([rest, b.subarray(0, n)]), nl = s.lastIndexOf(10); if (nl < 0) { rest = s; continue } rest = Buffer.from(s.subarray(nl + 1)); yield [s.subarray(0, nl).toString('utf8').split('\n'), nl + 1] } } finally { fs.closeSync(fd) }
}
// Codex: a file for each chat, with the running total after each answer. The same total comes more than once, so only what is added counts.
function codex(old, add, called) {
  const root = process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), out = {}
  const walk = d => names(d).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : /^rollout-.*\.jsonl$/.test(e.name) ? [path.join(d, e.name)] : [])
  for (const f of [...walk(path.join(root, 'sessions')), ...walk(path.join(root, 'archived_sessions'))]) {
    let size; try { size = fs.statSync(f).size } catch { continue }
    const id = f.match(/([0-9a-f-]{36})\.jsonl$/)?.[1] || path.basename(f); let x = old[f]; if (!x || x.off > size) x = { id, off: 0, cwd: '', model: '', was: null, rows: [] }
    if (x.off < size) for (const [l, n] of lines(f, x.off, size)) {
      x.off += n
      for (const s of l) {
        if (!s.includes('"token_count"') && !s.includes('"turn_context"') && !s.includes('"session_meta"')) continue
        let m; try { m = JSON.parse(s) } catch { continue } const p = m.payload || {}
        if (m.type === 'session_meta') { x.cwd ||= p.cwd || ''; continue } if (m.type === 'turn_context') { x.model = p.model || x.model; continue }
        const t = p.type === 'token_count' && p.info?.total_token_usage; if (!t) continue
        const w = x.was && t.total_tokens >= x.was.total_tokens ? x.was : null, d = k => (t[k] || 0) - (w?.[k] || 0); x.was = t; if (!d('total_tokens')) continue
        const read = d('cached_input_tokens'), made = d('cache_write_input_tokens'), u = { in: Math.max(0, d('input_tokens') - read - made), made, read, out: d('output_tokens') }
        x.rows.push([`${m.timestamp}:${t.total_tokens}`, Date.parse(m.timestamp) || 0, x.model, price(x.model, u), u.in + made, u.out, read])
      }
    }
    out[f] = x
  }
  // A copy of a chat starts with the lines of the first one: those count once, for the chat that is older.
  const seen = new Set(); for (const x of Object.values(out).sort((a, b) => (a.rows[0]?.[1] || 0) - (b.rows[0]?.[1] || 0))) { called(x.id, x.cwd ? `Codex in ${path.basename(x.cwd) || x.cwd}` : 'Codex'); for (const r of x.rows) if (!seen.has(r[0])) { seen.add(r[0]); add('codex', x.id, ...r.slice(1)) } }
  return out
}
// opencode: a database, with tokens and cost for each answer. What a helper agent used goes to the chat that started it.
async function opencode(add, called) {
  const f = path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local/share'), 'opencode', 'opencode.db'); if (!fs.existsSync(f)) return false
  let db; try {
    db = new (await import('node:sqlite')).DatabaseSync(f, { readOnly: true }); const up = new Map()
    for (const s of db.prepare('SELECT id, parent_id, title FROM session').all()) { up.set(s.id, s.parent_id); called(s.id, s.title) }
    const top = id => { for (let i = 0; i < 20 && up.get(id); i++) id = up.get(id); return id }, g = k => `json_extract(data,'$.${k}')`
    for (const r of db.prepare(`SELECT session_id s, time_created t, ${g('modelID')} m, ${g('cost')} c, ${g('tokens.input')} i, ${g('tokens.output')} o, ${g('tokens.reasoning')} h, ${g('tokens.cache.read')} r, ${g('tokens.cache.write')} w FROM message WHERE ${g('role')}='assistant'`).all())
      if (r.i || r.o || r.h || r.r || r.w) add('opencode', top(r.s), r.t, r.m || '', r.c ?? null, (r.i || 0) + (r.w || 0), (r.o || 0) + (r.h || 0), r.r || 0)
    return true
  } catch (e) { console.warn('opencode:', e.message); return false } finally { try { db?.close() } catch {} }
}

// Calls `add(agent, chat, at, model, cost, in, out, read)` for each answer, and `called(chat, name)` for chats that Pocket does not know. `old`: what an earlier call gave back.
export async function others(STATE, old, add, called) {
  let mine = {}; try { mine = JSON.parse(fs.readFileSync(path.join(STATE, 'agents', 'index.json'), 'utf8')).chats || {} } catch {}
  const here = new Map(Object.entries(mine).filter(([, c]) => c.remote).map(([id, c]) => [c.remote, id])), to = (a, c, ...r) => add(a, here.get(c) || c, ...r), say = (c, n) => here.has(c) || called(c, n)
  const files = codex(old?.v === RATES ? old.files : {}, to, say), own = await opencode(to, say)
  try { for (const l of fs.readFileSync(file(STATE), 'utf8').split('\n')) if (l) try { const x = JSON.parse(l); if (x.agent !== 'opencode' || !own) add(x.agent, x.chat, x.t, x.model || '', x.cost, x.in, x.out, x.read) } catch {} } catch {}
  return { v: RATES, files }
}
