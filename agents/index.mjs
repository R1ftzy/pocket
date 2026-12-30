// Agents other than Claude Code: which ones are on this machine, their chats, and the running chat itself.
// Pocket keeps its own copy of these chats, because each agent stores them in its own way.
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import * as codex from './codex.mjs'
import * as acp from './acp.mjs'
import * as llama from './llama.mjs'
import * as deepseek from './deepseek.mjs'
import * as opencode from './opencode.mjs'
import { how, machine } from './get.mjs'
import { note } from './used.mjs'
import { before } from '../handoff.mjs'

const HOME = os.homedir()
const KNOWN = [
  { id: 'codex', name: 'Codex', bins: ['codex'], args: [], drive: codex, login: 'codex login --device-auth', npm: '@openai/codex', tools: [['mcp', 'See MCP servers', 'mcp list'], ['mcpadd', 'Add an MCP server', 'mcp add '], ['plugin', 'Plugins', 'plugin list'], ['doctor', 'Find problems', 'doctor'], ['update', 'Update', 'update']] },
  // Google replaced Gemini CLI with this one, and allows other programs to use it in this way (antigravity.google/docs/faq).
  { id: 'antigravity', name: 'Antigravity CLI', bins: ['agy'], args: ['acp'], drive: acp, login: 'agy login --no-browser', script: { sh: 'https://antigravity.google/cli/install.sh', win: 'https://antigravity.google/cli/install.ps1', glibc: true }, tools: [['login', 'Sign in again', 'login --no-browser'], ['usage', 'Usage', 'usage'], ['mcp', 'See MCP servers', 'mcp list'], ['mcpadd', 'Add an MCP server', 'mcp add '], ['plugin', 'Plugins', 'plugin list'], ['update', 'Update', 'update'], ['logout', 'Sign out', 'logout']] },
  { id: 'opencode', name: 'opencode', bins: ['opencode'], args: ['acp'], drive: acp, login: 'opencode auth login', npm: 'opencode-ai', serve: true, tools: [['mcp', 'See MCP servers', 'mcp list'], ['mcpadd', 'Add an MCP server', 'mcp add'], ['agent', 'Make an agent of your own', 'agent create'], ['usage', 'Usage and cost', 'stats'], ['update', 'Update', 'upgrade']] },
  { id: 'qwen', name: 'Qwen Code', bins: ['qwen'], args: ['--acp'], drive: acp, login: 'qwen', npm: '@qwen-code/qwen-code', ask: 'default', keys: [['OPENAI_API_KEY', 'API key', 'sk-…', 1], ['OPENAI_BASE_URL', 'Address of the service', 'https://…/v1'], ['OPENAI_MODEL', 'Name of the model', '']], tools: [['login', 'Sign in again', ''], ['mcp', 'See MCP servers', 'mcp list'], ['mcpadd', 'Add an MCP server', 'mcp add '], ['plugin', 'Extensions', 'extensions list'], ['update', 'Update', 'update']] },
  { id: 'copilot', name: 'Copilot CLI', bins: ['copilot'], args: ['--acp'], drive: acp, login: 'copilot login', npm: '@github/copilot', keys: [['COPILOT_GITHUB_TOKEN', 'GitHub token', 'github_pat_…', 1]], tools: [['login', 'Sign in again', 'login'], ['mcp', 'See MCP servers', 'mcp list'], ['mcpadd', 'Add an MCP server', 'mcp add '], ['plugin', 'Plugins', 'plugin list'], ['update', 'Update', 'update']] },
  { id: 'cursor', name: 'Cursor CLI', bins: ['cursor-agent'], args: ['acp'], drive: acp, login: 'cursor-agent login', script: { sh: 'https://cursor.com/install', win: 'https://cursor.com/install?win32=true' }, keys: [['CURSOR_API_KEY', 'API key', '', 1]], tools: [['login', 'Sign in again', 'login'], ['status', 'Account', 'status'], ['mcp', 'See MCP servers', 'mcp list'], ['update', 'Update', 'update'], ['logout', 'Sign out', 'logout']] },
  { id: 'goose', name: 'Goose', bins: ['goose'], args: ['acp'], drive: acp, login: 'goose configure', script: { sh: 'https://github.com/block/goose/releases/download/stable/download_cli.sh', win: 'https://raw.githubusercontent.com/block/goose/main/download_cli.ps1', env: 'CONFIGURE=false' }, ask: 'approve', tools: [['login', 'Providers, keys and extensions', 'configure'], ['local', 'Local models', 'local-models list'], ['doctor', 'Find problems', 'doctor'], ['update', 'Update', 'update']] },
]
const ID = /^[a-z0-9][a-z0-9_-]{0,30}$/
// A service has a short PATH, so the usual places for these programs are looked at too.
const DIRS = () => [...new Set([...(process.env.PATH || '').split(':'), path.dirname(process.execPath), ...['.local/bin', '.npm-global/bin', '.opencode/bin', '.bun/bin', '.cargo/bin', 'bin', '.volta/bin'].map(d => path.join(HOME, d)), '/usr/local/bin', '/opt/homebrew/bin'])].filter(Boolean)
export function which(bin) {
  if (bin.includes('/')) { const f = bin.replace(/^~(?=\/)/, HOME); try { fs.accessSync(f, fs.constants.X_OK); return f } catch { return null } }
  for (const d of DIRS()) { const f = path.join(d, bin); try { fs.accessSync(f, fs.constants.X_OK); if (fs.statSync(f).isFile()) return f } catch {} }
  return null
}

// `ask` in KNOWN is the agent's own mode that asks before it acts, where it starts in another one. `keys` are the variables it reads a key from. `tools` are commands of its own.
// agents.json: {"env": {agent: {variable: value}}, "llama": {"url", "key"}, "deepseek": {"key"}, "agents": [{"id", "name", "command", "args", "env"}]}. The programs in it speak ACP.
export function settings(STATE) {
  try { const s = JSON.parse(fs.readFileSync(path.join(STATE, 'agents.json'), 'utf8')); return s && typeof s === 'object' ? s : {} } catch (e) { if (e.code !== 'ENOENT') console.warn('agents.json could not be read:', e.message); return {} }
}
export function known(STATE) {
  const s = settings(STATE), own = (Array.isArray(s.agents) ? s.agents : []).filter(a => ID.test(a?.id) && !['claude', 'llama', 'deepseek'].includes(a.id) && typeof a.command === 'string')
    .map(a => ({ id: a.id, name: String(a.name || a.id).slice(0, 40), bins: [a.command], args: (a.args || []).map(String), env: a.env, ask: a.ask, drive: acp }))
  return [...KNOWN.filter(k => !own.some(o => o.id === k.id)).map(k => ({ ...k, env: s.env?.[k.id] })), ...own, { id: 'llama', name: 'llama.cpp', drive: llama, url: process.env.LLAMA_URL || s.llama?.url || llama.URL0, key: process.env.LLAMA_API_KEY || s.llama?.key || '', set: !!(process.env.LLAMA_URL || s.llama?.url), needs: 'address' },
    { id: 'deepseek', name: 'DeepSeek', drive: deepseek, url: process.env.DEEPSEEK_URL || deepseek.URL0, key: process.env.DEEPSEEK_API_KEY || s.deepseek?.key || '', needs: 'key' }]
}
// Who is here. The llama.cpp server counts when it answers, or when you gave its address; DeepSeek when it has a key.
export async function found(STATE) {
  return (await Promise.all(known(STATE).map(async a => a.id === 'llama' ? { ...a, here: a.set || await llama.probe(a, 700).then(() => true, () => false) } : a.id === 'deepseek' ? { ...a, here: !!a.key } : { ...a, cmd: a.bins.map(which).find(Boolean) }))).filter(a => a.cmd || a.here)
}

// Agents list their effort steps in any order, and some put "default" among them. Here they go from least to most;
// the default is not a step: Pocket has its own way to say that you leave it to the agent.
const STEPS = ['none', 'off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']
export const steps = l => { const e = (l || []).filter(x => !/^(default|auto)$/i.test(x)), at = x => STEPS.indexOf(x.toLowerCase()); return e.every(x => at(x) >= 0) ? [...e].sort((a, b) => at(a) - at(b)) : e }

export function makeAgents({ hasClaude, STATE, Live, cleanEnv, clients, pushList, about, cut, slim, handed }) {
  const DIR = path.join(STATE, 'agents'), FILE = path.join(DIR, 'index.json')
  let db = { chats: {}, models: {}, opts: {}, set: {} }; const chats = new Set()
  try { db = { ...db, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) } } catch (e) { if (e.code !== 'ENOENT') { console.warn('agents/index.json could not be read; it was kept as index.bad.json:', e.message); try { fs.copyFileSync(FILE, path.join(DIR, 'index.bad.json')) } catch {} } }
  const save = () => { fs.mkdirSync(DIR, { recursive: true, mode: 0o700 }); fs.writeFileSync(FILE + '.tmp', JSON.stringify(db), { mode: 0o600 }); fs.renameSync(FILE + '.tmp', FILE) }
  const file = id => path.join(DIR, id + '.jsonl'), has = id => typeof id === 'string' && Object.hasOwn(db.chats, id)

  let here = [], hereAt = 0, looking = null
  // With one provider its name stands before every model and says nothing.
  const bare = l => { const p = l.map(m => /^([^/]+)\/./.exec(m.name)?.[1]); return l.length > 1 && p[0] && p.every(x => x === p[0]) ? l.map(m => ({ ...m, name: m.name.slice(p[0].length + 1) })) : l }
  const view = () => here.map(a => ({ id: a.id, name: a.name, modes: a.drive.modes, models: bare(db.models[a.id] || []).map(m => ({ ...m, efforts: steps(m.efforts) })), signedOut: !!a.signedOut, login: a.login || '' }))
  // The ones that are not here, and how to get them on this machine.
  const mine = machine(which)
  const missing = () => known(STATE).filter(k => !here.some(a => a.id === k.id)).map(a => ({ id: a.id, name: a.name, needs: a.needs || '', ...(a.needs ? {} : how(a, mine)) }))
  const tell = () => { for (const c of clients) c.tx({ t: 'agents', agents: view(), missing: missing(), claude: hasClaude() }) }
  function look(force) {
    if (!force && Date.now() - hereAt < 30e3) return Promise.resolve(view())
    return looking ??= found(STATE).then(l => { const old = JSON.stringify(view()); here = l.map(a => ({ ...a, ...(a.drive === acp ? { opts: db.set[a.id] ||= {} } : {}), signedOut: here.find(x => x.id === a.id)?.signedOut })); hereAt = Date.now(); if (JSON.stringify(view()) !== old) tell(); return view() }).finally(() => { looking = null })
  }
  // opencode tells the steps of each model through its server; a chat only knows those of the model it uses.
  const learn = (id, l, exact) => { if (id === 'opencode' && !exact) { const old = new Map((db.models[id] || []).map(m => [m.value, m])); l = l.map(m => ({ ...m, efforts: old.get(m.value)?.efforts || m.efforts })) } const s = JSON.stringify(l); if (!l.length || s === JSON.stringify(db.models[id])) return; db.models[id] = JSON.parse(s); save(); tell() }
  const teach = (id, l) => { if (JSON.stringify(l) !== JSON.stringify(db.opts[id])) { db.opts[id] = JSON.parse(JSON.stringify(l)); save() } }
  const pick = async id => { await look(); let a = here.find(x => x.id === id); if (!a) { await look(true); a = here.find(x => x.id === id) } if (!a) throw new Error(id === 'deepseek' ? 'DeepSeek needs a key. Add it in Settings, Agents.' : `${known(STATE).find(x => x.id === id)?.name || 'This agent'} was not found on this machine`); return a }
  // The models of an agent, where it can tell them without starting a chat.
  async function probe(id, cwd) {
    const a = await pick(id); if (a.serve) { learn(id, await oc(a).models(), true); return [] } if (!a.drive.probe || a.drive === acp && db.models[id] && db.opts[id] && !a.signedOut) return []
    const r = await a.drive.probe({ ...a, cwd, env: { ...cleanEnv(), ...a.env } }); if (a.signedOut !== !!r.signedOut) { a.signedOut = !!r.signedOut; tell() } learn(id, r.models); if (r.options) teach(id, r.options); return []
  }

  // ---------- the page of an agent: its account, its providers, its options ----------
  const envOf = a => ({ ...cleanEnv(), ...a.env }), full = a => { fs.mkdirSync(DIR, { recursive: true, mode: 0o700 }); return { ...a, cwd: DIR, env: envOf(a) } }; let ocNow = null, ocFor = '', signing = null
  const oc = a => { const k = JSON.stringify([a.cmd, a.env]); if (ocFor !== k) { ocNow?.stop(); ocNow = opencode.make(full(a)); ocFor = k } return ocNow }
  // How full the plans are, for the agents that tell it. It is asked at most every 5 minutes.
  const plans = new Map()
  async function limits() {
    await look(); const l = await Promise.all(here.filter(a => a.drive.limits && !a.signedOut).map(async a => {
      let p = plans.get(a.id); if (!p || Date.now() - p.at > 5 * 60e3) plans.set(a.id, p = { at: Date.now(), l: await a.drive.limits(full(a)).catch(() => p?.l || []) }); return p.l.map(x => ({ agent: a.id, ...x }))
    })); return l.flat()
  }
  // A running agent has read its settings already, so it is started again for the next message. The chat goes on.
  const anew = id => { for (const c of chats) if (c.agent === id) c.anew() }
  const mark = (id, out) => { const a = here.find(x => x.id === id); if (a && !!a.signedOut !== out) { a.signedOut = out; plans.delete(id); tell() } }
  const page = {
    async read(id) {
      const a = await pick(id), k = known(STATE).find(x => x.id === id), out = { id, name: a.name, signedOut: !!a.signedOut, tools: (k.tools || []).map(([x, n]) => [x, n]), keys: (k.keys || []).map(([v, n, eg, secret]) => ({ v, n, eg, secret: !!secret, has: !!k.env?.[v], value: secret ? '' : k.env?.[v] || '' })), settings: [], options: [] }
      if (a.drive === acp) { if (!db.opts[id]) { const x = await acp.probe(full(a)).catch(e => ({ why: e.message })); if (x.options) teach(id, x.options); if (x.models && !a.serve) learn(id, x.models); if (!x.why) { mark(id, !!x.signedOut); out.signedOut = !!x.signedOut } } const set = db.set[id] || {}; out.options = (db.opts[id] || []).map(o => ({ ...o, value: set[o.key] ?? o.value })) }
      if (id === 'codex') { Object.assign(out, await codex.info(full(a))); mark(id, out.signedOut) }
      if (a.serve) { const { models, ...r } = await oc(a).info(); learn(id, models, true); Object.assign(out, r) }
      return out
    },
    async set(id, key, value) {
      const a = await pick(id), o = a.drive === acp && (db.opts[id] || []).find(x => x.key === key)
      if (o) { if (o.choices ? !o.choices.some(c => c[0] === value) : typeof value !== 'boolean') throw new Error('Unknown choice'); (db.set[id] ||= {})[key] = value; a.opts = db.set[id]; return save() }
      if (id === 'codex') await codex.setting(full(a), key, value); else if (a.serve) await oc(a).set(key, value); else throw new Error('Unknown setting'); anew(id)
    },
    // Keys go into agents.json, which only you may read, and from there into the agent's environment. A field that is left empty stays as it was; `null` forgets it.
    async keys(id, values) {
      const k = known(STATE).find(x => x.id === id), s = settings(STATE), e = { ...s.env?.[id] }; if (!k?.keys) throw new Error('This agent takes no key here')
      for (const [v] of k.keys) if (v in values) { const x = values[v]; if (x === null) delete e[v]; else if (String(x).trim()) { if (!/^[\x21-\x7e]{1,4000}$/.test(String(x).trim())) throw new Error('That does not look right'); e[v] = String(x).trim() } }
      s.env = { ...s.env, [id]: e }; if (!Object.keys(e).length) delete s.env[id]; await keep(s); mark(id, false); anew(id)
    },
    async login(id, key) {
      if (id !== 'codex') throw new Error('Sign in to this agent in the terminal'); const a = await pick(id); key = String(key || '').trim(); if (key && !/^[\x21-\x7e]{1,400}$/.test(key)) throw new Error('That does not look like a key')
      signing?.stop?.(); signing = null; const r = await codex.login(full(a), key), over = () => { mark(id, false); anew(id); return probe(id, DIR).catch(() => {}) }
      if (!r.done) return over().then(() => ({})); r.done = r.done.then(over); r.done.catch(() => {}); signing = r; return { url: r.url, code: r.code }
    },
    async wait() { if (!signing) throw new Error('No sign-in is running'); await signing.done },
    async logout(id) { if (id !== 'codex') throw new Error('Sign out of this agent in the terminal'); await codex.logout(full(await pick(id))); mark(id, true); anew(id) },
    async provider({ op, id, key, extra, method, code, name, url, models }) {
      const a = await pick('opencode'), o = oc(a); if (!a.serve) throw new Error('This is another opencode, from agents.json'); id = String(id || '')
      if (op === 'start') return o.start(id, method, extra)
      if (op === 'key') await o.key(id, key, extra); else if (op === 'finish') await o.finish(id, method, code); else if (op === 'off') await o.off(id); else if (op === 'own') await o.own({ name, url, key, models }); else throw new Error('Unknown action')
      anew('opencode')
    },
  }

  class Other extends Live {
    start({ agent, saved }) {
      this.agent = agent.id; this.kind = agent; this.session = null; this.turn = null; chats.add(this)
      if (!saved) { db.chats[this.id] = { agent: agent.id, cwd: this.cwd, title: '', at: Date.now(), made: Date.now() }; save() }
      // The parts of the Claude SDK that the rest of Pocket uses on a running chat.
      this.q = {
        interrupt: async () => {
          const t = this.turn; t?.abort()
          setTimeout(() => { if (t && this.turn === t) this.session?.close() }, 10e3).unref()          // an agent that does not listen is ended
          await this.session?.stop()
        },
        setPermissionMode: async m => { if (this.session) await this.session.mode(m); return { mode: m } },
        close: () => { chats.delete(this); this.turn?.abort(); this.session?.close() },
      }
      this.run()
    }
    // Ends the agent, now or after its reply; the next message starts it again in the same chat.
    anew() { if (this.turn) this.stale = true; else { const s = this.session; this.session = null; this.stale = false; s?.close() } }
    add(items) {
      if (!items.length) return
      items = items.map(i => ({ at: Date.now(), ...i, ...(i.input ? { input: slim(i.input) } : {}), ...(i.k === 'result' ? { text: cut(String(i.text ?? ''), 6000) } : i.k === 'think' ? { text: cut(i.text, 12000) } : {}) }))
      super.add(items); if (!has(this.id)) return
      try { fs.appendFileSync(file(this.id), items.map(i => JSON.stringify(i) + '\n').join(''), { mode: 0o600 }) } catch (e) { console.warn('chat could not be saved:', e.message) }
    }
    send(text, images, hand) {
      const c = db.chats[this.id]; if (!c.title) c.title = (text || 'Photo').replace(/\s+/g, ' ').slice(0, 80)
      c.at = Date.now(); Object.assign(c, { model: this.model, effort: this.effort }); if (hand) c.owes = true; save(); super.send(text, images, hand); this.inbox.at(-1).pics = images; this.inbox.at(-1).text = text
    }
    async tune({ model = '', effort = '' }) {
      if (this.session && (model !== this.model || effort !== this.effort)) await this.session.tune({ model: model === this.model ? '' : model, effort: effort === this.effort ? undefined : effort })
      this.model = model; this.effort = effort; Object.assign(db.chats[this.id], { model, effort }); save()
    }
    state() { return { ...super.state(), agent: this.agent } }
    jobList() { return [] }
    delta(k, d) { if (!d) return; if (this.partial?.k !== k) { this.settle(); this.partial = { k, text: '' }; this.emit({ t: 'partial', partial: { ...this.partial } }) } this.partial.text += d; this.say(d) }
    // The live text becomes a message. Some agents send the whole text once more at the end; that one counts.
    settle(k, text) {
      const p = this.partial, t = text ?? p?.text; if (k && p && p.k !== k) { this.settle(); return this.settle(k, text) }
      if (p) { this.flush(); this.partial = null; if (!t?.trim()) this.emit({ t: 'partial', partial: null }) } if (t?.trim()) this.add([{ k: k || p.k, text: t }])
    }
    async allow(name, input, { always, reason, title }) {
      const signal = this.turn?.signal; if (!signal || signal.aborted) return { allow: false, stopped: true }
      this.settle(); const r = await this.ask(name, input, { signal, title: title || undefined, decisionReason: reason || undefined, suggestions: always ? [1] : [] })
      return { allow: r.behavior === 'allow', always: !!r.updatedPermissions, answers: r.updatedInput?.answers, message: r.message, stopped: signal.aborted || this.closed }
    }
    async begin() {
      const c = db.chats[this.id], on = {
        delta: (k, d) => this.delta(k, d), settle: (k, t) => this.settle(k, t), items: l => { this.settle(); this.add(l) }, ask: (...a) => this.allow(...a), models: l => learn(this.agent, l), options: l => teach(this.agent, l),
        percent: p => { p = Math.min(100, p); if (Math.abs(p - (this.percent || 0)) >= 1) { this.percent = p; this.emit({ t: 'state', ...this.state() }) } },
        // `total`: what the agent counts for the whole chat. It is kept, to see what the next message adds.
        used: (u, total) => { if (total && has(this.id)) { db.chats[this.id].spent = total; save() } note(STATE, { t: Date.now(), agent: this.agent, chat: this.id, model: this.model, cost: null, in: 0, out: 0, read: 0, ...u }) },
        commands: l => { this.commands = l.map(x => ({ name: String(x.name), hint: cut(String(x.hint), 300), description: cut(String(x.description), 160) })); this.emit({ t: 'commands', commands: this.commands }) },
        ended: () => { if (s && this.session === s) this.session = null },
      }; let s = null
      this.kind = here.find(a => a.id === this.agent) || this.kind
      s = await this.kind.drive.open({ ...this.kind, cwd: this.cwd, env: { ...cleanEnv(), ...this.kind.env }, mode: this.mode, model: this.model, effort: this.effort, remote: c.remote, spent: c.spent, about, items: this.items.slice(0, this.items.findLastIndex(i => i.k === 'user')).map(i => i.k === 'hand' && !c.owes ? { k: 'user', text: handed(this.id) } : i) }, on)
      if (this.closed) { s.close(); throw new Error('Closed') }
      this.session = s; if (has(this.id)) { db.chats[this.id].remote = s.remote; save() }
    }
    async run() {
      while (!this.closed) {
        const m = this.inbox.shift(); if (!m) { await new Promise(r => { this.wake = r }); continue }
        this.turn = new AbortController(); let r
        try { if (!this.session) await this.begin(); const c = db.chats[this.id], owes = c?.owes; r = this.turn.signal.aborted ? { stopped: true } : (r = await this.session.prompt(owes ? before(handed(this.id), m.text) : m.text, m.pics, { mode: this.mode, model: this.model, effort: this.effort, opts: db.set[this.agent] }), owes && !r.error && delete c.owes, r); if (!r.error && !r.stopped) mark(this.agent, false) } catch (e) { r = { error: e.message }; if (e.signedOut) mark(this.agent, true) }
        if (this.closed) return
        this.settle(); const stopped = this.stopping || r.stopped; this.turn.abort(); this.turn = null; this.stopping = false; if (this.stale) this.anew()
        if (stopped) this.add([{ k: 'note', text: 'Stopped' }]); else if (r.error) this.add([{ k: 'note', err: true, text: cut(r.error, 1500) }])
        if (has(this.id)) { db.chats[this.id].at = Date.now(); save() }
        this.finished(stopped, r.error)
      }
    }
  }

  // The file holds keys, so only you may read it, also when it was there before.
  const keep = s => { const f = path.join(STATE, 'agents.json'); fs.mkdirSync(STATE, { recursive: true, mode: 0o700 }); fs.writeFileSync(f + '.tmp', JSON.stringify(s, null, 2) + '\n', { mode: 0o600 }); fs.renameSync(f + '.tmp', f); return Promise.resolve(looking).catch(() => {}).then(() => look(true)) }
  const read = async id => { const l = []; for (const x of (await fsp.readFile(file(id), 'utf8').catch(() => '')).split('\n')) if (x) try { l.push(JSON.parse(x)) } catch {} return l }
  return {
    has, look, probe, tell, view, missing, page, limits,
    // What to type into a terminal to sign in to an agent or to install it. You press Enter yourself.
    async command(id, what) {
      const k = known(STATE).find(a => a.id === id), q = s => /^[\w/.@:+-]+$/.test(s) ? s : `'${s.replaceAll("'", "'\\''")}'`
      if (what === 'install' && k && !k.needs) { const h = how(k, mine); if (h.cmd) return h.cmd; if (h.no) throw new Error(h.no) }
      if (what === 'login' && k?.login) { const a = await pick(id), [, ...rest] = k.login.split(' '); return [q(a.cmd), ...rest].join(' ') }
      const t = k?.tools?.find(x => x[0] === what); if (t) { const a = await pick(id); return `${q(a.cmd)} ${t[2]}`.replace(/ $/, t[2] ? ' ' : '') }
      throw new Error('Pocket does not know how to do this')
    }, history: read,
    label: (id, what) => what === 'install' ? 'Install' : known(STATE).find(a => a.id === id)?.tools?.find(t => t[0] === what)?.[1] || 'Sign in',
    info(id) { const c = db.chats[id]; return { sessionId: id, cwd: c.cwd, customTitle: c.title || 'New chat', lastModified: c.at, agent: c.agent } },
    rows: () => Object.entries(db.chats).map(([id, c]) => ({ id, title: c.title || 'New chat', cwd: c.cwd, at: c.at, archived: !!c.archived, agent: c.agent })),
    last: id => ({ model: db.chats[id].model || '', effort: db.chats[id].effort || '', at: db.chats[id].at }),
    names: () => Object.fromEntries(known(STATE).map(a => [a.id, a.name])), agentOf: id => db.chats[id]?.agent, name: id => known(STATE).find(a => a.id === db.chats[id]?.agent)?.name || db.chats[id]?.agent || 'The agent',
    // A new chat, or one that is opened again.
    async start({ id, agent, cwd, mode, model, effort, saved }) {
      const a = await pick(agent); if (!a.drive.modes.some(m => m.id === mode)) mode = 'default'
      return new Other({ id, cwd, mode, model, effort, agent: a, saved, items: saved ? await read(id) : [] })
    },
    rename(id, t) { db.chats[id].title = t; save(); pushList() },
    archive(id, on) { if (on) db.chats[id].archived = true; else delete db.chats[id].archived; save(); pushList() },
    async remove(id) { delete db.chats[id]; save(); await fsp.rm(file(id), { force: true }) },
    async search(q) { q = q.toLowerCase(); const out = []; for (const id of Object.keys(db.chats)) if ((await read(id)).some(i => (i.k === 'user' || i.k === 'text') && i.text?.toLowerCase().includes(q))) out.push(id); return out },
    setLlama(url, key) {
      const s = settings(STATE); if (!url) delete s.llama
      else { const u = new URL(/^https?:/.test(url) ? url : 'http://' + url); if (!/^https?:$/.test(u.protocol)) throw new Error('The address must start with http'); s.llama = { url: u.href.replace(/\/+$/, ''), ...(key ? { key: String(key) } : {}) } }
      return keep(s)
    },
    // A key is tried before it is kept. No key: forget it.
    async setDeepseek(key) {
      key = String(key || '').trim(); const s = settings(STATE); if (!key) { delete s.deepseek; return keep(s) }
      if (!/^[\x21-\x7e]{1,300}$/.test(key)) throw new Error('That does not look like a key')
      const a = known(STATE).find(x => x.id === 'deepseek'), r = await deepseek.probe({ ...a, key }).catch(e => { throw new Error(e.cause ? `DeepSeek could not be reached: ${e.cause.code || e.message}` : /accept/.test(e.message) ? 'DeepSeek did not accept this key' : e.message) })
      s.deepseek = { key }; await keep(s); learn('deepseek', r.models)
    },
    deepseek: () => ({ key: !!known(STATE).find(x => x.id === 'deepseek').key, env: !!process.env.DEEPSEEK_API_KEY }),
    llama: () => { const a = known(STATE).find(x => x.id === 'llama'); return { url: a.url, key: !!a.key } },
  }
}
