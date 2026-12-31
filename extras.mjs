// Everything beyond plain chatting: files, rewind, usage, MCP, rules, memory. Called as request/reply from the page.
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { execFile, spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { query, listSessions, getSessionInfo, getSessionMessages, getSubagentMessages, forkSession, archiveSession, unarchiveSession, deleteSession } from '@anthropic-ai/claude-agent-sdk'

import { terms, Term } from './term.mjs'
import { usage as readUsage, machine } from './stats.mjs'
import { repos } from './git.mjs'

const HOME = os.homedir()
const STATE = process.env.POCKET_STATE || path.join(HOME, '.local/state/pocket')
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const run = (cmd, args, opts) => new Promise(r => execFile(cmd, args, { maxBuffer: 64 << 20, timeout: 20e3, ...opts }, (e, out) => r({ code: e ? e.code ?? 1 : 0, out: out || '' })))
// Your own way to publish shared chats, if you made one: publish.mjs in Pocket's data. Without it a chat is saved as a file.
let pub = null
{ const f = path.join(STATE, 'publish.mjs'); if (fs.existsSync(f)) try { pub = await import(pathToFileURL(f)) } catch (e) { console.warn('publish.mjs could not be used:', e.message) } }
async function replaceFile(file, text) { const t = `${file}.${randomUUID().slice(0, 8)}.tmp`; await fsp.writeFile(t, text, { mode: (await fsp.stat(file).catch(() => null))?.mode ?? 0o600 }); await fsp.rename(t, file) }

// ---------- small saved state: unread marks and bookmarks ----------
const FILE = path.join(STATE, 'state.json')
export const saved = { unread: {}, marks: {}, project: {}, look: {}, share: {}, kept: {} }
try { Object.assign(saved, JSON.parse(fs.readFileSync(FILE, 'utf8'))) } catch (e) { if (e.code !== 'ENOENT') console.warn('state.json could not be read:', e.message) }
export function save() { fs.mkdirSync(STATE, { recursive: true, mode: 0o700 }); fs.writeFileSync(FILE + '.tmp', JSON.stringify(saved), { mode: 0o600 }); fs.renameSync(FILE + '.tmp', FILE) }

// ---------- downloads ----------
// The page asks for a ticket over its websocket, then the browser fetches dl/<ticket>/<name>. No ticket, no file.
const tickets = new Map()
export async function download(req, res) {
  const t = tickets.get(req.url.split('/')[2]), fail = (code, text) => { if (!res.headersSent) res.writeHead(code, { 'content-type': 'text/plain' }); res.end(text) }
  if (!t || t.until < Date.now()) return fail(404, 'This download link has expired. Start the download again in Pocket.')
  const name = path.basename(t.path) + (t.dir ? '.zip' : '')
  const head = { 'content-type': 'application/octet-stream', 'content-disposition': `attachment; filename="${name.replace(/[^\x20-\x7e]|["\\%]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16))}`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox" }
  if (t.dir) {
    const z = spawn('zip', ['-r', '-q', '-y', '-', './' + path.basename(t.path)], { cwd: path.dirname(t.path), stdio: ['ignore', 'pipe', 'pipe'] }); let err = ''
    z.stderr.on('data', d => { err = (err + d).slice(-500) }); z.on('error', e => fail(500, e.message))
    res.writeHead(200, head); z.stdout.pipe(res, { end: false })
    z.on('close', c => { if (c) { console.warn('zip ended with', c, err); if (c !== 18) return res.destroy() } res.end() })   // 18: some files could not be read; the rest is fine
    res.on('close', () => z.kill()); return
  }
  let fh; try { fh = await fsp.open(t.path) } catch (e) { return fail(404, e.message) }
  const st = await fh.stat(); if (!st.isFile()) { fh.close(); return fail(404, 'Not a file') }
  res.writeHead(200, { ...head, 'content-length': st.size })
  if (!st.size) { fh.close(); return res.end() }
  const r = fh.createReadStream({ end: st.size - 1 }); r.on('error', () => res.destroy()); res.on('close', () => r.destroy()); r.pipe(res)
}

// ---------- uploads ----------
// The page sends a file in parts (proxies limit the size of one request). It gets its real name only when it is complete.
const uploads = new Map()
const full = p => { p = String(p || ''); if (!path.isAbsolute(p) || p.includes('\0')) throw new Error('Bad path'); return path.resolve(p) }
const plain = n => { n = String(n ?? '').trim(); if (!n || n === '.' || n === '..' || /[/\0]/.test(n) || Buffer.byteLength(n) > 250) throw new Error('That name cannot be used'); return n }
const there = p => fsp.lstat(p).then(() => true, () => false)
async function freeName(p) { if (!await there(p)) return p; const e = path.extname(p), b = p.slice(0, p.length - e.length); for (let n = 2; ; n++) { const q = `${b} (${n})${e}`; if (!await there(q)) return q } }
export async function receive(req, res) {
  const url = new URL(req.url, 'http://x'), id = url.pathname.split('/')[2], u = uploads.get(id), say = (c, o) => { res.writeHead(c, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)) }
  if (!u) { req.resume(); return say(404, { error: 'This upload has expired. Start it again' }) }
  if (u.busy || Number(url.searchParams.get('at')) !== u.got) { req.resume(); return say(409, { got: u.got }) }
  try { const r = await part(u, id, req); say(200, r) } catch (e) { if (!res.headersSent && !req.destroyed) say(500, { error: e.message }) }
}
async function part(u, id, source) {
  u.busy = true; u.until = Date.now() + 3600e3
  try {
    const fh = await fsp.open(u.part, u.got ? 'r+' : 'w', 0o644)
    try { let at = u.got; for await (const b of source) { if (at + b.length > u.size) throw new Error('More data than announced'); await fh.write(b, 0, b.length, at); at += b.length } u.got = at } finally { await fh.close() }
    if (u.got < u.size) return { got: u.got }
    const to = await freeName(path.join(u.dir, u.name)); await fsp.rename(u.part, to); uploads.delete(id); return { got: u.got, path: to }
  } finally { u.busy = false }
}
setInterval(() => { for (const [k, u] of uploads) if (u.until < Date.now() && !u.busy) { uploads.delete(k); fsp.rm(u.part, { force: true }).catch(() => {}) } }, 600e3).unref()

// Deleted files go to the desktop trash folder, so they can be put back.
const TRASH = path.join(HOME, '.local/share/Trash')
async function move(a, b) { try { await fsp.rename(a, b) } catch (e) { if (e.code !== 'EXDEV') throw e; await fsp.cp(a, b, { recursive: true, verbatimSymlinks: true, preserveTimestamps: true, errorOnExist: true, force: false }); await fsp.rm(a, { recursive: true }) } }
const guard = p => { if (p === '/' || p === HOME || HOME.startsWith(p + '/')) throw new Error('This folder cannot be moved or deleted'); return p }

export function makeRpc({ lives, COMMON, cleanEnv, checkDir, CONFIG, toItems, history, openElsewhere, pushList, probe, agents, chatInfo, handoff, gate, map }) {
  const need = id => { if (!UUID.test(id)) throw new Error('Open a chat first'); return id }
  const sharing = new Set(); let plan = []
  const cwdOf = async id => lives.get(id)?.cwd || (await chatInfo(id))?.cwd || HOME

  // Use the running chat, or a short-lived Claude Code that reads the chat and saves nothing.
  async function withQuery({ id, cwd }, fn) {
    const l = id && lives.get(id); if (l) return fn(l.q, true)
    let end
    const q = query({ prompt: (async function* () { await new Promise(r => { end = r }) })(), options: { ...COMMON, cwd: id ? await cwdOf(need(id)) : checkDir(cwd), env: cleanEnv(), persistSession: false, enableFileCheckpointing: true, ...(id ? { resume: id } : {}) } })
    ;(async () => { try { for await (const _ of q); } catch {} })()
    let timer
    try { return await Promise.race([fn(q, false), new Promise((_, no) => { timer = setTimeout(() => no(new Error('Claude Code did not answer')), 40e3) })]) }
    finally { clearTimeout(timer); end?.(); try { q.close() } catch {} }
  }

  // ---------- files ----------
  const lists = new Map()
  function fileList(cwd) {
    const c = lists.get(cwd); if (c && Date.now() - c.at < 20e3) return c.p
    const p = run('rg', ['--files', '--hidden', '-g', '!.git', '-g', '!node_modules', '--max-depth', '12'], { cwd }).then(({ out }) => {
      const files = out.split('\n').filter(Boolean).slice(0, 60000), dirs = new Set()
      for (const f of files) for (let d = path.dirname(f); d !== '.' && !dirs.has(d + '/'); d = path.dirname(d)) dirs.add(d + '/')
      return [...files, ...dirs]
    })
    if (lists.size > 20) lists.clear()
    lists.set(cwd, { at: Date.now(), p }); return p
  }
  function score(f, q) {
    const l = f.toLowerCase(), b = path.basename(l)
    if (b === q) return 0
    if (b.startsWith(q)) return 1
    if (b.includes(q)) return 2
    if (l.includes(q)) return 3
    let i = 0; for (const ch of l) if (ch === q[i]) i++
    return i === q.length ? 4 : 9
  }

  // ---------- settings files ----------
  const settingsFile = (where, cwd) => ({ user: path.join(CONFIG, 'settings.json'), project: path.join(cwd, '.claude/settings.json'), local: path.join(cwd, '.claude/settings.local.json') })[where]
  const readJson = async f => { try { return JSON.parse(await fsp.readFile(f, 'utf8')) } catch (e) { if (e.code === 'ENOENT') return {}; throw new Error(`${f} could not be read: ${e.message}`) } }
  async function changeRule({ id, cwd, where, kind, rule }, change) {
    const file = settingsFile(where, id ? await cwdOf(need(id)) : checkDir(cwd)); rule = String(rule || '').trim()
    if (!file || !['allow', 'ask', 'deny'].includes(kind) || !rule) throw new Error('Incomplete rule')
    const s = await readJson(file); s.permissions ??= {}
    s.permissions[kind] = change(s.permissions[kind] || [], rule)
    await fsp.mkdir(path.dirname(file), { recursive: true }); await replaceFile(file, JSON.stringify(s, null, 2) + '\n')
  }

  return {
    probe: async ({ cwd, agent }) => agent && agent !== 'claude' ? agents.probe(agent, checkDir(cwd)) : probe(checkDir(cwd)),
    // ---------- agents other than Claude Code, and paired devices ----------
    agents: async () => ({ agents: await agents.look(true), llama: agents.llama(), deepseek: agents.deepseek() }),
    deepseek: async ({ key }) => { await agents.setDeepseek(key); return { agents: agents.view(), deepseek: agents.deepseek() } },
    llama: async ({ url, key }) => { await agents.setLlama(String(url || '').trim(), key); return { agents: agents.view(), llama: agents.llama() } },
    agentPage: async ({ agent }) => agents.page.read(String(agent)),
    agentSet: async ({ agent, key, value }) => { await agents.page.set(String(agent), String(key), value) },
    agentKeys: async ({ agent, values }) => { await agents.page.keys(String(agent), Object(values)) },
    agentLogin: async ({ agent, key }) => agents.page.login(String(agent), key),
    agentWait: async () => { await agents.page.wait() },
    agentLogout: async ({ agent }) => { await agents.page.logout(String(agent)) },
    provider: async a => agents.page.provider(a),
    gate: async () => gate().info(),
    pair: async () => gate().offer(),
    unpair: async ({ device }) => gate().drop(String(device)),
    tunnel: async ({ kind, name, token }) => gate().tunnel(String(kind), name, token),
    async files({ cwd, q }) {
      const all = await fileList(checkDir(cwd)), s = String(q || '').toLowerCase()
      if (!s) return all.filter(f => !f.slice(0, -1).includes('/')).slice(0, 40)
      return all.map(f => [score(f, s), f.length, f]).filter(x => x[0] < 9).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, 40).map(x => x[2])
    },
    async dir({ path: p, hidden }) {
      const dir = checkDir(p), all = (await fsp.readdir(dir, { withFileTypes: true })).filter(e => hidden || !e.name.startsWith('.'))
      const rows = await Promise.all(all.slice(0, 5000).map(async e => { const st = await fsp.stat(path.join(dir, e.name)).catch(() => null); return { name: e.name, dir: !!st?.isDirectory(), file: !!st?.isFile(), size: st?.size || 0, link: e.isSymbolicLink() } }))
      rows.sort((a, b) => b.dir - a.dir || a.name.localeCompare(b.name, 'en', { numeric: true, sensitivity: 'base' }))
      return { path: dir, up: dir === '/' ? null : path.dirname(dir), home: HOME, rows: rows.slice(0, 1000), more: Math.max(0, all.length - 1000) }
    },
    async ticket({ path: p }) {
      if (!path.isAbsolute(String(p))) throw new Error('Bad path')
      const st = await fsp.stat(p).catch(() => null); if (!st) throw new Error('It is no longer there')
      if (!st.isFile() && !st.isDirectory() || p === '/') throw new Error('This cannot be downloaded')
      await fsp.access(p, fs.constants.R_OK).catch(() => { throw new Error('You do not have permission to read this') })
      for (const [k, t] of tickets) if (t.until < Date.now()) tickets.delete(k)
      const id = randomUUID(); tickets.set(id, { path: path.resolve(p), dir: st.isDirectory(), until: Date.now() + 10 * 60e3 })
      return `dl/${id}/${encodeURIComponent(path.basename(p) + (st.isDirectory() ? '.zip' : ''))}`
    },
    async upStart({ dir, name, size }) {
      const d = checkDir(full(dir)); name = plain(name); size = Number(size); if (!Number.isSafeInteger(size) || size < 0) throw new Error('Bad size')
      const s = await fsp.statfs(d); if (size > s.bavail * s.bsize - (200 << 20)) throw new Error('There is not enough free space')
      if (!size) { const to = await freeName(path.join(d, name)); await fsp.writeFile(to, '', { flag: 'wx' }); return { path: to } }
      const id = randomUUID(), part = path.join(d, `.${id.slice(0, 8)}.part`); await fsp.writeFile(part, '', { flag: 'wx' }); uploads.set(id, { dir: d, name, size, part, got: 0, until: Date.now() + 3600e3 }); return { id }
    },
    // The same through the page's own connection, for proxies that refuse the upload.
    async upPart({ id, at, data }) { const u = uploads.get(id); if (!u) throw new Error('This upload has expired. Start it again'); if (u.busy || at !== u.got) return { got: u.got }; return part(u, id, [Buffer.from(String(data), 'base64')]) },
    async upDir() { const d = path.join(STATE, 'uploads', randomUUID().slice(0, 8)); await fsp.mkdir(d, { recursive: true, mode: 0o700 }); return d },
    async upStop({ id }) { const u = uploads.get(id); if (u) { uploads.delete(id); await fsp.rm(u.part, { force: true }) } },
    // op: folder, file, rename, copy, move, trash, restore
    async change({ op, dir, name, paths = [], back = [] }) {
      const done = []
      if (op === 'folder') { const p = path.join(checkDir(full(dir)), plain(name)); await fsp.mkdir(p).catch(e => { throw new Error(e.code === 'EEXIST' ? 'That name is already in use' : e.message) }); return [p] }
      if (op === 'file') { const p = path.join(checkDir(full(dir)), plain(name)); await fsp.writeFile(p, '', { flag: 'wx' }).catch(e => { throw new Error(e.code === 'EEXIST' ? 'That name is already in use' : e.message) }); return [p] }
      if (op === 'rename') { const a = guard(full(paths[0])), b = path.join(path.dirname(a), plain(name)); if (a === b) return [b]; if (await there(b)) throw new Error('That name is already in use'); await fsp.rename(a, b); return [b] }
      if (op === 'restore') { for (const { from, to } of back.slice(0, 500)) { const a = full(from); if (!a.startsWith(path.join(TRASH, 'files') + '/')) throw new Error('Bad path'); await move(a, await freeName(full(to))); await fsp.rm(path.join(TRASH, 'info', path.basename(a) + '.trashinfo'), { force: true }); done.push(to) } return done }
      const list = paths.slice(0, 500).map(full); if (!list.length) throw new Error('Nothing is selected')
      if (op === 'trash') {
        for (const d of ['files', 'info']) await fsp.mkdir(path.join(TRASH, d), { recursive: true, mode: 0o700 })
        for (const p of list) { guard(p); if (p === TRASH || p.startsWith(TRASH + '/')) throw new Error('This is already in the trash'); const to = await freeName(path.join(TRASH, 'files', path.basename(p))); await fsp.writeFile(path.join(TRASH, 'info', path.basename(to) + '.trashinfo'), `[Trash Info]\nPath=${encodeURI(p)}\nDeletionDate=${new Date().toISOString().slice(0, 19)}\n`); await move(p, to); done.push({ from: to, to: p }) }
        return done
      }
      if (op !== 'copy' && op !== 'move') throw new Error('Unknown action')
      const to = checkDir(full(dir))
      for (const p of list) {
        if (to === p || to.startsWith(p + '/')) throw new Error('A folder cannot go into itself')
        if (op === 'move') { guard(p); if (path.dirname(p) === to) continue; const q = await freeName(path.join(to, path.basename(p))); await move(p, q); done.push(q) }
        else { const q = await freeName(path.join(to, path.basename(p))); await fsp.cp(p, q, { recursive: true, verbatimSymlinks: true, preserveTimestamps: true, errorOnExist: true, force: false }); done.push(q) }
      }
      return done
    },

    // ---------- terminals ----------
    async terms() { return [...terms.values()].map(t => t.info()) },
    async termOpen({ cwd, chat, mcp, agent, what, cols, rows }) {
      const sh = process.env.SHELL || '/bin/bash', bin = COMMON.pathToClaudeCodeExecutable, then = c => [sh, '-lc', `${c}; exec "$0" -l`, sh]
      let type = '', dir = chat ? await cwdOf(need(chat)) : checkDir(cwd), cmd = [sh, '-l'], title = path.basename(dir) || '/'
      if (chat) {
        const have = [...terms.values()].find(t => t.chat === chat && t.busy); if (have) return have.info()
        const l = lives.get(chat); if (l?.needed) throw new Error('Claude is working in this chat. Wait, or stop it first'); l?.close()
        cmd = then(`'${bin}' --resume ${chat}`); title = 'Claude'
      } else if (mcp) { if (/[\0\n]/.test(mcp)) throw new Error('Bad name'); cmd = then(`'${bin}' mcp login --no-browser '${String(mcp).replaceAll("'", "'\\''")}'`); title = 'Sign in' }
      else if (agent) { type = await agents.command(String(agent), what); title = agents.label(String(agent), what) }
      return new Term({ cwd: dir, title, cmd, env: cleanEnv(), cols: Math.min(500, cols | 0) || 80, rows: Math.min(200, rows | 0) || 24, chat, type }).info()
    },
    async termClose({ id }) { terms.get(id)?.close() },

    // ---------- stats ----------
    map,
    async stats() {
      const u = await readUsage(CONFIG, path.join(STATE, 'usage.json'), STATE), top = Object.entries(u.chats).sort((a, b) => b[1].cost - a[1].cost), pick = new Set([...top.slice(0, 60), ...[...top].sort((a, b) => b[1].tokens - a[1].tokens).filter(([, c]) => c.agent !== 'claude').slice(0, 60), ...top.filter(([, c]) => c.ttoday || c.thour)].map(x => x[0]))
      return { ...u, names: agents.names(), chats: Object.fromEntries(top.filter(([k]) => pick.has(k))) }
    },
    async machine() { return machine(CONFIG) },
    async git() { return repos(async () => [...new Set((await listSessions({ limit: 150 })).map(s => s.cwd).filter(c => c && c !== HOME && !c.startsWith('/tmp/')))]) },

    // ---------- connectors ----------
    async mcpAdd({ cwd, name, kind, target, header, where }) {
      name = String(name || '').trim(); target = String(target || '').trim(); if (!/^[\w-]{1,64}$/.test(name)) throw new Error('Use letters, numbers, - and _ in the name'); if (!target) throw new Error('Fill in the address or command')
      const scope = ['user', 'project', 'local'].includes(where) ? where : 'user', a = ['mcp', 'add', '-s', scope]
      if (kind === 'command') a.push(name, '--', ...target.match(/"[^"]*"|'[^']*'|\S+/g).map(x => x.replace(/^(["'])(.*)\1$/, '$2')))
      else { let u; try { u = new URL(target) } catch {} if (!u || !/^https?:$/.test(u.protocol)) throw new Error('The address must start with https://'); a.push('-t', kind === 'sse' ? 'sse' : 'http', name, target); if (header) a.push('-H', String(header)) }
      return new Promise((y, n) => execFile(COMMON.pathToClaudeCodeExecutable, a, { cwd: checkDir(cwd), env: cleanEnv(), timeout: 30e3 }, (e, out, err) => e ? n(new Error((err || out || e.message).trim().split('\n').pop().slice(0, 300))) : y(true)))
    },
    async mcpRemove({ cwd, name, where }) {
      const a = ['mcp', 'remove', ...(['user', 'project', 'local'].includes(where) ? ['-s', where] : []), String(name)]
      return new Promise((y, n) => execFile(COMMON.pathToClaudeCodeExecutable, a, { cwd: checkDir(cwd), env: cleanEnv(), timeout: 30e3 }, (e, out, err) => e ? n(new Error((err || out || e.message).trim().split('\n').pop().slice(0, 300))) : y(true)))
    },
    async upload({ name, data }) {
      const buf = Buffer.from(String(data), 'base64'); if (buf.length > 25 << 20) throw new Error('Files can be up to 25 MB')
      const dir = path.join(STATE, 'uploads', randomUUID().slice(0, 8)); await fsp.mkdir(dir, { recursive: true, mode: 0o700 })
      const file = path.join(dir, path.basename(String(name)).replace(/[^\p{L}\p{N}._-]+/gu, '_').slice(-100) || 'file')
      await fsp.writeFile(file, buf, { mode: 0o600 }); return file
    },
    async read({ id, cwd, path: p }) {
      const file = path.resolve(id ? await cwdOf(need(id)) : checkDir(cwd), String(p).replace(/^~(?=\/|$)/, HOME)), st = await fsp.stat(file).catch(() => null)
      if (!st) return { path: file, missing: true, text: '', mtime: 0 }
      if (!st.isFile()) throw new Error('That is not a file')
      const type = { '.png': 'png', '.jpg': 'jpeg', '.jpeg': 'jpeg', '.gif': 'gif', '.webp': 'webp' }[path.extname(file).toLowerCase()]
      if (st.size > (type ? 12 << 20 : 2 << 20)) throw new Error(`The file is too large to show here (${(st.size / 1e6).toFixed(1)} MB)`)
      const b = await fsp.readFile(file)
      if (type) return { path: file, image: `data:image/${type};base64,${b.toString('base64')}` }
      if (b.includes(0)) throw new Error('This is not a text file')
      return { path: file, text: b.toString('utf8'), mtime: st.mtimeMs }
    },
    async write({ path: p, text, mtime }) {
      if (!path.isAbsolute(p) || typeof text !== 'string') throw new Error('Bad file')
      const st = await fsp.stat(p).catch(() => null)
      if ((st?.mtimeMs || 0) !== mtime) throw new Error('The file changed after you opened it. Open it again to see the new version.')
      const real = st ? await fsp.realpath(p) : p
      await fsp.mkdir(path.dirname(real), { recursive: true }); st ? await replaceFile(real, text) : await fsp.writeFile(real, text)
      return (await fsp.stat(real)).mtimeMs
    },
    async memory({ id, cwd }) {
      const dir = id ? await cwdOf(need(id)) : checkDir(cwd), mem = path.join(CONFIG, 'projects', dir.replace(/[^a-zA-Z0-9]/g, '-'), 'memory')
      const notes = (await fsp.readdir(mem).catch(() => [])).filter(f => f.endsWith('.md')).map(f => ({ name: f, about: 'Saved memory', path: path.join(mem, f) }))
      const main = [['Your instructions', 'All projects', path.join(CONFIG, 'CLAUDE.md')], ['Project instructions', 'Shared in this folder', path.join(dir, 'CLAUDE.md')], ['Local instructions', 'Only you, this folder', path.join(dir, 'CLAUDE.local.md')]]
      return [...main.map(([name, about, p]) => ({ name, about: fs.existsSync(p) ? about : about + ' · not created yet', path: p })), ...notes]
    },

    // ---------- this chat ----------
    async context(a) { return withQuery(a, async q => { const c = await q.getContextUsage(); return { total: c.totalTokens, max: c.maxTokens, percent: c.percentage, auto: c.isAutoCompactEnabled ? c.autoCompactThreshold : null, parts: c.categories.filter(x => x.kind === 'used' && x.tokens).map(x => ({ name: x.name, tokens: x.tokens })) } }) },
    async usage(a) {
      return withQuery(a, async (q, live) => {
        const [u, acc, init] = await Promise.all([q.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true }), q.accountInfo(), q.initializationResult()])
        const r = u.rate_limits || {}, names = { five_hour: ['h5', '5 hours'], seven_day: ['week', 'Weekly'], seven_day_opus: ['week', 'Weekly, Opus', 'Opus'], seven_day_sonnet: ['week', 'Weekly, Sonnet', 'Sonnet'] }
        return { limits: Object.entries(names).filter(([k]) => r[k]?.utilization != null).map(([k, [kind, name, of]]) => ({ kind, name, ...(of ? { of } : {}), percent: r[k].utilization, resets: r[k].resets_at })),
          plan: u.subscription_type, email: acc.email, version: init.claude_code_version, cost: live ? u.session.total_cost_usd : null, lines: live ? [u.session.total_lines_added, u.session.total_lines_removed] : null }
      })
    },
    // How full the plan of each agent is. An agent that does not tell it, or has no plan, is left out. When one cannot be read, its last answer stands.
    async limits({ cwd }) {
      const [mine, rest] = await Promise.all([this.usage({ cwd }).then(u => u.limits, () => null), agents.limits()]); plan = mine || plan
      return { limits: [...plan.map(l => ({ agent: 'claude', ...l })), ...rest] }
    },
    async mcp(a) {
      return withQuery(a, async q => {
        // Right after start-up the list is empty, then "pending": wait for it to settle, but not for ever.
        const settle = async () => { const t = Date.now(); for (;;) { const s = await q.mcpServerStatus(), ms = Date.now() - t; if (s.length ? !s.some(x => x.status === 'pending') || ms > 12e3 : ms > 3e3) return s; await new Promise(r => setTimeout(r, 150)) } }
        await q.initializationResult()
        let s = await settle()
        if (a.name && a.act) {
          if (!s.some(x => x.name === a.name)) throw new Error('That server is no longer set up')
          if (a.act === 'reconnect') await q.reconnectMcpServer(a.name); else await q.toggleMcpServer(a.name, a.act === 'on')
          s = await settle()
        }
        return s.map(x => ({ name: x.name, status: x.status, scope: x.scope, about: x.config?.url ? new URL(x.config.url).host : x.config?.command || '', error: x.error?.slice(0, 300), tools: x.tools?.map(t => t.name) || [] }))
      })
    },
    async style(a) { return withQuery(a, async q => { if (a.set) await q.updateSettings('localSettings', { outputStyle: String(a.set) }); const i = await q.initializationResult(); return { now: a.set || i.output_style, all: i.available_output_styles } }) },
    async side({ id, text }) {
      const l = lives.get(need(id)), ac = new AbortController(), timer = setTimeout(() => ac.abort(), 120e3); let out = ''
      try {
        for await (const m of query({ prompt: `This is a side question. Answer it briefly from what you already know of this conversation. Do not use tools and do not continue the main task.\n\n${String(text)}`,
          options: { ...COMMON, cwd: await cwdOf(id), env: cleanEnv(), resume: id, forkSession: true, persistSession: false, maxTurns: 1, abortController: ac, canUseTool: async () => ({ behavior: 'deny', message: 'No tools in a side question' }), ...(l?.model ? { model: l.model } : {}) } }))
          if (m.type === 'assistant' && !m.parent_tool_use_id) out += m.message.content.filter(b => b.type === 'text').map(b => b.text).join('')
      } catch (e) { if (!out) throw e } finally { clearTimeout(timer) }
      return out || 'Claude gave no answer.'
    },
    async tasks({ id, stop, background }) {
      if (agents.has(id)) return []
      const l = lives.get(need(id)); if (!l) return []
      if (stop) await l.q.stopTask(String(stop))
      if (background) await l.q.backgroundTasks()
      return l.taskList
    },
    // The end of what a background command has printed so far.
    async output({ id, job }) {
      need(id); if (!/^[\w-]{1,80}$/.test(job)) throw new Error('Bad task id')
      const root = path.join(process.env.CLAUDE_CODE_TMPDIR || '/tmp', `claude-${process.getuid()}`)
      for (const d of await fsp.readdir(root).catch(() => [])) {
        let fh; try { fh = await fsp.open(path.join(root, d, id, 'tasks', job + '.output')) } catch { continue }
        try { const { size } = await fh.stat(), n = Math.min(size, 64 << 10), b = Buffer.alloc(n); await fh.read(b, 0, n, size - n); return { text: b.toString('utf8').replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, ''), cut: size > n } } finally { await fh.close() }
      }
      return null
    },
    async agent({ id, agent }) { if (!/^[\w-]{1,80}$/.test(agent)) throw new Error('Bad agent id'); return (await getSubagentMessages(need(id), agent)).flatMap(m => toItems({ ...m, parent_tool_use_id: null })).slice(-400) },
    async changes({ id }) {
      const items = lives.get(need(id))?.items || await history(id), bad = new Set(items.filter(i => i.k === 'result' && i.err).map(i => i.id)), files = new Map()
      for (const i of items) if (i.k === 'tool' && ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(i.name) && !bad.has(i.id)) { const f = i.input.file_path || i.input.notebook_path; if (f) files.set(f, [...(files.get(f) || []), { name: i.name, input: i.input }]) }
      return [...files].map(([file, edits]) => ({ file, edits }))
    },
    async find({ id, q }) {
      const items = lives.get(need(id))?.items || await history(id), s = String(q).toLowerCase(); if (!s) return []
      const hits = []; items.forEach((i, n) => { const t = i.text || ''; const at = ['user', 'text'].includes(i.k) ? t.toLowerCase().indexOf(s) : -1; if (at >= 0) hits.push({ n, back: items.length - n, who: i.k, text: t.slice(Math.max(0, at - 40), at + 120).replace(/\s+/g, ' ') }) })
      return hits.slice(-100).reverse()
    },
    async export({ id }) {
      const info = await chatInfo(need(id)), items = lives.get(id)?.items || await history(id)
      const body = items.map(i => i.k === 'user' ? `## You\n\n${i.text}${i.images ? `\n\n[${i.images} photo(s)]` : ''}` : i.k === 'text' ? `## ${agents.has(id) ? agents.name(id) : 'Claude'}\n\n${i.text}` : i.k === 'tool' ? `> ${i.name}: ${String(i.input.description || i.input.command || i.input.file_path || i.input.pattern || '').replace(/\s+/g, ' ').slice(0, 200)}` : '').filter(Boolean).join('\n\n')
      return { title: info?.customTitle || info?.summary || 'Chat', text: body }
    },
    // ---------- a shared page of the chat ----------
    // Messages are known by their text, so one that was left out stays left out in an update.
    async share({ id }) {
      const info = await chatInfo(need(id)), items = (lives.get(id)?.items || await history(id)).filter(i => i.k === 'user' || i.k === 'text' && i.text?.trim())
      const s = saved.share[id]; let now = null
      if (s && pub) try { const p = await pub.look(s.slug); if (p) now = { ...p, at: s.at, seen: s.seen }; else if (saved.share[id] === s) { delete saved.share[id]; save(); pushList() } } catch (e) { now = { away: e.message } }
      return { can: !!await pub?.canShare(), place: pub?.place || '', title: info?.customTitle || info?.summary || 'Chat', now, skip: s?.skip || [], items: items.map((i, n) => ({ n, k: i.k, text: i.text || '', images: i.images || 0, h: createHash('sha256').update(i.k + (i.text || '')).digest('hex').slice(0, 12) })) }
    },
    async sharePut({ id, title, html, skip, seen }) {
      if (sharing.has(need(id))) throw new Error('This chat is already being shared'); sharing.add(id)
      try {
        if (typeof html !== 'string' || !html) throw new Error('The page is empty')
        if (!pub) throw new Error('Publishing is not set up here')
        const p = await pub.put(html, String(title || 'Chat').slice(0, 120), saved.share[id]?.slug), s = saved.share[id] = { slug: p.slug, at: Date.now(), seen: +seen || 0, skip: (skip || []).map(String).slice(0, 5000) }
        save(); pushList(); return { ...p, at: s.at, seen: s.seen }
      } finally { sharing.delete(id) }
    },
    async shareEnd({ id }) {
      if (sharing.has(need(id))) throw new Error('This chat is being shared. Try again in a moment.')
      const s = saved.share[id]; if (s) { if (!pub) throw new Error('Publishing is not set up here'); await pub.drop(s.slug); delete saved.share[id]; save(); pushList() }
    },
    async fork({ id, uuid }) { const r = await forkSession(need(id), uuid ? { upToMessageId: uuid } : {}); pushList(); return r.sessionId },
    // Go back to just before one of your messages. Files change only in the second step, after the page showed what would change.
    async rewind({ id, uuid, code, chat, dry }) {
      need(id); if (!UUID.test(uuid)) throw new Error('This message cannot be rewound')
      if (lives.get(id)?.busy || openElsewhere().get(id)?.busy) throw new Error('Claude is still working in this chat. Stop it first.')
      let files = null
      if (code) { files = await withQuery({ id }, q => q.rewindFiles(uuid, { dryRun: !!dry })); if (!dry && !files.canRewind) throw new Error(files.error || 'The files could not be restored') }
      if (dry || !chat) return { files }
      const all = await getSessionMessages(id), n = all.findIndex(m => m.uuid === uuid)
      if (n < 0) throw new Error('That message is no longer in the chat')
      if (n === 0) return { files, fresh: true, cwd: await cwdOf(id) }
      const title = (await getSessionInfo(id))?.customTitle
      const r = await forkSession(id, { upToMessageId: all[n - 1].uuid, ...(title ? { title } : {}) }); pushList()
      return { files, id: r.sessionId }
    },

    // ---------- list of chats ----------
    async search({ q }) {
      q = String(q || '').trim(); if (q.length < 3) return []
      const { out } = await run('rg', ['-l', '-i', '-F', '--max-depth', '2', '-g', '*.jsonl', '-e', JSON.stringify(q).slice(1, -1), '--', path.join(CONFIG, 'projects')])
      return [...out.split('\n').map(f => path.basename(f, '.jsonl')).filter(x => UUID.test(x)), ...await agents.search(q)]
    },
    // The project you chose for a chat. null: Pocket finds it again.
    async project({ id, name }) { if (name == null) delete saved.project[need(id)]; else saved.project[need(id)] = String(name).trim().slice(0, 60); save(); pushList() },
    // The name and colour you gave a project. Without them it has the name of its folder and a colour of its own. -1 is grey.
    async projectLook({ project, name, hue }) {
      const p = String(project || '').slice(0, 200), n = String(name || '').trim().slice(0, 60), look = {}; if (!p) throw new Error('No project')
      if (n && n !== p) look.name = n; if (Number.isInteger(hue) && hue >= -1 && hue < 360) look.hue = hue
      if (Object.keys(look).length) saved.look[p] = look; else delete saved.look[p]; save(); pushList()
    },
    async archive({ id, on }) { if (agents.has(id)) return agents.archive(id, on); on ? await archiveSession(need(id)) : await unarchiveSession(need(id)); pushList() },
    async keep({ id }) { saved.kept[need(id)] = 1; save(); pushList() },
    async unread({ id, on }) { if (on) saved.unread[need(id)] = 1; else delete saved.unread[id]; save(); pushList() },
    async remove({ id }) {
      if (openElsewhere().has(need(id))) throw new Error('This chat is open in another program. Close it there first.')
      const l = lives.get(id); if (l?.busy) throw new Error('Claude is still working in this chat. Stop it first.')
      if (saved.share[id] && pub) { try { await pub.drop(saved.share[id].slug) } catch (e) { throw new Error('Its shared page could not be removed, so the chat was kept. ' + e.message) } delete saved.share[id]; save() }
      l?.close(); agents.has(id) ? await agents.remove(id) : await deleteSession(id); handoff.remove(id); delete saved.unread[id]; delete saved.marks[id]; delete saved.project[id]; delete saved.kept[id]; save(); pushList()
    },
    async marks({ id, add, del }) {
      const m = saved.marks[need(id)] || []
      if (add) { if (!m.some(x => x.text === add.text)) saved.marks[id] = [...m, { text: String(add.text).slice(0, 20000), at: Date.now() }].slice(-100); save() }
      if (del != null) { saved.marks[id] = m.filter((_, i) => i !== del); if (!saved.marks[id].length) delete saved.marks[id]; save() }
      return saved.marks[id] || []
    },

    // ---------- rules and hooks ----------
    async rules({ id, cwd }) {
      const dir = id ? await cwdOf(need(id)) : checkDir(cwd), out = { rules: [], hooks: [] }
      for (const where of ['user', 'project', 'local']) {
        const s = await readJson(settingsFile(where, dir))
        for (const kind of ['deny', 'ask', 'allow']) for (const rule of s.permissions?.[kind] || []) out.rules.push({ where, kind, rule })
        for (const [event, groups] of Object.entries(s.hooks || {})) for (const g of groups) for (const h of g.hooks || []) out.hooks.push({ where, event, matcher: g.matcher || '', run: String(h.command || h.url || h.prompt || h.type).slice(0, 400) })
      }
      return out
    },
    addRule: a => changeRule(a, (l, r) => l.includes(r) ? l : [...l, r]),
    dropRule: a => changeRule(a, (l, r) => l.filter(x => x !== r)),
  }
}
