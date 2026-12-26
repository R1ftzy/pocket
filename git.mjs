// The state of the git repositories you work in, for the Stats page. It only reads: nothing is fetched, locked or changed.
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { execFile } from 'node:child_process'

const MAX = 60, KEEP = 10e3
// A repository can name programs for git to start. Those that a plain look could start are turned off.
const SAFE = ['-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', '-c', 'core.quotePath=false']
const git = (cwd, ...a) => new Promise(y => execFile('git', [...SAFE, ...a], { cwd, timeout: 8e3, maxBuffer: 16 << 20, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' } }, (e, out) => y(e ? null : out)))
const isRepo = d => fs.existsSync(path.join(d, '.git'))

// The repository a chat's folder is in, and those directly inside that folder.
async function find(dirs) {
  const out = new Set()
  for (const d of dirs) {
    for (let p = d; ; p = path.dirname(p)) { if (isRepo(p)) { out.add(p); break } if (p === path.dirname(p)) break }
    try { for (const e of await fsp.readdir(d, { withFileTypes: true })) if (e.isDirectory() && e.name !== 'node_modules' && isRepo(path.join(d, e.name))) out.add(path.join(d, e.name)) } catch {}
  }
  return [...out].slice(0, MAX)
}

export function parse(text) {
  const r = { branch: '', upstream: '', ahead: 0, behind: 0, files: [] }, l = text.split('\0')
  for (let i = 0; i < l.length; i++) {
    const s = l[i]
    if (s.startsWith('# branch.head ')) r.branch = s.slice(14)
    else if (s.startsWith('# branch.upstream ')) r.upstream = s.slice(18)
    else if (s.startsWith('# branch.ab ')) { const m = s.match(/\+(\d+) -(\d+)/); if (m) { r.ahead = +m[1]; r.behind = +m[2] } }
    else if (s[0] === '1') r.files.push({ s: s.slice(2, 4), f: s.split(' ').slice(8).join(' ') })
    else if (s[0] === '2') { r.files.push({ s: s.slice(2, 4), f: s.split(' ').slice(9).join(' ') }); i++ }          // a renamed file is followed by its old name
    else if (s[0] === 'u') r.files.push({ s: 'UU', f: s.split(' ').slice(10).join(' ') })
    else if (s[0] === '?') r.files.push({ s: '??', f: s.slice(2) })
  }
  return r
}

async function one(dir) {
  const [st, log] = await Promise.all([git(dir, 'status', '--porcelain=v2', '--branch', '-z', '--ignore-submodules=dirty'), git(dir, 'log', '-1', '--format=%ct%x00%s')])
  if (st == null) return { dir, error: true, files: [], count: 0 }
  const r = parse(st), [at, subject] = (log || '').trim().split('\0')
  return { dir, ...r, count: r.files.length, files: r.files.slice(0, 200), at: +at * 1000 || 0, subject: (subject || '').slice(0, 200) }
}

let last = null, at = 0, going = null
export function repos(dirs) {
  if (last && Date.now() - at < KEEP) return Promise.resolve(last)
  return going ??= (async () => {
    try { const l = await find(await dirs()), out = []; let i = 0; await Promise.all(Array.from({ length: 4 }, async () => { while (i < l.length) { const k = i++; out[k] = await one(l[k]) } })); last = out; at = Date.now(); return out }
    finally { going = null }
  })()
}
