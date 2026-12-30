// What Claude Code used, read from its own transcripts, what the other agents used (agents/used.mjs), and what the machine is doing.
// Run as a program it does the reading, so the server stays quick and small: node stats.mjs <claude config> <cache file> <state folder>
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { execFile } from 'node:child_process'
import { others } from './agents/used.mjs'

// USD per million tokens: input, output, cache read, cache write for 5 minutes, cache write for 1 hour, and how much more fast mode costs.
// From platform.claude.com/docs/en/about-claude/pricing on 2026-12-22. Raise RATES when this changes, so old numbers are worked out again.
const RATES = 1
const P = (i, o, r, fast = 1) => ({ i, o, r, w: i * 1.25, h: i * 2, fast })
const PRICES = [
  [/^claude-(fable|mythos)-5-2/, P(8, 40, .2, 2)], [/^claude-(fable|mythos)-5-1/, P(10, 50, .25)], [/^claude-(fable|mythos)-5(?!-\d\b)/, P(10, 50, 1)],
  [/^claude-opus-5-[56]/, P(4, 20, .2, 2)], [/^claude-opus-5(?!-\d\b)/, P(5, 25, .5, 2)], [/^claude-opus-4-[5678]/, P(5, 25, .5)], [/^claude-opus-4/, P(15, 75, 1.5)],
  [/^claude-sonnet-5-[56]/, P(2, 10, .1)], [/^claude-sonnet-5(?!-\d\b)/, P(2, 10, .2)], [/^claude-sonnet-4/, P(3, 15, .3)],
  [/^claude-haiku-5-5/, P(.1, .5, .01), P(.5, 2.5, .05)], [/^claude-haiku-4-5/, P(1, 5, .1)],
]
export function cost(model, u) {
  const row = PRICES.find(p => p[0].test(model)); if (!row) return null
  const read = u.cache_read_input_tokens || 0, made = u.cache_creation_input_tokens || 0, h = u.cache_creation?.ephemeral_1h_input_tokens || 0, inp = u.input_tokens || 0
  const p = row[2] && inp + read + made > 100e3 ? row[2] : row[1]
  return (inp * p.i + (u.output_tokens || 0) * p.o + read * p.r + (made - h) * p.w + h * p.h) / 1e6 * (u.speed === 'fast' ? p.fast : 1) + (u.server_tool_use?.web_search_requests || 0) * .01
}
const day = t => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

async function scan(config, cacheFile, STATE) {
  let old = {}, was = null; try { const c = JSON.parse(fs.readFileSync(cacheFile, 'utf8')); was = c.others; if (c.v === RATES && c.tz === new Date().getTimezoneOffset()) old = c.files } catch {}
  const files = {}, root = path.join(config, 'projects'), names = d => { try { return fs.readdirSync(d) } catch { return [] } }
  const read = (file, chat) => {
    let st; try { st = fs.statSync(file) } catch { return }
    let f = old[file]; if (!f || f.off > st.size) f = { chat, off: 0, msgs: {} }
    if (f.off < st.size) {
      const fd = fs.openSync(file, 'r'); let rest = Buffer.alloc(0); const b = Buffer.alloc(4 << 20)
      try {
        for (let at = f.off, n; (n = fs.readSync(fd, b, 0, b.length, at)); at += n) {
          let s = Buffer.concat([rest, b.subarray(0, n)]), nl = s.lastIndexOf(10); if (nl < 0) { rest = s; continue }
          rest = Buffer.from(s.subarray(nl + 1)); f.off += nl + 1
          for (const l of s.subarray(0, nl).toString('utf8').split('\n')) {
            if (!l.includes('"usage"') || !l.includes('"type":"assistant"')) continue
            let m; try { m = JSON.parse(l) } catch { continue }
            const u = m.message?.usage; if (m.type !== 'assistant' || !u || !m.message.id || m.message.model === '<synthetic>') continue
            // A reply is saved once per part with the same id; the last one has the full count.
            f.msgs[m.message.id] = [Date.parse(m.timestamp) || 0, m.message.model, cost(m.message.model, u), (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0), u.output_tokens || 0, u.cache_read_input_tokens || 0]
          }
        }
      } finally { fs.closeSync(fd) }
    }
    files[file] = f
  }
  for (const p of names(root)) for (const n of names(path.join(root, p))) {
    if (n.endsWith('.jsonl')) read(path.join(root, p, n), n.slice(0, -6))
    else for (const a of names(path.join(root, p, n, 'subagents'))) if (/^agent-.*\.jsonl$/.test(a)) read(path.join(root, p, n, 'subagents', a), n)
  }
  // A copied chat repeats the replies of the original: each reply counts once, for the oldest chat that has it.
  const seen = new Set(), days = {}, agents = {}, models = {}, chats = {}, called = new Map(), now = Date.now(), today = day(now), unknown = {}
  // `days` has [cost, tokens] for each day, agent and model.
  const add = (agent, chat, t, model, c, i, o, r) => {
    const n = i + o + r, k = agent + '/' + model, d = (days[day(t)] ??= {})[agent] ??= {}, x = d[model] ??= [0, 0]; x[0] += c || 0; x[1] += n; if (c == null) (unknown[agent] ??= {})[model] = 1
    const ch = chats[chat] ??= { agent, cost: 0, today: 0, hour: 0, tokens: 0, ttoday: 0, thour: 0, at: 0 }, m = models[k] ??= { agent, model, cost: 0, tokens: 0, out: 0, month: 0, tmonth: 0 }, a = agents[agent] ??= { cost: 0, tokens: 0 }
    for (const y of [ch, m, a]) { y.cost += c || 0; y.tokens += n } m.out += o; if (now - t < 30 * 864e5) { m.month += c || 0; m.tmonth += n }
    ch.at = Math.max(ch.at, t); if (day(t) === today) { ch.today += c || 0; ch.ttoday += n } if (now - t < 3600e3) { ch.hour += c || 0; ch.thour += n }
  }
  const first = f => { for (const k in f.msgs) return f.msgs[k][0]; return Infinity }
  for (const f of Object.values(files).sort((a, b) => first(a) - first(b))) for (const [id, [t, model, c, i, o, r]] of Object.entries(f.msgs)) if (!seen.has(id)) { seen.add(id); add('claude', f.chat, t, model, c, i, o, r) }
  const rest = STATE ? await others(STATE, was, add, (c, n) => called.set(c, n)) : null; for (const [c, n] of called) if (chats[c]) chats[c].name = n
  fs.mkdirSync(path.dirname(cacheFile), { recursive: true, mode: 0o700 }); fs.writeFileSync(cacheFile + '.tmp', JSON.stringify({ v: RATES, tz: new Date().getTimezoneOffset(), files, others: rest }), { mode: 0o600 }); fs.renameSync(cacheFile + '.tmp', cacheFile)
  return { at: now, today, days, agents, models: Object.values(models), chats, unknown: Object.fromEntries(Object.entries(unknown).map(([a, m]) => [a, Object.keys(m)])) }
}
if (process.argv[1] === import.meta.filename) process.stdout.write(JSON.stringify(await scan(...process.argv.slice(2))))

let going, last
export function usage(config, cacheFile, STATE) {
  if (last && Date.now() - last.at < 15e3) return Promise.resolve(last)
  return going ??= new Promise((y, n) => execFile(process.execPath, ['--no-warnings=ExperimentalWarning', import.meta.filename, config, cacheFile, STATE], { maxBuffer: 64 << 20, timeout: 120e3 }, (e, out) => { going = null; if (e) return n(new Error('The usage could not be read')); try { y(last = JSON.parse(out)) } catch (x) { n(x) } }))
}

// ---------- the machine ----------
const cpu = () => { let idle = 0, all = 0; for (const c of os.cpus()) { for (const k in c.times) all += c.times[k]; idle += c.times.idle } return { idle, all } }
const HZ = 100; let was = null, procs = new Map()
export async function machine(config) {
  const now = Date.now(), c = cpu(), mem = {}; for (const l of fs.readFileSync('/proc/meminfo', 'utf8').split('\n')) { const m = l.match(/^(\w+):\s+(\d+)/); if (m) mem[m[1]] = m[2] * 1024 }
  const load = was && c.all > was.c.all ? 100 * (1 - (c.idle - was.c.idle) / (c.all - was.c.all)) : null, gap = was ? (now - was.at) / 1000 : 0
  const who = {}; try { for (const n of fs.readdirSync(path.join(config, 'sessions'))) if (/^\d+\.json$/.test(n)) try { const s = JSON.parse(fs.readFileSync(path.join(config, 'sessions', n), 'utf8')); who[s.pid] = s.sessionId } catch {} } catch {}
  const rows = [], next = new Map(), all = new Map()
  for (const p of fs.readdirSync('/proc')) { if (!/^\d+$/.test(p)) continue; try { const s = fs.readFileSync(`/proc/${p}/stat`, 'utf8'), f = s.slice(s.lastIndexOf(')') + 2).split(' '); all.set(+p, { pid: +p, up: +f[1], ticks: +f[11] + +f[12], rss: f[21] * 4096, name: s.slice(s.indexOf('(') + 1, s.lastIndexOf(')')) }) } catch {} }
  const down = new Map(); for (const x of all.values()) down.set(x.up, [...(down.get(x.up) || []), x])
  const tree = x => [x, ...(down.get(x.pid) || []).flatMap(tree)]
  const add = (x, about) => { if (!x) return; const t = about.self ? [x] : tree(x), ticks = t.reduce((n, y) => n + y.ticks, 0), old = procs.get(x.pid); next.set(x.pid, ticks); rows.push({ pid: x.pid, ...about, mem: t.reduce((n, y) => n + y.rss, 0), cpu: old != null && gap ? Math.max(0, (ticks - old) / HZ / gap * 100) : null }) }
  add(all.get(process.pid), { self: true }); for (const [pid, chat] of Object.entries(who)) add(all.get(+pid), { chat })
  let disk = null; try { const s = await fs.promises.statfs(os.homedir()); disk = { used: (s.blocks - s.bfree) * s.bsize, total: s.blocks * s.bsize } } catch {}
  was = { c, at: now }; procs = next
  return { cpu: load, cores: os.cpus().length, mem: { used: mem.MemTotal - mem.MemAvailable, total: mem.MemTotal }, swap: { used: mem.SwapTotal - mem.SwapFree || 0, total: mem.SwapTotal || 0 }, disk, load: os.loadavg()[0], up: os.uptime(), rows }
}
