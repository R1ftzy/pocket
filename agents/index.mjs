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

const HOME = os.homedir()
const KNOWN = [
  { id: 'codex', name: 'Codex', bins: ['codex'], args: [], drive: codex, login: 'codex login --device-auth', npm: '@openai/codex' },
  { id: 'gemini', name: 'Gemini CLI', bins: ['gemini'], args: ['--acp'], drive: acp, login: 'gemini', npm: '@google/gemini-cli' },
  { id: 'opencode', name: 'opencode', bins: ['opencode'], args: ['acp'], drive: acp, login: 'opencode auth login', npm: 'opencode-ai' },
  { id: 'qwen', name: 'Qwen Code', bins: ['qwen'], args: ['--acp'], drive: acp, login: 'qwen', npm: '@qwen-code/qwen-code' },
  { id: 'copilot', name: 'Copilot CLI', bins: ['copilot'], args: ['--acp'], drive: acp, login: 'copilot login', npm: '@github/copilot' },
  { id: 'cursor', name: 'Cursor CLI', bins: ['cursor-agent'], args: ['acp'], drive: acp, login: 'cursor-agent login', site: 'cursor.com/cli' },
  { id: 'goose', name: 'Goose', bins: ['goose'], args: ['acp'], drive: acp, login: 'goose configure', site: 'the Goose website' },
]
const ID = /^[a-z0-9][a-z0-9_-]{0,30}$/
// A service has a short PATH, so the usual places for these programs are looked at too.
const DIRS = () => [...new Set([...(process.env.PATH || '').split(':'), path.dirname(process.execPath), ...['.local/bin', '.npm-global/bin', '.opencode/bin', '.bun/bin', '.cargo/bin', 'bin', '.volta/bin'].map(d => path.join(HOME, d)), '/usr/local/bin', '/opt/homebrew/bin'])].filter(Boolean)
export function which(bin) {
  if (bin.includes('/')) { const f = bin.replace(/^~(?=\/)/, HOME); try { fs.accessSync(f, fs.constants.X_OK); return f } catch { return null } }
  for (const d of DIRS()) { const f = path.join(d, bin); try { fs.accessSync(f, fs.constants.X_OK); if (fs.statSync(f).isFile()) return f } catch {} }
  return null
}

// agents.json: {"llama": {"url", "key"}, "deepseek": {"key"}, "agents": [{"id", "name", "command", "args", "env"}]}. The programs in it speak ACP.
export function settings(STATE) {
  try { const s = JSON.parse(fs.readFileSync(path.join(STATE, 'agents.json'), 'utf8')); return s && typeof s === 'object' ? s : {} } catch (e) { if (e.code !== 'ENOENT') console.warn('agents.json could not be read:', e.message); return {} }
}
export function known(STATE) {
  const s = settings(STATE), own = (Array.isArray(s.agents) ? s.agents : []).filter(a => ID.test(a?.id) && !['claude', 'llama', 'deepseek'].includes(a.id) && typeof a.command === 'string')
    .map(a => ({ id: a.id, name: String(a.name || a.id).slice(0, 40), bins: [a.command], args: (a.args || []).map(String), env: a.env, drive: acp }))
  return [...KNOWN.filter(k => !own.some(o => o.id === k.id)), ...own, { id: 'llama', name: 'llama.cpp', drive: llama, url: process.env.LLAMA_URL || s.llama?.url || llama.URL0, key: process.env.LLAMA_API_KEY || s.llama?.key || '', set: !!(process.env.LLAMA_URL || s.llama?.url), needs: 'address' },
    { id: 'deepseek', name: 'DeepSeek', drive: deepseek, url: process.env.DEEPSEEK_URL || deepseek.URL0, key: process.env.DEEPSEEK_API_KEY || s.deepseek?.key || '', needs: 'key' }]
}
// Who is here. The llama.cpp server counts when it answers, or when you gave its address; DeepSeek when it has a key.
export async function found(STATE) {
  return (await Promise.all(known(STATE).map(async a => a.id === 'llama' ? { ...a, here: a.set || await llama.probe(a, 700).then(() => true, () => false) } : a.id === 'deepseek' ? { ...a, here: !!a.key } : { ...a, cmd: a.bins.map(which).find(Boolean) }))).filter(a => a.cmd || a.here)
}

export function makeAgents({ hasClaude, STATE, Live, cleanEnv, clients, pushList, about, cut, slim }) {
  const DIR = path.join(STATE, 'agents'), FILE = path.join(DIR, 'index.json')
  let db = { chats: {}, models: {} }
  try { db = { ...db, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) } } catch (e) { if (e.code !== 'ENOENT') { console.warn('agents/index.json could not be read; it was kept as index.bad.json:', e.message); try { fs.copyFileSync(FILE, path.join(DIR, 'index.bad.json')) } catch {} } }
  const save = () => { fs.mkdirSync(DIR, { recursive: true, mode: 0o700 }); fs.writeFileSync(FILE + '.tmp', JSON.stringify(db), { mode: 0o600 }); fs.renameSync(FILE + '.tmp', FILE) }
  const file = id => path.join(DIR, id + '.jsonl'), has = id => typeof id === 'string' && Object.hasOwn(db.chats, id)

  let here = [], hereAt = 0, looking = null
  const view = () => here.map(a => ({ id: a.id, name: a.name, modes: a.drive.modes, models: db.models[a.id] || [], signedOut: !!a.signedOut, login: a.login || '' }))
  // The ones that are not here, and how to get them.
  const missing = () => known(STATE).filter(k => !here.some(a => a.id === k.id)).map(a => ({ id: a.id, name: a.name, npm: a.npm || '', site: a.site || '', needs: a.needs || '' }))
  const tell = () => { for (const c of clients) c.tx({ t: 'agents', agents: view(), missing: missing(), claude: hasClaude() }) }
  function look(force) {
    if (!force && Date.now() - hereAt < 30e3) return Promise.resolve(view())
    return looking ??= found(STATE).then(l => { const old = JSON.stringify(view()); here = l.map(a => ({ ...a, signedOut: here.find(x => x.id === a.id)?.signedOut })); hereAt = Date.now(); if (JSON.stringify(view()) !== old) tell(); return view() }).finally(() => { looking = null })
  }
  const learn = (id, l) => { const s = JSON.stringify(l); if (!l.length || s === JSON.stringify(db.models[id])) return; db.models[id] = JSON.parse(s); save(); tell() }
  const pick = async id => { await look(); let a = here.find(x => x.id === id); if (!a) { await look(true); a = here.find(x => x.id === id) } if (!a) throw new Error(id === 'deepseek' ? 'DeepSeek needs a key. Add it in Settings, Agents.' : `${known(STATE).find(x => x.id === id)?.name || 'This agent'} was not found on this machine`); return a }
  // The models of an agent, where it can tell them without starting a chat.
  async function probe(id, cwd) {
    const a = await pick(id); if (!a.drive.probe) return []
    const r = await a.drive.probe({ ...a, cwd, env: { ...cleanEnv(), ...a.env } }); if (a.signedOut !== !!r.signedOut) { a.signedOut = !!r.signedOut; tell() } learn(id, r.models); return []
  }

  class Other extends Live {
    start({ agent, saved }) {
      this.agent = agent.id; this.kind = agent; this.session = null; this.turn = null
      if (!saved) { db.chats[this.id] = { agent: agent.id, cwd: this.cwd, title: '', at: Date.now(), made: Date.now() }; save() }
      // The parts of the Claude SDK that the rest of Pocket uses on a running chat.
      this.q = {
        interrupt: async () => {
          const t = this.turn; t?.abort()
          setTimeout(() => { if (t && this.turn === t) this.session?.close() }, 10e3).unref()          // an agent that does not listen is ended
          await this.session?.stop()
        },
        setPermissionMode: async m => { if (this.session) await this.session.mode(m); return { mode: m } },
        close: () => { this.turn?.abort(); this.session?.close() },
      }
      this.run()
    }
    add(items) {
      if (!items.length) return
      items = items.map(i => ({ at: Date.now(), ...i, ...(i.input ? { input: slim(i.input) } : {}), ...(i.k === 'result' ? { text: cut(String(i.text ?? ''), 6000) } : i.k === 'think' ? { text: cut(i.text, 12000) } : {}) }))
      super.add(items); if (!has(this.id)) return
      try { fs.appendFileSync(file(this.id), items.map(i => JSON.stringify(i) + '\n').join(''), { mode: 0o600 }) } catch (e) { console.warn('chat could not be saved:', e.message) }
    }
    send(text, images) {
      const c = db.chats[this.id]; if (!c.title) c.title = (text || 'Photo').replace(/\s+/g, ' ').slice(0, 80)
      c.at = Date.now(); Object.assign(c, { model: this.model, effort: this.effort }); save(); super.send(text, images); this.inbox.at(-1).pics = images; this.inbox.at(-1).text = text
    }
    async tune({ model = '', effort = '' }) {
      if (this.session && (model !== this.model || effort !== this.effort)) await this.session.tune({ model: model === this.model ? '' : model, effort: effort === this.effort ? '' : effort })
      this.model = model; this.effort = effort; Object.assign(db.chats[this.id], { model, effort }); this.emit({ t: 'state', ...this.state() })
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
        delta: (k, d) => this.delta(k, d), settle: (k, t) => this.settle(k, t), items: l => { this.settle(); this.add(l) }, ask: (...a) => this.allow(...a), models: l => learn(this.agent, l),
        percent: p => { p = Math.min(100, p); if (Math.abs(p - (this.percent || 0)) >= 1) { this.percent = p; this.emit({ t: 'state', ...this.state() }) } },
        commands: l => { this.commands = l.map(x => ({ name: String(x.name), hint: cut(String(x.hint), 300), description: cut(String(x.description), 160) })); this.emit({ t: 'commands', commands: this.commands }) },
        ended: () => { this.session = null },
      }
      const s = await this.kind.drive.open({ ...this.kind, cwd: this.cwd, env: { ...cleanEnv(), ...this.kind.env }, mode: this.mode, model: this.model, effort: this.effort, remote: c.remote, about, items: this.items.slice(0, this.items.findLastIndex(i => i.k === 'user')) }, on)
      if (this.closed) { s.close(); throw new Error('Closed') }
      this.session = s; if (has(this.id)) { db.chats[this.id].remote = s.remote; save() }
    }
    async run() {
      while (!this.closed) {
        const m = this.inbox.shift(); if (!m) { await new Promise(r => { this.wake = r }); continue }
        this.turn = new AbortController(); let r
        try { if (!this.session) await this.begin(); r = this.turn.signal.aborted ? { stopped: true } : await this.session.prompt(m.text, m.pics, { mode: this.mode, model: this.model, effort: this.effort }) } catch (e) { r = { error: e.message } }
        if (this.closed) return
        this.settle(); const stopped = this.stopping || r.stopped; this.turn.abort(); this.turn = null; this.stopping = false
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
    has, look, probe, tell, view, missing,
    // What to run in a terminal to sign in to an agent or to install it. Installed for this user, so it needs no sudo.
    async command(id, what) {
      const k = known(STATE).find(a => a.id === id), q = s => `'${s.replaceAll("'", "'\\''")}'`
      if (what === 'install' && k?.npm) return `mkdir -p ~/.local && npm install -g --prefix ~/.local ${k.npm}`
      if (what === 'login' && k?.login) { const a = await pick(id), [, ...rest] = k.login.split(' '); return [q(a.cmd), ...rest].join(' ') }
      throw new Error('Pocket does not know how to do this')
    }, history: read,
    info(id) { const c = db.chats[id]; return { sessionId: id, cwd: c.cwd, customTitle: c.title || 'New chat', lastModified: c.at, agent: c.agent } },
    rows: () => Object.entries(db.chats).map(([id, c]) => ({ id, title: c.title || 'New chat', cwd: c.cwd, at: c.at, archived: !!c.archived, agent: c.agent })),
    last: id => ({ model: db.chats[id].model || '', effort: db.chats[id].effort || '', at: db.chats[id].at }),
    agentOf: id => db.chats[id]?.agent, name: id => known(STATE).find(a => a.id === db.chats[id]?.agent)?.name || db.chats[id]?.agent || 'The agent',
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
