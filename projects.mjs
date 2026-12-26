// Which project a chat belongs to. A chat in a project folder belongs to that project. A chat in a folder that only holds
// projects (such as ~/work) belongs to the one whose files it touched most; when it touched none, to the one its title names.
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'

// First words that say what a folder is, not which project it is part of: web-racer and web-scrobbler are two projects.
const PLAIN = new Set(['web', 'app', 'apps', 'test', 'tests', 'demo', 'new', 'old', 'my', 'the', 'api', 'tmp', 'copy', 'data', 'site', 'preview', 'project', 'backup'])
const FRESH = 10 * 60e3, GROWN = 256 << 10

export function projects({ HOME, CONFIG, file, changed }) {
  let seen = {}; try { seen = JSON.parse(fs.readFileSync(file, 'utf8')) } catch {}
  const dirs = new Map(), queue = new Map(), tried = new Map(); let working = false

  // The folders in a folder, and whether it only holds projects: no repo itself, and two or more repos in it.
  function look(dir) {
    const old = dirs.get(dir); if (old && Date.now() - old.at < FRESH) return old
    let names = [], holds = dir === HOME
    try { names = fs.readdirSync(dir, { withFileTypes: true }).filter(d => d.isDirectory() && !d.name.startsWith('.')).map(d => d.name) } catch {}
    if (!holds && !fs.existsSync(path.join(dir, '.git'))) { let n = 0; for (const d of names) if (fs.existsSync(path.join(dir, d, '.git')) && ++n > 1) { holds = true; break } }
    const o = { at: Date.now(), names: new Set(names), holds, kin: new Map() }; dirs.set(dir, o); return o
  }
  // pocket, pocket-repo and pocket-logos are one project. So are r1ytm-player and r1ytm-bench, with no plain r1ytm.
  function family(o, name) {
    if (o.kin.has(name)) return o.kin.get(name)
    const parts = name.split(/(?=[-_])/); let out = name
    for (let i = 1; i < parts.length; i++) { const p = parts.slice(0, i).join(''); if (o.names.has(p)) { out = p; break } }
    if (out === name && parts.length > 1) { const p = parts[0]; if (p.length > 2 && !PLAIN.has(p.toLowerCase()) && [...o.names].some(n => n !== name && /^[-_]/.test(n.slice(p.length)) && n.startsWith(p))) out = p }
    o.kin.set(name, out); return out
  }
  function of(p) {
    if (p !== HOME && !p.startsWith(HOME + '/')) return null
    let dir = HOME
    for (const n of p.slice(HOME.length + 1).split('/')) { const o = look(dir); if (!n || !o.names.has(n)) return null; const next = path.join(dir, n); if (!look(next).holds) return family(o, n); dir = next }
    return null
  }
  const holds = p => p === HOME || p.startsWith(HOME + '/') && look(p).holds
  const words = s => ` ${s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `
  function named(title, cwd) { const o = look(cwd), t = words(title); let best = null; for (const n of o.names) { const f = family(o, n), w = words(f); if (w.length > 4 && !PLAIN.has(w.trim()) && !look(path.join(cwd, n)).holds && t.includes(w) && (!best || f.length > best.length)) best = f } return best }

  const mine = HOME.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), inCmd = new RegExp(`(?:${mine}|~|\\$HOME)/([^\\s"'\`;|&)<>*]+)`, 'g')
  function count(line, n) {
    const i = line.indexOf(':'), key = line.slice(0, i); let v; try { v = JSON.parse(line.slice(i + 1)) } catch { return }
    const hit = new Set(); if (key === '"command"') for (const m of v.matchAll(inCmd)) hit.add(of(path.join(HOME, m[1]))); else hit.add(of(path.normalize(v)))
    for (const h of hit) if (h) n[h] = (n[h] || 0) + 1
  }
  // Only what was added to the chat since the last time is read. rg finds the few lines that matter, outside this process.
  function read(f, from, to, n) {
    return new Promise((yes, no) => {
      const rg = spawn('rg', ['-o', '-N', '--no-config', '-e', '"(?:file_path|notebook_path|command)":"(?:[^"\\\\]|\\\\.)*"', '-'], { stdio: ['pipe', 'pipe', 'ignore'] }), src = fs.createReadStream(f, { start: from, end: to - 1 }); let rest = ''
      rg.stdout.setEncoding('utf8'); rg.stdout.on('data', d => { const l = (rest + d).split('\n'); rest = l.pop(); for (const x of l) count(x, n) })
      rg.on('error', e => { src.destroy(); no(e) }); rg.stdin.on('error', () => {}); src.on('error', e => { rg.kill(); no(e) }); rg.on('close', c => c > 1 || c === null ? no(new Error('rg stopped')) : yes()); src.pipe(rg.stdin)
    })
  }
  async function work() {
    if (working) return; working = true; let news = false
    try {
      while (queue.size) {
        const [id, { f, size }] = queue.entries().next().value; queue.delete(id); const old = seen[id], again = old && old.size <= size, n = again ? { ...old.n } : {}
        try { await read(f, again ? old.size : 0, size, n); seen[id] = { size, n }; news = true } catch { tried.set(id, Date.now()) }
      }
      if (news) { fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 }); fs.writeFileSync(file + '.tmp', JSON.stringify(seen), { mode: 0o600 }); fs.renameSync(file + '.tmp', file) }
    } catch (e) { console.warn('projects:', e.message) } finally { working = false }
    if (news) changed()
  }
  return {
    // The project of a chat, or '' when there is none. The answer is there at once; a better one follows after reading.
    name({ id, cwd, title }) {
      if (!holds(cwd)) { let d = cwd; while (d.startsWith(HOME + '/') && !holds(path.dirname(d))) d = path.dirname(d); return d.startsWith(HOME + '/') ? family(look(path.dirname(d)), path.basename(d)) : path.basename(cwd) }
      const f = path.join(CONFIG, 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'), id + '.jsonl'); let size = 0; try { size = fs.statSync(f).size } catch {}
      const s = seen[id]; if (size && (!s || size < s.size || size - s.size > GROWN) && !(Date.now() - tried.get(id) < FRESH)) { queue.set(id, { f, size }); setImmediate(work) }
      const top = Object.entries(s?.n || {}).sort((a, b) => b[1] - a[1])[0]
      return top && top[1] > 1 ? top[0] : named(title, cwd) || top?.[0] || ''
    },
    forget(id) { delete seen[id]; queue.delete(id) }
  }
}
