// Pocket: a phone-sized front end for the Claude Code on this box.
// Listens on loopback only. The public way in is code-server's /proxy/<port>/, behind the normal sign-in.
import http from 'node:http'
import zlib from 'node:zlib'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID, createHash } from 'node:crypto'
import { WebSocketServer } from 'ws'
import * as push from './push.mjs'
import { serveFont } from './gfont.mjs'
import { makeRpc, download, saved, save, receive } from './extras.mjs'
import { makeMap } from './map.mjs'
import { terms } from './term.mjs'
import { projects } from './projects.mjs'
import { madeBy } from './made.mjs'
import { makeAgents, which } from './agents/index.mjs'
import { makeGate } from './gate.mjs'
import { makeHandoff, wrap, unwrap } from './handoff.mjs'
import { query, listSessions, getSessionInfo, getSessionMessages, renameSession } from '@anthropic-ai/claude-agent-sdk'

const PORT = Number(process.env.PORT || 8123)
const HERE = path.dirname(fileURLToPath(import.meta.url))
const HOME = os.homedir()
const CLAUDE = process.env.CLAUDE_BIN || path.join(HOME, '.local/bin/claude')
const CONFIG = process.env.CLAUDE_CONFIG_DIR || path.join(HOME, '.claude')
const IDLE_MS = 30 * 60e3
const MODES = ['default', 'acceptEdits', 'plan', 'auto', 'bypassPermissions']
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/

// ---------- static files ----------
const nm = p => path.join(HERE, 'node_modules', p)
const font = (f, n) => ({ [`/fonts/${n}.woff2`]: [nm(`@fontsource-variable/${f}/files/${f}-latin-wght-${n.endsWith('-i') ? 'italic' : 'normal'}.woff2`), 'font/woff2'] })
const FILES = {
  ...font('inter', 'inter'), ...font('inter', 'inter-i'), ...font('manrope', 'manrope'), ...font('space-grotesk', 'grotesk'), ...font('newsreader', 'news'), ...font('newsreader', 'news-i'), ...font('jetbrains-mono', 'jet'),
  '/': [path.join(HERE, 'public/index.html'), 'text/html; charset=utf-8'],
  '/app.js': [path.join(HERE, 'public/app.js'), 'text/javascript; charset=utf-8'],
  '/app.css': [path.join(HERE, 'public/app.css'), 'text/css; charset=utf-8'],
  '/theme.js': [path.join(HERE, 'public/theme.js'), 'text/javascript; charset=utf-8'],
  '/more.js': [path.join(HERE, 'public/more.js'), 'text/javascript; charset=utf-8'],
  '/share.js': [path.join(HERE, 'public/share.js'), 'text/javascript; charset=utf-8'],
  '/term.html': [path.join(HERE, 'public/term.html'), 'text/html; charset=utf-8'],
  '/term.js': [path.join(HERE, 'public/term.js'), 'text/javascript; charset=utf-8'],
  '/xterm.js': [nm('@xterm/xterm/lib/xterm.mjs'), 'text/javascript; charset=utf-8'],
  '/xterm-fit.js': [nm('@xterm/addon-fit/lib/addon-fit.mjs'), 'text/javascript; charset=utf-8'],
  '/xterm.css': [nm('@xterm/xterm/css/xterm.css'), 'text/css; charset=utf-8'],
  '/katex.js': [nm('katex/dist/katex.mjs'), 'text/javascript; charset=utf-8'],
  '/hljs.js': [nm('@highlightjs/cdn-assets/es/highlight.min.js'), 'text/javascript; charset=utf-8'],
  '/agents.js': [path.join(HERE, 'public/agents.js'), 'text/javascript; charset=utf-8'],
  '/map.js': [path.join(HERE, 'public/map.js'), 'text/javascript; charset=utf-8'],
  '/pets.js': [path.join(HERE, 'public/pets.js'), 'text/javascript; charset=utf-8'],
  '/sw.js': [path.join(HERE, 'public/sw.js'), 'text/javascript; charset=utf-8'],
  '/manifest.json': [path.join(HERE, 'public/manifest.json'), 'application/manifest+json'],
  '/badge.png': [path.join(HERE, 'public/badge.png'), 'image/png'],
  '/icon.png': [path.join(HERE, 'public/icon.png'), 'image/png'],
  '/marked.js': [nm('marked/lib/marked.esm.js'), 'text/javascript; charset=utf-8'],
  '/purify.js': [nm('dompurify/dist/purify.es.mjs'), 'text/javascript; charset=utf-8'],
}
// img-src has no remote hosts: text Claude repeats from a web page must not be able to call out.
// Opened without the closing slash (.../proxy/8123), the page's relative addresses point one folder too high and it shows unstyled. This one inline script adds the slash.
const SLASH = "if(!location.pathname.endsWith('/'))location.replace(location.pathname+'/'+location.search+location.hash)"
const CSP = `default-src 'none'; script-src 'self' 'sha256-${createHash('sha256').update(SLASH).digest('base64')}'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; frame-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'`
// The terminal draws with styles it makes itself, so only its own page (a frame) may use them.
const TERM_CSP = CSP.replace("style-src 'self'", "style-src 'self' 'unsafe-inline'")
// Each release gets its own script addresses, so an old cached script can never run with a new page.
// Worked out again whenever one of the files changes, so an update of the page needs no restart.
const PARTS = ['index.html', 'app.js', 'more.js', 'share.js', 'agents.js', 'pets.js', 'map.js', 'app.css', 'theme.js', 'term.html', 'term.js'].map(f => path.join(HERE, 'public', f)); let verAt = '', ver = ''
const version = () => { try { const at = PARTS.map(f => fs.statSync(f).mtimeMs).join(); if (at !== verAt) { ver = PARTS.reduce((h, f) => h.update(fs.readFileSync(f)), createHash('sha256').update(fs.readFileSync(import.meta.filename))).digest('hex').slice(0, 12); verAt = at } } catch {} return ver }
// Text goes out packed, once per version of a file. A browser that still has that version gets a short "unchanged".
const packed = new Map()
function reply(req, res, body, head) {
  const raw = Buffer.from(body), tag = `"${createHash('sha256').update(raw).digest('hex').slice(0, 20)}"`; head.etag = tag; head.vary = 'accept-encoding'
  if (req.headers['if-none-match']?.includes(tag.slice(1, -1))) { res.writeHead(304, head).end(); return }
  if (raw.length < 1400 || !/^(text|application)\//.test(head['content-type']) || !/\bgzip\b/.test(req.headers['accept-encoding'] || '')) { res.writeHead(200, head).end(raw); return }
  const send = z => { res.writeHead(200, { ...head, 'content-encoding': 'gzip' }).end(z) }, had = packed.get(tag); if (had) return send(had)
  zlib.gzip(raw, { level: 8 }, (e, z) => { if (e) { res.writeHead(200, head).end(raw); return } if (packed.size > 60) packed.clear(); packed.set(tag, z); send(z) })
}
const serve = (req, res) => {
  if (req.method === 'GET' && (req.url.startsWith('/gfont.css?') || req.url.startsWith('/gfont/'))) return void serveFont(req, res)
  if (req.method === 'GET' && req.url.startsWith('/dl/')) return void download(req, res).catch(e => { console.warn('download failed', e.message); res.destroy() })
  if (req.method === 'PUT' && req.url.startsWith('/up/')) return void receive(req, res).catch(e => { console.warn('upload failed', e.message); if (!res.headersSent) res.writeHead(500); res.end(e.message) })
  const f = req.method === 'GET' && FILES[req.url.split('?')[0]]
  if (!f) { res.writeHead(404).end('not found'); return }
  fs.readFile(f[0], (e, body) => {
    if (e) { res.writeHead(500).end(); return }
    // Every script of a release is asked for under the release's own address, so no cache on the way can mix two releases.
    if (/public\/(app|more|term)\.js$/.test(f[0])) body = String(body).replace(/'(\.\/)?(more\.js|share\.js|agents\.js|term\.html)'/g, `'$1$2?v=${version()}'`)
    const page = f[0].endsWith('.html'); if (page) body = String(body).replace('/*slash*/', SLASH).replace(/(src|href)="(app\.js|app\.css|theme\.js|term\.js)"/g, `$1="$2?v=${version()}"`)
    // An address with this release's number never changes what it means, so it can be kept.
    const mine = !page && new URL(req.url, 'http://x').searchParams.get('v') === version()
    reply(req, res, body, { 'content-type': f[1], 'cache-control': page ? 'no-store' : f[1] === 'font/woff2' ? 'private, max-age=2592000' : mine ? 'private, max-age=2592000, immutable' : 'private, no-cache', 'content-security-policy': f[0].endsWith('term.html') ? TERM_CSP : CSP, 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' })
  })
}
// The gate for paired devices checks its own name and calls serve itself.
const server = http.createServer((req, res) => {
  if (knownHost(req)) return serve(req, res)
  req.resume(); res.writeHead(421, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }).end('Pocket does not know this address. If it is yours, add its name to POCKET_HOSTS in the Pocket service and restart Pocket. The README explains how, under Security.\n')
})

// ---------- transcript -> small display items ----------
const cut = (s, n) => s.length > n ? s.slice(0, n) + `\n… ${s.length - n} more characters` : s
const slim = (v, n = 6000) => typeof v === 'string' ? cut(v, n) : Array.isArray(v) ? v.slice(0, 60).map(x => slim(x, n))
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, slim(x, n)])) : v
const asText = c => typeof c === 'string' ? c : Array.isArray(c) ? c.map(b => b.type === 'text' ? b.text : `[${b.type}]`).join('\n') : ''

function userText(t) {
  const hand = unwrap(t); if (hand) return hand
  const cmd = t.match(/<command-name>\s*(.*?)\s*<\/command-name>/s)
  if (cmd) return { k: 'user', text: (cmd[1] + ' ' + (t.match(/<command-args>(.*?)<\/command-args>/s)?.[1] || '')).trim() }
  const out = t.match(/^\s*<local-command-std(?:out|err)>(.*?)<\/local-command-std/s)
  if (out) return out[1].trim() ? { k: 'note', text: cut(out[1].replace(/\x1b\[[0-9;]*m/g, '').trim(), 4000) } : null
  if (/^\s*<task-notification>/.test(t)) return { k: 'note', text: t.match(/<summary>(.*?)<\/summary>/s)?.[1] || 'Background task update' }
  if (/^\s*<local-command-caveat>/.test(t)) return null
  t = t.replace(/<(system-reminder|ide_opened_file|ide_selection|ide_diagnostics)>.*?<\/\1>/gs, '').trim()
  if (!t) return null
  if (/^\[Request interrupted/.test(t)) return { k: 'note', text: 'Stopped' }
  return { k: 'user', text: t }
}

const toItems = m => { const at = m.timestamp ? Date.parse(m.timestamp) : Date.now(); return rawItems(m).map(i => ({ ...i, u: m.uuid, at })) }
function rawItems(m) {
  if (m.parent_tool_use_id) return []            // a subagent's own steps stay inside its tool card
  const c = m.message?.content
  const blocks = typeof c === 'string' ? [{ type: 'text', text: c }] : c || []
  const out = []
  if (m.type === 'assistant') {
    for (const b of blocks) {
      if (b.type === 'text' && b.text.trim()) out.push({ k: 'text', text: b.text })
      else if (b.type === 'thinking' && b.thinking?.trim()) out.push({ k: 'think', text: cut(b.thinking, 12000) })
      else if (b.type === 'tool_use') out.push({ k: 'tool', id: b.id, name: b.name, input: slim(b.input) })
    }
  } else if (m.type === 'user') {
    let images = 0, user = null
    for (const b of blocks) {
      if (b.type === 'tool_result') out.push({ k: 'result', id: b.tool_use_id, err: !!b.is_error, text: cut(asText(b.content), 6000), agent: asText(b.content).match(/\bagentId: ([\w-]+)/)?.[1] })
      else if (b.type === 'image') images++
      else if (b.type === 'text' && m.isCompactSummary) out.push({ k: 'note', text: 'Earlier messages were summarized' })
      else if (b.type === 'text' && !m.isSynthetic) {
        const u = userText(b.text)
        if (u?.k === 'user' && user) user.text += '\n\n' + u.text
        else if (u) { out.push(u); if (u.k === 'user') user = u }
      }
    }
    if (images && !m.isSynthetic) { if (user) user.images = images; else if (!out.length) out.push({ k: 'user', text: '', images }) }
  }
  return out
}
const history = async id => agents.has(id) ? agents.history(id) : (await getSessionMessages(id)).flatMap(toItems)
const chatInfo = async id => agents.has(id) ? agents.info(id) : getSessionInfo(id)

// ---------- sessions open in another program (VS Code, a terminal) ----------
function openElsewhere() {
  const map = new Map()
  const mine = new Set([...lives.values()].map(l => l.id))
  let names = []
  try { names = fs.readdirSync(path.join(CONFIG, 'sessions')) } catch {}
  for (const n of names) {
    if (!/^\d+\.json$/.test(n)) continue
    try {
      const s = JSON.parse(fs.readFileSync(path.join(CONFIG, 'sessions', n), 'utf8'))
      process.kill(s.pid, 0)
      if (Number(fs.readFileSync(`/proc/${s.pid}/stat`, 'utf8').split(') ').pop().split(' ')[1]) === process.pid) continue   // started by Pocket itself
      if (!mine.has(s.sessionId)) map.set(s.sessionId, { where: s.entrypoint === 'claude-vscode' ? 'VS Code' : 'another program', busy: s.status === 'busy', waiting: s.status === 'waiting' })
    } catch {}
  }
  return map
}

// ---------- the model VS Code uses, and what a chat used last ----------
const SETTINGS = process.env.POCKET_SETTINGS || path.join(CONFIG, 'settings.json')
let vscode = { model: '', efforts: {}, effort: '', fast: false, think: true }, vscodeRaw = '', vscodeAt = 0
function readVscode(first) {
  let v
  try { const s = JSON.parse(fs.readFileSync(SETTINGS, 'utf8')); v = { model: typeof s.model === 'string' ? s.model : '', efforts: Object.fromEntries(Object.entries(s.modelSettings || {}).map(([k, x]) => [k, x?.effortLevel]).filter(([, e]) => EFFORTS.includes(e))), effort: EFFORTS.includes(s.effortLevel) ? s.effortLevel : '', fast: s.fastMode === true, think: s.alwaysThinkingEnabled !== false } }
  catch (e) { if (e.code !== 'ENOENT') return; v = { model: '', efforts: {}, effort: '', fast: false, think: true } }   // half-written file: look again next time
  const raw = JSON.stringify(v); if (raw === vscodeRaw) return
  vscode = v; vscodeRaw = raw; if (!first) { vscodeAt = Date.now(); for (const c of clients) c.tx({ t: 'vscode', vscode, at: vscodeAt }) }
}

const paths = new Map()
function transcript(id) {
  const old = paths.get(id); if (old && fs.existsSync(old)) return old
  const root = path.join(CONFIG, 'projects')
  for (const d of fs.readdirSync(root)) { const f = path.join(root, d, id + '.jsonl'); if (fs.existsSync(f)) { paths.set(id, f); return f } }
}
// Read the end of the transcript: the last model and effort, and prompts typed in VS Code that Claude has not picked up yet.
function tail(id) {
  const out = { queued: 0, model: '', effort: '', at: 0 }
  try {
    const f = transcript(id); if (!f) return out
    const fd = fs.openSync(f, 'r'); let text
    try { const size = fs.fstatSync(fd).size, n = Math.min(size, 4 << 20), b = Buffer.alloc(n); fs.readSync(fd, b, 0, n, size - n); text = b.toString('utf8') } finally { fs.closeSync(fd) }
    let q = []
    for (const l of text.split('\n')) {
      const op = l.includes('"queue-operation"'); if (!op && !l.includes('"type":"assistant"')) continue
      let m; try { m = JSON.parse(l) } catch { continue }
      if (m.type === 'queue-operation') {
        if (m.operation === 'enqueue') q.push({ u: m.commandUuid, c: m.content })
        else if (m.operation === 'popAll') q = []
        else { const i = q.findIndex(x => m.commandUuid && x.u === m.commandUuid); q.splice(Math.max(i, 0), 1) }
      } else if (m.type === 'assistant' && !m.isSidechain && m.message?.model && m.message.model !== '<synthetic>') { out.model = m.requestedModel || m.message.model; out.effort = EFFORTS.includes(m.effort) ? m.effort : ''; out.at = Date.parse(m.timestamp) || 0 }
    }
    out.queued = q.filter(x => !/^\s*<task-notification/.test(typeof x.c === 'string' ? x.c : '')).length
  } catch {}
  return out
}

// ---------- chats running here ----------
const lives = new Map()   // key (first session id) -> Live
const clients = new Set()
let models = null
const cleanEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE_CODE_|CLAUDECODE$|CLAUDE_AGENT_)/.test(k)))
const PICS = 'The user reads this chat in Pocket, a web page on their phone or laptop. Pocket shows pictures from this machine inside your messages: write ![short description](/absolute/path.png) (png, jpg, gif, webp or svg, up to 2 MB for svg and 12 MB for the rest; put a path with spaces in <>). When the user asks to see a picture, or you made one for them, show it this way. Pictures from web addresses are not loaded.'
const COMMON = { settingsDelivery: 'initialize', pathToClaudeCodeExecutable: CLAUDE, settingSources: ['user', 'project', 'local'], systemPrompt: { type: 'preset', preset: 'claude_code', append: PICS } }
const slimCommands = c => c.map(x => ({ name: x.name, hint: (x.argumentHint || '').slice(0, 300), aliases: x.aliases, builtin: x.builtin, description: cut((x.description || '').replace(/ \((user|project|local)\)$/, ''), 160) }))
function setModels(m) {
  models = m.map(x => ({ value: x.value, name: x.displayName, description: x.description, full: x.resolvedModel, efforts: x.supportsEffort ? x.supportedEffortLevels || [] : [], fast: !!x.supportsFastMode, auto: !!x.supportsAutoMode, thinkOff: !!x.supportsThinkingOff }))
  for (const c of clients) c.tx({ t: 'models', models })
}

// Ask Claude Code for the commands and models of a folder without starting a chat (no tokens used).
const probes = new Map()
function probe(cwd) {
  const old = probes.get(cwd); if (old && Date.now() - old.at < 5 * 60e3) return old.p
  let end
  const q = query({ prompt: (async function* () { await new Promise(r => { end = r }) })(), options: { ...COMMON, cwd, env: cleanEnv(), persistSession: false } })
  ;(async () => { try { for await (const _ of q); } catch {} })()
  let timer
  const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error('Claude Code did not answer')), 20e3) })
  const p = Promise.race([Promise.all([q.supportedCommands(), q.supportedModels()]), late])
    .then(([c, m]) => { setModels(m); return slimCommands(c) })
    .catch(e => { probes.delete(cwd); throw e })
    .finally(() => { clearTimeout(timer); end?.(); try { q.close() } catch {} })
  if (probes.size > 30) probes.clear()
  probes.set(cwd, { at: Date.now(), p })
  return p
}

// ---------- notifications ----------
const watching = id => [...clients].some(c => c.watch === id && c.visible)
// A window can be in view with nobody at it, so notifications also ask for the focus and recent input.
const attended = id => [...clients].some(c => c.watch === id && c.visible && c.here !== false)
const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length <= n ? s : s.slice(0, n - 1).replace(/\s+\S{0,24}$/, '').replace(/[\s,;:.]+$/, '') + '…' }
// A reply as one plain line: no code, tables, pictures or Markdown signs.
const plain = s => String(s || '').replace(/```[\s\S]*?(```|$)/g, ' ').replace(/^\s*\|.*$/gm, ' ').replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  .replace(/^\s*(#{1,6}|>|[-*+]|\d+\.)\s+/gm, '').replace(/^\s*[-*_]{3,}\s*$/gm, ' ').replace(/(\*\*|__|~~|`)/g, '').replace(/(^|\s)[*_](\S[^*_\n]*)[*_](?=\W|$)/g, '$1$2')
async function notify(kinds, id, body, fallback) {
  if (!kinds.every(push.wants) || attended(id)) return
  const info = await chatInfo(id).catch(() => null)
  await push.notify(kinds, { id, kind: kinds.includes('ask') ? 'ask' : 'done', at: Date.now(), title: clip(info?.customTitle || info?.summary || fallback || 'Claude Code', 60), body: clip(body, 160) })
}
const askText = (name, i) => name === 'AskUserQuestion' ? i.questions?.[0]?.question || 'Claude has a question' : name === 'ExitPlanMode' ? 'The plan is ready for you to review'
  : name === 'Bash' ? `Asks to run a command${i.description ? ': ' + i.description : ''}` : `Asks to use ${name.replace(/^mcp__/, '').replaceAll('__', ': ')}${i.file_path ? ' on ' + path.basename(i.file_path) : ''}`

// Chats in VS Code or a terminal: notice when they stop working.
let before = new Map()
setInterval(() => {
  if (!push.wants('other')) { before = new Map(); return }
  const now = openElsewhere()
  for (const [id, s] of now) {
    const was = before.get(id); if (!was) continue
    if (s.waiting && !was.waiting) notify(['other', 'ask'], id, `Needs you in ${s.where}`)
    else if (was.busy && !s.busy && !s.waiting && startedBy(id) == null) notify(['other', 'done'], id, `Finished in ${s.where}`)
  }
  before = now
}, 3000).unref()

// Agents of a chat as Claude Code saves them on disk: for chats open in VS Code, and for work from before this run.
function diskJobs(id, running) {
  const out = []
  try {
    const f = transcript(id); if (!f) return out
    const dir = path.join(f.slice(0, -6), 'subagents')
    for (const n of fs.readdirSync(dir)) {
      const a = n.match(/^agent-([\w-]+)\.meta\.json$/)?.[1]; if (!a) continue
      try {
        const m = JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8')), s = fs.statSync(path.join(dir, `agent-${a}.jsonl`)), on = running && !m.finished && Date.now() - s.mtimeMs < 15 * 60e3
        out.push({ id: a, type: 'local_agent', agent: m.agentType, about: cut(m.description || m.agentType || 'Agent', 200), tool: m.toolUseId, depth: m.spawnDepth || 1, status: on ? 'running' : m.finished ? 'completed' : 'stopped', started: Math.round(s.birthtimeMs), ended: on ? null : Math.round(s.mtimeMs) })
      } catch {}
    }
  } catch {}
  return out.sort((x, y) => y.started - x.started).slice(0, 40)
}

class Live {
  constructor({ id, cwd, mode, model, effort, fast, think, items = [], ...rest }) {
    this.effort = effort || ''; this.think = think !== false; this.taskList = []; this.jobs = new Map(); this.keepUntil = 0; this.crons = 0; this.percent = null; this.fast = !!fast; this.fastState = null; this.suggestion = ''
    this.id = id; this.cwd = cwd; this.mode = mode; this.model = model || ''
    this.items = items; this.partial = null; this.busy = false; this.tasks = 0
    this.asks = new Map(); this.inbox = []; this.wake = null; this.closed = false; this.touched = Date.now(); this.commands = []
    this.start(rest)
  }
  // Agents other than Claude Code replace this; see agents/index.mjs.
  start({ resume, fork }) {
    const { id, cwd, mode, model, effort, fast, think } = this
    this.q = query({
      prompt: this.input(),
      options: {
        ...COMMON, cwd, env: cleanEnv(), promptSuggestions: true,
        ...(resume ? { resume, ...(fork ? { forkSession: true, sessionId: id } : {}) } : { sessionId: id }),
        ...(model ? { model } : {}), ...(effort ? { effort } : {}), settings: { ...(fast ? { fastMode: true } : {}), ...(think === false ? { alwaysThinkingEnabled: false } : {}) }, enableFileCheckpointing: true,
        permissionMode: mode, allowDangerouslySkipPermissions: true,   // only makes Bypass selectable; the mode itself decides
        includePartialMessages: true,
        canUseTool: (name, input, o) => this.ask(name, input, o),
        stderr: s => { this.err = (s || '').trim().slice(-500) || this.err },
      },
    })
    this.run()
    this.q.supportedCommands().then(c => { this.commands = slimCommands(c); this.emit({ t: 'commands', commands: this.commands }) }).catch(() => {})
    this.q.supportedModels().then(setModels).catch(() => {})
  }
  async *input() {
    while (!this.closed) {
      if (this.inbox.length) yield this.inbox.shift()
      else await new Promise(r => { this.wake = r })
    }
  }
  // ---------- agents and background commands ----------
  jobList() { const mine = [...this.jobs.values()]; return [...mine, ...diskJobs(this.id, false).filter(d => !this.jobs.has(d.id))].sort((a, b) => b.started - a.started).slice(0, 40) }
  get running() { let n = 0; for (const j of this.jobs.values()) if (j.status === 'running') n++; return n }
  tellJobs() { this.jobTimer ??= setTimeout(() => { this.jobTimer = null; this.emit({ t: 'jobs', jobs: this.jobList() }); if (this.told !== this.running) { this.told = this.running; pushList() } }, 250) }
  job(m) {
    const k = m.subtype, end = (j, status, at) => { if (j.status === 'running') { j.status = status === 'killed' ? 'stopped' : status; j.ended = at || Date.now() } }
    const make = t => { let j = this.jobs.get(t.task_id); if (!j) this.jobs.set(t.task_id, j = { id: t.task_id, type: t.task_type, agent: t.subagent_type, about: cut(String(t.description || t.task_type || 'Task'), 200), tool: t.tool_use_id, status: 'running', started: Date.now(), ended: null }); j.tool ||= t.tool_use_id; return j }
    if (k === 'background_tasks_changed') {
      const now = new Set()
      for (const t of m.tasks) if (!t.ambient) { make(t).bg = true; now.add(t.task_id) }
      for (const j of this.jobs.values()) if (j.bg && !now.has(j.id)) end(j, 'completed')
    } else if (k === 'task_started') {
      // Claude's ordinary commands, and commands inside an agent, show in their own transcript.
      if (m.ambient || m.owned_by_subagent || (m.task_type !== 'local_agent' && !m.is_backgrounded)) return
      const j = make(m); j.bg = !!m.is_backgrounded
    } else {
      const j = this.jobs.get(m.task_id); if (!j) return
      if (m.usage) { j.tokens = m.usage.total_tokens; j.uses = m.usage.tool_uses }
      if (k === 'task_progress') j.now = cut(m.summary || m.description || '', 160)
      else if (k === 'task_updated') { if (m.patch.is_backgrounded) j.bg = true; if (['completed', 'failed', 'killed'].includes(m.patch.status)) end(j, m.patch.status, m.patch.end_time) }
      else if (k === 'task_notification') { j.status === 'running' ? end(j, m.status) : m.status !== 'completed' && (j.status = m.status); j.summary = cut(m.summary || '', 400) }
    }
    if (this.jobs.size > 60) for (const [id, j] of this.jobs) { if (this.jobs.size <= 60) break; if (j.status !== 'running') this.jobs.delete(id) }
    this.tellJobs()
  }
  // A chat that will wake itself up later must not be unloaded or restarted before then.
  planned(m) {
    for (const b of Array.isArray(m.message?.content) ? m.message.content : []) if (b.type === 'tool_use') {
      if (b.name === 'ScheduleWakeup') this.keepUntil = b.input?.stop ? 0 : Date.now() + (Math.min(3600, Math.max(60, Number(b.input?.delaySeconds) || 0)) + 300) * 1000
      else if (b.name === 'CronCreate') this.crons++
      else if (b.name === 'CronDelete') this.crons = Math.max(0, this.crons - 1)
    }
  }
  get needed() { return this.busy || this.tasks > 0 || this.running > 0 || this.asks.size > 0 || this.inbox.length > 0 || this.crons > 0 || Date.now() < this.keepUntil }
  emit(m) { this.flush(); for (const c of clients) if (c.watch === this.id) c.tx({ ...m, id: this.id }) }
  // Words are sent in small groups, not one message each, and not at all to a phone whose screen is off: it gets the whole text on return.
  say(d) { this.words = (this.words || '') + d; this.wt ||= setTimeout(() => this.flush(), 70) }
  flush() { clearTimeout(this.wt); this.wt = 0; const d = this.words; this.words = ''; if (d) for (const c of clients) if (c.watch === this.id) c.visible === false ? c.behind = true : c.tx({ t: 'delta', d, id: this.id }) }
  add(items) { if (items.length) { this.items.push(...items); this.emit({ t: 'items', items }) } }
  state() { return { busy: this.busy, mode: this.mode, model: this.model, effort: this.effort, fast: this.fast, think: this.think, percent: this.percent, fastState: this.fastState, suggestion: this.suggestion, tasks: this.tasks, live: !this.closed, by: this.by } }
  setBusy(b) { this.busy = b; this.touched = Date.now(); this.emit({ t: 'state', ...this.state() }); pushList() }

  send(text, images, hand) {
    const content = images.map(i => ({ type: 'image', source: { type: 'base64', media_type: i.type, data: i.data } }))
    if (text) content.push({ type: 'text', text })
    if (hand) content.unshift({ type: 'text', text: wrap(hand) })
    const u = randomUUID()
    this.inbox.push({ type: 'user', uuid: u, message: { role: 'user', content }, parent_tool_use_id: null })
    this.add([...(hand ? [{ ...hand.item, u }] : []), { k: 'user', text, images: images.length || undefined, u, at: Date.now() }])
    this.suggestion = ''; this.setBusy(true)
    this.wake?.()
  }
  ask(name, input, o) {
    return new Promise(resolve => {
      const ask = { id: randomUUID(), name, input: slim(input, 20000), title: o.title, description: o.description, reason: o.decisionReason,
        always: !!o.suggestions?.length && !o.suppressAlwaysAllowRule }
      const done = r => { if (!this.asks.delete(ask.id)) return; this.emit({ t: 'asked', ask: ask.id }); pushList(); resolve(r) }
      this.asks.set(ask.id, { ask, input, suggestions: o.suggestions, done })
      o.signal.addEventListener('abort', () => done({ behavior: 'deny', message: 'Cancelled' }))
      this.emit({ t: 'ask', ask }); pushList()
      notify(['ask'], this.id, askText(name, input), this.firstText()).catch(() => {})
    })
  }
  firstText() { return this.items.find(i => i.k === 'user')?.text.slice(0, 80) }
  async tune({ model = '', effort = '', fast = false, think = true }) {
    if (model !== this.model) { await this.q.setModel(model || undefined); this.model = model }
    if (effort !== this.effort || fast !== this.fast || think !== this.think) { await this.q.applyFlagSettings({ effortLevel: effort || null, fastMode: fast || null, alwaysThinkingEnabled: think ? null : false }); this.effort = effort; this.fast = fast; this.think = think; this.fastState = null }
  }
  answer({ ask, allow, always, message, answers }) {
    const a = this.asks.get(ask); if (!a) return
    this.touched = Date.now()
    if (!allow) return a.done({ behavior: 'deny', message: message || 'The user declined this action.' })
    a.done({ behavior: 'allow', updatedInput: answers ? { ...a.input, answers } : a.input, ...(always && a.ask.always ? { updatedPermissions: a.suggestions } : {}) })
  }
  async run() {
    try {
      for await (const m of this.q) {
        this.touched = Date.now()
        if (m.type === 'stream_event') {
          if (m.parent_tool_use_id) continue
          const e = m.event
          if (e.type === 'content_block_start') {
            this.partial = ['text', 'thinking'].includes(e.content_block.type) ? { k: e.content_block.type === 'text' ? 'text' : 'think', text: '' } : null
            this.emit({ t: 'partial', partial: this.partial })
          } else if (e.type === 'content_block_delta' && this.partial) {
            const d = e.delta.text ?? e.delta.thinking
            if (d) { this.partial.text += d; this.say(d) }
          }
        } else if (m.type === 'assistant' || m.type === 'user') {
          if (m.isReplay) continue
          if (m.type === 'assistant' && !m.parent_tool_use_id) this.partial = null
          if (m.type === 'assistant') this.planned(m)
          this.add(toItems(m))
        } else if (m.type === 'result') {
          this.partial = null; this.fastState = m.fast_mode_state || this.fastState
          const last = this.items.findLast(i => i.k === 'text' || i.k === 'user'), quiet = this.stopping || this.inbox.length || this.tasks
          if (m.is_error && !this.stopping) this.add([{ k: 'note', err: true, text: cut(String(m.result || m.errors?.join('\n') || m.subtype), 1500) }])
          this.stopping = false
          this.setBusy(this.inbox.length > 0)
          if (!watching(this.id)) { saved.unread[this.id] = 1; save() }
          this.q.getContextUsage().then(c => { this.percent = c.percentage; this.emit({ t: 'state', ...this.state() }) }).catch(() => {})
          if (!quiet) notify(['done'], this.id, m.is_error ? 'Stopped with an error: ' + plain(m.result || m.errors?.join(' ') || m.subtype) : (last?.k === 'text' && plain(last.text).trim()) || 'Finished', this.firstText()).catch(() => {})
        } else if (m.type === 'rate_limit_event') {
          const r = m.rate_limit_info, key = r.status + r.rateLimitType
          if (r.status !== 'allowed' && this.limitKey !== key) { this.limitKey = key; this.add([{ k: 'note', err: r.status === 'rejected', text: `${r.status === 'rejected' ? 'Usage limit reached' : `Close to your usage limit${r.utilization ? ` (${Math.round(r.utilization * (r.utilization <= 1 ? 100 : 1))}%)` : ''}`}${r.resetsAt ? `. Resets ${new Date(r.resetsAt * 1000).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}` }]) }
        } else if (m.type === 'prompt_suggestion') {
          if (!this.busy) { this.suggestion = cut(m.suggestion, 500); this.emit({ t: 'state', ...this.state() }) }
        } else if (m.type === 'system') {
          if (m.subtype.startsWith('task_') || m.subtype === 'background_tasks_changed') this.job(m)
          if (m.subtype === 'init') {
            if (m.session_id !== this.id) this.moved(m.session_id)
            this.mode = m.permissionMode || this.mode; this.fastState = m.fast_mode_state || this.fastState
            if (!this.busy) this.setBusy(true); else this.emit({ t: 'state', ...this.state() })
          } else if (m.subtype === 'status' && m.permissionMode) { this.mode = m.permissionMode; this.emit({ t: 'state', ...this.state() }) }
          else if (m.subtype === 'background_tasks_changed') { this.taskList = m.tasks.filter(t => !t.ambient).map(t => ({ id: t.task_id, type: t.task_type, agent: t.subagent_type, about: t.description })); this.tasks = this.taskList.length; this.emit({ t: 'state', ...this.state() }) }
          else if (m.subtype === 'compact_boundary') this.add([{ k: 'note', text: 'Earlier messages were summarized' }])
          else if (m.subtype === 'local_command_output') this.add([{ k: 'note', text: cut(String(m.content || ''), 4000) }])
          else if (m.subtype === 'session_state_changed' && m.state === 'idle' && !this.inbox.length && this.busy) this.setBusy(false)
        }
      }
    } catch (e) {
      if (!this.closed) this.add([{ k: 'note', err: true, text: cut(`Claude Code stopped: ${e.message}${this.err ? '\n' + this.err : ''}`, 1500) }])
    }
    this.close()
  }
  // An agent other than Claude Code is done with a message.
  finished(stopped, error) {
    const last = this.items.findLast(i => i.k === 'text' || i.k === 'user'), more = this.inbox.length > 0
    this.setBusy(more); if (!watching(this.id)) { saved.unread[this.id] = 1; save() }
    if (!stopped && !more) notify(['done'], this.id, error ? 'Stopped with an error: ' + plain(error) : (last?.k === 'text' && plain(last.text).trim()) || 'Finished', this.firstText()).catch(() => {})
  }
  moved(id) {            // /clear and similar give the chat a new id
    const old = this.id
    lives.delete(old); this.emit({ t: 'moved', to: id })
    for (const c of clients) if (c.watch === old) c.watch = id
    this.id = id; lives.set(id, this)
  }
  close() {
    if (this.closed) return
    this.closed = true; this.busy = false; this.partial = null; this.tasks = 0
    for (const j of this.jobs.values()) if (j.status === 'running') { j.status = 'stopped'; j.ended = Date.now() }
    this.emit({ t: 'jobs', jobs: this.jobList() })
    for (const a of [...this.asks.values()]) a.done({ behavior: 'deny', message: 'Session closed' })
    this.wake?.(); try { this.q.close() } catch {}
    if (lives.get(this.id) === this) lives.delete(this.id)
    this.emit({ t: 'state', ...this.state() }); pushList()
  }
}
setInterval(() => {
  for (const l of lives.values()) if (!l.needed && Date.now() - l.touched > IDLE_MS) l.close()
}, 60e3).unref()

const STATE = process.env.POCKET_STATE || path.join(HOME, '.local/state/pocket')
const hasClaude = () => !!which(CLAUDE)
const agents = makeAgents({ hasClaude, STATE, Live, cleanEnv, clients, pushList: () => pushList(), about: PICS, cut, slim, handed: id => handoff.text(id) })
const handoff = makeHandoff({ STATE, read: async id => lives.get(id)?.items || await history(id), info: chatInfo, nameOf: id => agents.has(id) ? agents.name(id) : 'Claude' })

// ---------- websocket API ----------
const project = projects({ HOME, CONFIG, file: path.join(process.env.POCKET_STATE || path.join(HOME, '.local/state/pocket'), 'projects.json'), changed: () => pushList() })
// Who started a chat, when that was not you. A chat you wrote in, or took out of there, is yours from then on.
const startedBy = (id, size) => { if (saved.kept[id] || lives.has(id)) return null; const f = transcript(id); try { return f ? madeBy(id, f, size ?? fs.statSync(f).size) : null } catch { return null } }
async function sessionList() {
  const other = openElsewhere()
  // An agent can start hundreds of chats in an hour. They are counted apart, so they never push yours out of the list.
  const left = { own: 150, made: 150 }, rows = []
  for (const s of await listSessions({ limit: 600 }).catch(() => [])) { if (!s.cwd || s.cwd.startsWith('/tmp/')) continue; s.from = startedBy(s.sessionId, s.fileSize) ?? undefined; if (left[s.from == null ? 'own' : 'made']-- > 0) rows.push(s) }
  const seen = new Set(rows.map(r => r.sessionId))
  const list = rows.map(s => ({ id: s.sessionId, title: cut(s.customTitle || s.summary || s.firstPrompt || 'Untitled', 120), cwd: s.cwd, at: s.lastModified, archived: !!s.archived, from: s.from }))
  list.push(...agents.rows()); for (const r of agents.rows()) seen.add(r.id)
  for (const l of lives.values()) if (!seen.has(l.id)) list.unshift({ id: l.id, title: l.items.find(i => i.k === 'user')?.text.slice(0, 80) || 'New chat', cwd: l.cwd, at: l.touched })
  return list.map(s => {
    const l = lives.get(s.id), o = other.get(s.id)
    const p = saved.project[s.id] ?? project.name(s)
    return { ...s, project: p, look: Object.hasOwn(saved.look, p) ? saved.look[p] : {}, moved: s.id in saved.project, unread: !!saved.unread[s.id], shared: !!saved.share[s.id], busy: l ? l.busy : !!o?.busy, jobs: l ? l.running : 0, asks: l ? l.asks.size : o?.waiting ? 1 : 0, where: o?.where }
  })
}
let listTimer
function pushList() {
  clearTimeout(listTimer)
  listTimer = setTimeout(async () => { const list = await sessionList().catch(() => null); if (list) for (const c of clients) c.visible === false ? c.oldList = true : c.tx({ t: 'list', list }) }, 250)
}

async function snapshot(c, id, limit = 150) {
  const l = lives.get(id)
  const items = l ? l.items : await history(id)
  if (c.watch !== id) return
  const info = l ? null : await chatInfo(id)
  const o = openElsewhere().get(id), end = l ? null : agents.has(id) ? { queued: 0, ...agents.last(id) } : tail(id)
  if (c.watch !== id) return
  c.limit = limit
  l?.flush()
  c.tx({ t: 'open', id, agent: agents.agentOf(id), cwd: l?.cwd || info?.cwd, items: items.slice(-limit), more: Math.max(0, items.length - limit), partial: l?.partial || null,
    asks: l ? [...l.asks.values()].map(a => a.ask) : [], commands: l?.commands || [], where: o?.where, jobs: l ? l.jobList() : diskJobs(id, !!o),
    state: l ? l.state() : { busy: !!o?.busy, live: false, queued: o?.busy ? end.queued : 0, last: { model: end.model, effort: end.effort, at: end.at } } })
}

function checkDir(p) {
  const d = path.resolve(HOME, String(p || '').replace(/^~(?=\/|$)/, HOME))
  if (!fs.statSync(d, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`No such folder: ${d}`)
  return d
}

const rpc = makeRpc({ map: makeMap({ lives, openElsewhere, transcript, diskJobs }), lives, COMMON, cleanEnv, checkDir, CONFIG, toItems, history, openElsewhere, pushList, probe, agents, chatInfo, handoff, gate: () => gate })
// What works in chats of agents other than Claude Code.
const SHARED = new Set(['read', 'changes', 'find', 'export', 'share', 'sharePut', 'shareEnd', 'project', 'archive', 'unread', 'remove', 'marks', 'tasks'])
// A change of mode or model takes a moment. A message sent right after it waits for it, or it would run with the old mode.
// Changes go one after the other. `by` marks the pick, so the page knows which of its picks the state already has in it, also when the change failed.
const change = (l, by, f) => { const p = Promise.resolve(l.changing).then(f).finally(() => { l.by = String(by || '').slice(0, 20); l.emit({ t: 'state', ...l.state() }) }); l.changing = Promise.race([p.catch(() => {}), new Promise(r => setTimeout(r, 10e3).unref())]); return p }
const api = {
  async rpc(c, m) {
    if (!Object.hasOwn(rpc, m.do)) return c.tx({ t: 're', r: m.r, error: 'Unknown request' })
    const other = agents.has(m.a?.id) ? m.a.id : agents.has(m.a?.chat) ? m.a.chat : null
    if (other && !SHARED.has(m.do)) return c.tx({ t: 're', r: m.r, error: `This does not work in ${agents.name(other)} chats` })
    try { c.tx({ t: 're', r: m.r, data: await rpc[m.do](m.a || {}) ?? null }) } catch (e) { c.tx({ t: 're', r: m.r, error: e.message }) }
  },
  async oops(c, m) { console.warn('page error:', String(m.text).slice(0, 600)) },
  async list(c) { c.tx({ t: 'version', v: version() }); c.tx({ t: 'list', list: await sessionList() }); if (models) c.tx({ t: 'models', models }); c.tx({ t: 'vscode', vscode, at: vscodeAt }); c.tx({ t: 'key', key: push.publicKey }); c.tx({ t: 'agents', agents: agents.view(), missing: agents.missing(), claude: hasClaude() }); agents.look().catch(() => {}) },
  async vis(c, m) {
    c.visible = !!m.on; c.here = m.here !== false; if (!c.visible) return
    if (c.behind) { c.behind = false; const l = lives.get(c.watch); if (l) { l.flush(); c.tx({ t: 'partial', id: l.id, partial: l.partial || null }) } }
    if (c.oldList) { c.oldList = false; c.tx({ t: 'list', list: await sessionList() }) }
  },
  async subscribe(c, m) { push.subscribe(m.sub, m.prefs); gate.pushes(c.device, m.sub.endpoint); if (m.test) await push.test(m.sub.endpoint); c.tx({ t: 'subscribed', test: !!m.test }) },
  async unsubscribe(c, m) { push.unsubscribe(String(m.endpoint)) },
  async open(c, m) { if (!UUID.test(m.id)) throw new Error('Bad chat id'); c.watch = m.id; c.stamp = null; c.jobs = null; if (saved.unread[m.id]) { delete saved.unread[m.id]; save(); pushList() } await snapshot(c, m.id, Math.min(m.limit || 150, 5000)) },
  async leave(c) { c.watch = null },
  async send(c, m) {
    const text = String(m.text || '').trim()
    const images = (m.images || []).slice(0, 8).filter(i => /^image\/(png|jpeg|gif|webp)$/.test(i.type) && typeof i.data === 'string')
    if (!text && !images.length) return
    const mode = MODES.includes(m.mode) ? m.mode : 'default'
    const pick = { mode, model: typeof m.model === 'string' ? m.model : '', effort: EFFORTS.includes(m.effort) ? m.effort : '', fast: m.fast === true, think: m.think !== false }
    if (m.id && UUID.test(m.id) && !agents.has(m.id) && startedBy(m.id) != null) { saved.kept[m.id] = 1; save() }
    let l = m.id && lives.get(m.id), hand = null
    if (!l) {
      if (m.id && !UUID.test(m.id)) throw new Error('Bad chat id')
      // A new chat that takes another one along. That one is only read.
      const fresh = m.id || randomUUID(); if (!m.id && m.from) {
        if (!UUID.test(m.from)) throw new Error('Bad chat id'); const to = String(m.agent || 'claude'); lives.get(m.from)?.flush()
        hand = await handoff.make(m.from, fresh, { room: to === 'llama' ? 12000 : 60000, busy: !!(lives.get(m.from)?.busy || openElsewhere().get(m.from)?.busy), next: to === 'claude' ? 'Claude' : agents.names()[to] || to })
      }
      if (agents.has(m.id) || !m.id && m.agent && m.agent !== 'claude') {
        const old = m.id ? agents.info(m.id) : null
        const made = await (starting.get(m.id) || (() => { const p = agents.start({ id: fresh, agent: old?.agent || String(m.agent), cwd: checkDir(old?.cwd || m.cwd), ...pick, effort: typeof m.effort === 'string' ? m.effort.slice(0, 40) : '', saved: !!old }).then(x => { lives.set(x.id, x); return x }).finally(() => starting.delete(m.id)); if (m.id) starting.set(m.id, p); return p })())
        l = made
      } else if (m.id) {
        const other = openElsewhere().get(m.id)
        if (other && !m.fork && (!m.force || other.busy)) { c.tx({ t: 'conflict', id: m.id, ...other }); return }
        const info = await getSessionInfo(m.id)
        if (!info) throw new Error('Chat not found')
        const items = await history(m.id)
        const cwd = checkDir(info.cwd)
        l = lives.get(m.id)                      // a second tap may have started it while we were reading
        if (!l || m.fork) { l = new Live({ id: m.fork ? randomUUID() : m.id, cwd, ...pick, items, resume: m.id, fork: m.fork }); lives.set(l.id, l) }
      } else { l = new Live({ id: fresh, cwd: checkDir(m.cwd), ...pick }); lives.set(l.id, l) }
      if (c.watch !== l.id) { c.watch = l.id; await snapshot(c, l.id) }
    }
    await l.changing                             // a mode or model picked just before must count for this message
    c.tx({ t: 'sent', n: m.n })
    l.send(text, images, hand)
  },
  async answer(c, m) { lives.get(m.id)?.answer(m) },
  async stop(c, m) { const l = lives.get(m.id); if (l?.busy) { l.stopping = true; await l.q.interrupt() } },
  async mode(c, m) {
    const l = lives.get(m.id); if (!l || !MODES.includes(m.mode)) return
    await change(l, m.by, async () => { const r = await l.q.setPermissionMode(m.mode); l.mode = r?.mode || m.mode })
  },
  async tune(c, m) { const l = lives.get(m.id); if (l) await change(l, m.by, () => l.tune({ model: String(m.model || ''), effort: EFFORTS.includes(m.effort) || agents.has(m.id) && typeof m.effort === 'string' ? m.effort.slice(0, 40) : '', fast: m.fast === true, think: m.think !== false })) },
  async rename(c, m) { const t = String(m.title || '').trim().slice(0, 120); if (t && agents.has(m.id)) agents.rename(m.id, t); else if (t && UUID.test(m.id)) { await renameSession(m.id, t); pushList() } },
}

// Only Pocket's own page may connect; otherwise any site open in a browser could drive the box. A browser on this machine can be led
// to 127.0.0.1 under a made-up name, so the name must also be one we know: this machine, or one in POCKET_HOSTS. Any other is refused.
const HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', ...String(process.env.POCKET_HOSTS || '').split(/[\s,]+/).filter(Boolean).map(h => h.toLowerCase())])
const hostOf = req => String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().toLowerCase()
const toldHosts = new Set()
function knownHost(req) {
  const host = hostOf(req), name = host.replace(/:\d+$/, ''); if (HOSTS.has(host) || HOSTS.has(name)) return true
  if (toldHosts.size < 20 && !toldHosts.has(name)) { toldHosts.add(name); console.warn('refused unknown address', JSON.stringify(name.slice(0, 200)), '- if it is yours, add it to POCKET_HOSTS in the service') }
  return false
}
function sameOrigin(req) { try { return new URL(req.headers.origin).host.toLowerCase() === hostOf(req) && knownHost(req) } catch { return false } }
const starting = new Map()          // chats of other agents that are being opened: a second tap must not open them twice
const wss = new WebSocketServer({ noServer: true, maxPayload: 40 << 20, perMessageDeflate: { threshold: 2048, serverNoContextTakeover: true, clientNoContextTakeover: true, concurrencyLimit: 4, zlibDeflateOptions: { level: 4 } } })
server.on('upgrade', (req, sock, head) => {
  if (!sameOrigin(req)) { console.warn('refused websocket from origin', req.headers.origin); sock.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return }
  connected(req, sock, head)
})
// device: the paired device this connection belongs to, when it came through the gate.
function connected(req, sock, head, device) {
  const tty = req.url.match(/^\/tty\/([\w-]+)/)
  if (tty) { const t = terms.get(tty[1]); return wss.handleUpgrade(req, sock, head, ws => { gate.holds(device, ws); if (!t) { ws.send(JSON.stringify({ over: 'This terminal has ended' })); return ws.close() } ws.alive = true; ws.on('pong', () => { ws.alive = true }); t.join(ws) }) }
  wss.handleUpgrade(req, sock, head, ws => {
    gate.holds(device, ws); const c = { ws, device, watch: null, alive: true, tx: m => ws.readyState === 1 && ws.send(JSON.stringify(m)) }
    clients.add(c)
    ws.on('pong', () => { c.alive = true })
    ws.on('close', () => clients.delete(c))
    ws.on('error', () => {})
    ws.on('message', async raw => {
      c.alive = true
      let m; try { m = JSON.parse(raw) } catch { return }
      if (m.t === 'ping') return c.tx({ t: 'pong' })
      if (!Object.hasOwn(api, m.t)) return
      try { await api[m.t](c, m) } catch (e) { c.tx({ t: 'error', text: e.message, n: m.n }) }
    })
  })
}
const gate = makeGate({ STATE, HERE, serve, connected, reply, SLASH, main: PORT, port: process.env.POCKET_GATE_PORT })
// Every signal wakes the phone's radio, so one that is not looked at is asked only every ten minutes.
let beats = 0; setInterval(() => { const rare = ++beats % 20 === 0; for (const c of clients) if (c.visible !== false || rare) { if (!c.alive) c.ws.terminate(); c.alive = false; c.ws.ping?.() } for (const t of terms.values()) for (const w of t.clients) if (!w.asleep || rare) { if (!w.alive) w.terminate(); w.alive = false; w.ping?.() } }, 30e3).unref()

// Follow chats that run in VS Code: when the transcript or busy state changes, send it again.
let following = false
// One unexpected error must not end every running chat.
process.on('uncaughtException', e => console.error('unexpected error:', e))
process.on('unhandledRejection', e => console.error('unexpected error:', e))
readVscode(true)
setInterval(async () => {
  readVscode()
  if (following) return
  following = true
  try {
    const targets = [...clients].filter(c => c.watch && c.visible !== false && !lives.has(c.watch))
    if (targets.length) {
      const other = openElsewhere()
      for (const c of targets) {
        const id = c.watch; if (agents.has(id)) continue; const info = await getSessionInfo(id)
        const stamp = `${info?.lastModified}:${info?.fileSize}:${other.get(id)?.busy}:${other.get(id)?.where}`
        if (c.stamp && c.stamp !== stamp) await snapshot(c, id, c.limit)
        c.stamp = stamp
        const jobs = diskJobs(id, other.has(id)), js = JSON.stringify(jobs.map(j => [j.id, j.status]))
        if (c.jobs !== js) { c.jobs = js; c.tx({ t: 'jobs', id, jobs }) }
      }
    }
  } catch {} finally { following = false }
}, 2000).unref()

// systemctl reload: restart once no chat is working, waiting for an answer, or running something in the background.
let draining = null
process.on('SIGUSR2', () => {
  if (draining) return
  console.log('restart requested; waiting for running chats to finish')
  const look = () => { if ([...lives.values()].some(l => l.needed) || [...terms.values()].some(t => t.busy)) return; clearInterval(draining); console.log('no chat is running; restarting'); process.kill(process.pid, 'SIGTERM') }
  draining = setInterval(look, 1000); look()
})
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { for (const l of [...lives.values()]) l.close(); gate.close(); setTimeout(() => process.exit(0), 300) })
server.on('error', e => { console.error(e.message); process.exit(1) })
server.listen(PORT, '127.0.0.1', () => { console.log(`Pocket on http://127.0.0.1:${PORT}`); gate.resume() })
