// opencode's own settings: the providers it knows, their keys and sign-ins, its models and its permissions.
// `opencode serve` answers all of this on this machine only, behind a password made for each start. It runs while the page is used and stops by itself.
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const REST = 2 * 60e3, ID = /^[\w.@-]{1,80}$/
const all = new Set(); process.on('exit', () => { for (const s of all) s.stop() })
class Serve {
  constructor(o) { this.o = o; all.add(this) }
  up() {
    return this.ready ??= new Promise((ok, no) => {
      const pw = randomBytes(24).toString('hex'), p = this.p = spawn(this.o.cmd, ['serve', '--hostname', '127.0.0.1', '--port', '0'], { cwd: this.o.cwd, env: { ...this.o.env, OPENCODE_SERVER_USERNAME: 'opencode', OPENCODE_SERVER_PASSWORD: pw }, stdio: ['ignore', 'pipe', 'pipe'], detached: true })
      let out = ''; const t = setTimeout(() => end('it did not start in time'), 30e3), end = why => { clearTimeout(t); no(new Error(`opencode could not start: ${why}`)); if (this.p === p) this.stop() }
      const see = d => { if (out.length > 20000) return; out += d; const m = out.match(/listening on (http:\/\/127\.0\.0\.1:\d+)/); if (m) { clearTimeout(t); ok({ url: m[1], auth: 'Basic ' + Buffer.from('opencode:' + pw).toString('base64') }) } }
      p.stdout.setEncoding('utf8').on('data', see); p.stderr.setEncoding('utf8').on('data', see); p.on('error', e => end(e.message)); p.on('close', () => end(out.trim().slice(-300) || 'it stopped'))
    })
  }
  async ask(method, at, body, ms = 30e3) {
    this.busy = (this.busy || 0) + 1; clearTimeout(this.t)
    try {
      const s = await this.up(), r = await fetch(s.url + at, { method, headers: { authorization: s.auth, 'content-type': 'application/json' }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(ms) }), t = await r.text()
      let v; try { v = JSON.parse(t) } catch { v = t } if (r.ok) return v
      throw new Error(String(v?.data?.message || v?.message || v?.error?.message || v?.errors?.[0]?.message || `opencode answered ${r.status}`).slice(0, 300))
    } finally { if (!--this.busy) { clearTimeout(this.t); this.t = setTimeout(() => this.stop(), REST); this.t.unref() } }
  }
  stop() { clearTimeout(this.t); const p = this.p; this.p = this.ready = null; if (p?.pid && p.exitCode === null) try { process.kill(-p.pid, 'SIGTERM') } catch {} }
}

// The settings of opencode that make sense from a phone. A rule list that you wrote yourself is shown, but never replaced.
// `ramp`: the choices go from least to most.
const RULE = { choices: [['deny', 'Never'], ['ask', 'Ask'], ['allow', 'Allow']], ramp: true }
const SETS = [
  { key: 'permission.edit', name: 'Change files', ...RULE, value: 'allow' }, { key: 'permission.bash', name: 'Run commands', ...RULE, value: 'allow' }, { key: 'permission.webfetch', name: 'Open web pages', ...RULE, value: 'allow' },
  { key: 'permission.external_directory', name: 'Leave the folder', ...RULE, value: 'ask' },
  { key: 'share', name: 'Share chats', say: 'As a public link on opencode.ai', choices: [['disabled', 'Never'], ['manual', 'By hand'], ['auto', 'Always']], ramp: true, value: 'manual' },
  { key: 'compaction.auto', name: 'Shorten long chats', value: true }, { key: 'snapshot', name: 'Snapshots for undo', value: true }, { key: 'autoupdate', name: 'Updates by itself', value: true },
]
const dig = (o, k) => k.split('.').reduce((x, p) => x && typeof x === 'object' ? x[p] : undefined, o)
const bury = (k, v) => k.split('.').reduceRight((x, p) => ({ [p]: x }), v)

export function make(o) {
  const S = new Serve(o), again = () => S.stop()          // it reads keys only when it starts
  const authFile = () => path.join(o.env.XDG_DATA_HOME || path.join(o.env.HOME || os.homedir(), '.local/share'), 'opencode/auth.json')
  const kept = () => { try { return Object.keys(JSON.parse(fs.readFileSync(authFile(), 'utf8'))) } catch { return [] } }
  const good = id => { if (!ID.test(id)) throw new Error('Bad provider'); return encodeURIComponent(id) }
  const models = c => c.providers.flatMap(p => Object.values(p.models).filter(m => m.status !== 'deprecated').map(m => ({ value: `${p.id}/${m.id}`, name: `${p.name}/${m.name}`, description: '', efforts: Object.keys(m.variants || {}) })))
  return {
    stop: () => S.stop(),
    models: async () => models(await S.ask('GET', '/config/providers')),
    async info() {
      const [p, how, conf, mine] = await Promise.all([S.ask('GET', '/provider'), S.ask('GET', '/provider/auth'), S.ask('GET', '/global/config'), S.ask('GET', '/config/providers')]), own = kept(), from = new Map(mine.providers.map(x => [x.id, x]))
      const row = x => ({ id: x.id, name: x.name, n: Object.values((from.get(x.id) || x).models).filter(m => m.status !== 'deprecated').length })
      // Without ways of its own, a provider takes a plain key.
      const ways = x => { const l = how[x.id] || []; return [...l.map((w, i) => ({ type: w.type, label: w.label, i, prompts: w.prompts || [] })), ...(l.some(w => w.type === 'api') ? [] : [{ type: 'api', label: 'API key', prompts: [] }])] }
      const on = p.connected.map(id => p.all.find(x => x.id === id)).filter(Boolean)
      return {
        on: on.map(x => ({ ...row(x), off: own.includes(x.id) ? 'key' : conf.provider?.[x.id] ? 'config' : '', env: from.get(x.id)?.source === 'env' ? x.env : [] })),
        all: p.all.filter(x => !p.connected.includes(x.id)).map(x => ({ ...row(x), ways: ways(x) })), models: models(mine),
        settings: SETS.map(s => { let v = dig(conf, s.key); if (v === undefined && s.key.startsWith('permission.')) v = typeof conf.permission === 'string' ? conf.permission : typeof conf.permission?.['*'] === 'string' ? conf.permission['*'] : undefined; const odd = v !== undefined && (s.choices ? !s.choices.some(c => c[0] === v) : typeof v !== 'boolean'); return { ...s, value: v === undefined || odd ? s.value : v, odd } }),
      }
    },
    async set(key, value) {
      const s = SETS.find(x => x.key === key); if (!s || (s.choices ? !s.choices.some(c => c[0] === value) : typeof value !== 'boolean')) throw new Error('Unknown setting')
      const conf = await S.ask('GET', '/global/config'); let v = bury(key, value)
      if (typeof dig(conf, key) === 'object') throw new Error('You have rules of your own for this in opencode.json')
      if (key.startsWith('permission.') && typeof conf.permission === 'string') v = { permission: { '*': conf.permission, [key.slice(11)]: value } }
      await S.ask('PATCH', '/global/config', v); again()
    },
    async key(id, key, extra) {
      key = String(key || '').trim(); if (!/^[\x21-\x7e]{1,4000}$/.test(key)) throw new Error('That does not look like a key')
      const m = Object.fromEntries(Object.entries(extra || {}).map(([k, v]) => [String(k).slice(0, 60), String(v).trim().slice(0, 500)]).filter(x => x[1]))
      await S.ask('PUT', '/auth/' + good(id), { type: 'api', key, ...(Object.keys(m).length ? { metadata: m } : {}) }); again()
    },
    // Signing in on the provider's page: first the address, then either a code from you, or it notices by itself.
    async start(id, method, inputs) { const r = await S.ask('POST', `/provider/${good(id)}/oauth/authorize`, { method: method | 0, inputs: inputs || {} }); if (!/^https?:\/\//.test(r?.url)) throw new Error('opencode gave no address to sign in'); return { ...r, here: /(localhost|127\.0\.0\.1)/.test(decodeURIComponent(r.url)) } },
    async finish(id, method, code) { await S.ask('POST', `/provider/${good(id)}/oauth/callback`, { method: method | 0, ...(code ? { code: String(code).trim() } : {}) }, 10 * 60e3); again() },
    async off(id) { await S.ask('DELETE', '/auth/' + good(id)); again() },
    // A server of your own that speaks the OpenAI way: LM Studio, vLLM, Ollama and others.
    async own({ name, url, key, models }) {
      name = String(name || '').trim().slice(0, 40); const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); if (!id) throw new Error('Give it a name'); key = String(key || '').trim()
      let u; try { u = new URL(/^https?:/.test(url) ? url : 'http://' + url) } catch { throw new Error('That is not an address') } const base = u.href.replace(/\/+$/, '')
      let l = String(models || '').split(/[\s,]+/).filter(Boolean)
      if (!l.length) { try { const r = await fetch(base + '/models', { headers: key ? { authorization: 'Bearer ' + key } : {}, signal: AbortSignal.timeout(8000) }); l = (await r.json()).data.map(m => m.id) } catch { throw new Error('The server did not tell its models. Check the address (it often ends in /v1), or type their names') } }
      if (!l.length) throw new Error('The server has no models')
      const { all } = await S.ask('GET', '/provider'), conf = await S.ask('GET', '/global/config'); if (all.some(p => p.id === id) && !conf.provider?.[id]) throw new Error('That name is already in use. Choose another one')
      await S.ask('PATCH', '/global/config', { provider: { [id]: { npm: '@ai-sdk/openai-compatible', name, options: { baseURL: base }, models: Object.fromEntries(l.slice(0, 200).map(m => [m, { name: m }])) } } })
      if (key) await S.ask('PUT', '/auth/' + good(id), { type: 'api', key }); again()
    },
  }
}
