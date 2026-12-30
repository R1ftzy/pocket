// Starts a Pocket of its own for a test: its own home, data and ports, and only the stand-in agents.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import WebSocket from 'ws'
export const HERE = path.dirname(import.meta.dirname), FAKES = path.join(import.meta.dirname, 'fakes')
const free = () => new Promise(ok => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)) }) })
export const wait = async (f, ms = 8000) => { const t = Date.now(); for (;;) { const v = await f(); if (v) return v; if (Date.now() - t > ms) throw new Error('Waited too long for: ' + f); await new Promise(r => setTimeout(r, 25)) } }

// A stand-in for llama-server. It asks for the tool named in the message, once, and then tells what it got.
export async function fakeLlama() {
  const seen = [], s = http.createServer(async (q, r) => {
    if (s.key && q.headers.authorization !== `Bearer ${s.key}`) { r.statusCode = 401; return r.end('{}') }
    if (q.url === '/models') return r.end(JSON.stringify({ data: [{ id: 'deepseek-flash' }, { id: 'deepseek-v4-pro' }] })); if (q.url === '/v1/models') return r.end(JSON.stringify({ data: [{ id: '/models/tiny.gguf' }] })); if (q.url === '/props') return r.end(JSON.stringify({ default_generation_settings: { n_ctx: 1000 } }))
    let b = ''; for await (const x of q) b += x; const m = JSON.parse(b), last = m.messages.at(-1); seen.push(m)
    if (s.noTools && m.tools) { r.statusCode = 500; return r.end(JSON.stringify({ error: { message: 'tools param requires --jinja flag' } })) }
    // Like DeepSeek: with tools, the thoughts of all earlier answers must come back.
    if (s.key && m.tools && m.messages.some(x => x.role === 'assistant' && typeof x.reasoning_content !== 'string')) { r.statusCode = 400; return r.end(JSON.stringify({ error: { message: 'reasoning_content is missing' } })) }
    r.writeHead(200, { 'content-type': 'text/event-stream' }); const d = o => r.write(`data: ${JSON.stringify(o)}\n\n`), t = last.role === 'user' && /^use (\w+) (.*)$/s.exec(last.content)
    if (last.content === 'hang') return void d({ choices: [{ delta: { content: 'Working' } }] })
    if (t) { d({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: t[1], arguments: t[2].slice(0, 5) } }] } }] }); d({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: t[2].slice(5) } }] } }] }) }
    else { d({ choices: [{ delta: { reasoning_content: 'Hm.' } }] }); d({ choices: [{ delta: { content: 'Got: ' } }] }); d({ choices: [{ delta: { content: String(last.content) } }] }) }
    d({ choices: [], usage: { total_tokens: 500 } }); r.end('data: [DONE]\n\n')
  }); await new Promise(ok => s.listen(0, '127.0.0.1', ok)); return Object.assign(s, { url: `http://127.0.0.1:${s.address().port}`, seen })
}

export async function pocket(env = {}, home = fs.mkdtempSync(path.join(os.tmpdir(), 'pocket-test-'))) {
  const port = await free(), gate = await free(), work = path.join(home, 'work'); fs.mkdirSync(path.join(home, 'state'), { recursive: true }); fs.mkdirSync(work, { recursive: true })
  const file = path.join(home, 'state/agents.json'); if (!fs.existsSync(file)) fs.writeFileSync(file, JSON.stringify({ agents: [{ id: 'fake', name: 'Fake', command: path.join(FAKES, 'acp-agent.mjs') }, { id: 'noplan', name: 'No plan', command: path.join(FAKES, 'acp-agent.mjs'), env: { NO_PLAN: '1' } }, { id: 'out', name: 'Out', command: path.join(FAKES, 'acp-agent.mjs'), env: { SIGNED_OUT: '1' } }] }))
  const p = spawn(process.execPath, ['server.mjs'], { cwd: HERE, env: { HOME: home, PORT: port, POCKET_GATE_PORT: gate, POCKET_STATE: path.join(home, 'state'), CLAUDE_BIN: path.join(home, 'no-claude'), PATH: `${FAKES}:${path.dirname(process.execPath)}:/usr/bin:/bin`, LLAMA_URL: 'http://127.0.0.1:9', ...env } })
  let log = ''; for (const s of [p.stdout, p.stderr]) s.on('data', d => { log += d }); await wait(() => log.includes('Pocket on'))
  async function client(url = `ws://127.0.0.1:${port}/ws`, o = { origin: `http://127.0.0.1:${port}` }) {
    const ws = new WebSocket(url, o); await new Promise((ok, no) => { ws.on('open', ok); ws.on('error', no); ws.on('unexpected-response', (q, r) => no(new Error('HTTP ' + r.statusCode))) })
    const got = [], c = { ws, got, tx: m => ws.send(JSON.stringify(m)) }; let n = 0
    ws.on('message', d => got.push(JSON.parse(d)))
    c.rpc = async (what, a = {}) => { const r = ++n; c.tx({ t: 'rpc', r, do: what, a }); const m = await wait(() => got.find(x => x.t === 're' && x.r === r), 30e3); if (m.error) throw new Error(m.error); return m.data }
    c.items = () => got.filter(m => m.t === 'items').flatMap(m => m.items); c.last = t => got.findLast(m => m.t === t)
    c.idle = () => wait(() => { const s = c.last('state'); return s && !s.busy }); c.ask = () => wait(() => c.last('ask')?.ask)
    // Sends a message and gives back the id of the chat.
    c.say = async (text, o = {}) => { got.length = 0; c.tx({ t: 'send', n: 1, cwd: work, text, mode: 'default', ...o }); const m = await wait(() => got.find(x => x.t === 'sent' || x.t === 'error')); if (m.t === 'error') throw new Error(m.text); return o.id || c.last('open').id }
    return c
  }
  return { port, gate, home, work, p, client, log: () => log, async stop(keep) { p.kill('SIGTERM'); await new Promise(r => p.exitCode != null ? r() : p.on('exit', r)); if (!keep) fs.rmSync(home, { recursive: true, force: true }) } }
}
