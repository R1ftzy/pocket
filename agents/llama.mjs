// A model on your own machine, served by llama.cpp (`llama-server`). It is only a model, so the agent around it is here:
// it gets a few tools, and Pocket asks you before it changes anything. Any other server with the same chat API works too;
// `api` tells what is different there (see deepseek.mjs).
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { spawn } from 'node:child_process'

export const URL0 = 'http://127.0.0.1:8080'
export const modes = [
  { id: 'default', name: 'Ask first', say: 'Reads this folder freely, asks before edits and commands' },
  { id: 'acceptEdits', name: 'Accept edits', say: 'Edits files in this folder freely, asks before commands' },
  { id: 'plan', name: 'Read only', say: 'Can read, but gets no tools that change anything' },
  { id: 'bypassPermissions', name: 'Bypass', say: 'Runs everything without asking, this chat only' },
]
const STEPS = 40, OUT = 16000
const fn = (name, description, props, required = Object.keys(props)) => ({ type: 'function', function: { name, description, parameters: { type: 'object', properties: Object.fromEntries(Object.entries(props).map(([k, d]) => [k, { type: k === 'line' || k === 'lines' ? 'integer' : 'string', description: d }])), required } } })
const READ = [
  fn('read_file', 'Read a text file. Long files come in parts: give the first line and the number of lines.', { path: 'Path of the file', line: 'First line, from 1', lines: 'How many lines' }, ['path']),
  fn('list_files', 'List the files and folders in a folder.', { path: 'Path of the folder, . for the working folder' }),
  fn('search', 'Search the text of the files in a folder with a regular expression.', { pattern: 'The regular expression', path: 'Folder or file' }, ['pattern'])]
const WRITE = [
  fn('edit_file', 'Replace one piece of text in a file. old_text must be in the file exactly once.', { path: 'Path of the file', old_text: 'The text to replace', new_text: 'The new text' }),
  fn('write_file', 'Create a file, or replace all of its text.', { path: 'Path of the file', text: 'The whole text of the file' }),
  fn('run_command', 'Run a shell command in the working folder. It is stopped after two minutes.', { command: 'The command' })]
const cut = (s, n = OUT) => s.length > n ? s.slice(0, n * .7) + `\n… ${s.length - n} characters left out …\n` + s.slice(-n * .3) : s

const LOCAL = { name: 'The llama.cpp server', chat: '/v1/chat/completions', list: '/v1/models', props: true, model: (id, i) => ({ value: id, name: path.basename(id).replace(/\.gguf$/i, ''), description: 'On your own machine', efforts: [], def: !i }),
  down: (o, e) => `No llama.cpp server at ${at(o, '')}: ${e.cause?.code || e.message}\nStart one, for example: llama-server -m model.gguf --jinja` }
const refused = (api, code, why) => new Error(api.errors?.[code] || (code === 401 ? `${api.name} wants an API key` : `${api.name} answered ${code}${why ? ': ' + why : ''}`))
const head = o => ({ 'content-type': 'application/json', ...(o.key ? { authorization: `Bearer ${o.key}` } : {}) })
const at = (o, p) => String(o.url || URL0).replace(/\/+$/, '').replace(/\/v1$/, '') + p
export async function probe(o, ms = 1500) {
  const api = o.api || LOCAL, r = await fetch(at(o, api.list), { headers: head(o), signal: AbortSignal.timeout(ms) })
  if (!r.ok) throw refused(api, r.status)
  return { models: ((await r.json()).data || []).map((m, i) => api.model(String(m.id), i)) }
}

export async function open(o, on) {
  const api = o.api || LOCAL; let ac = null, tools = true, size = api.size || 0
  const real = async p => { let d = p; for (;;) { try { return path.join(await fs.realpath(d), path.relative(d, p)) } catch { const up = path.dirname(d); if (up === d) return p; d = up } } }
  const root = await real(o.cwd), full = p => path.resolve(o.cwd, String(p ?? '.').replace(/^~(?=\/|$)/, os.homedir()))
  // Whether a path is in the working folder, also after its links are followed.
  const inside = async p => { const r = await real(p); return r === root || r.startsWith(root === '/' ? '/' : root + '/') }
  const list = await probe(o, 5000).catch(e => { throw new Error(api.down(o, e)) }); on.models(list.models)
  if (api.props) fetch(at(o, '/props'), { headers: head(o), signal: AbortSignal.timeout(5000) }).then(r => r.json()).then(p => { size = p.default_generation_settings?.n_ctx || p.n_ctx || 0 }).catch(() => {})

  // What was said before, from Pocket's own copy of the chat.
  const talk = []; let mind = ''
  for (const i of o.items || []) {
    if (i.k === 'think') { mind += i.text || ''; continue }
    const role = i.k === 'user' ? 'user' : i.k === 'text' ? 'assistant' : ''; if (!role || !i.text) continue
    let last = talk.at(-1); if (last?.role === role) last.content += '\n\n' + i.text; else talk.push(last = { role, content: i.text })
    if (api.mind && role === 'assistant') last.reasoning_content = (last.reasoning_content || '') + mind; mind = ''
  }

  async function reply(mode, model, effort) {
    if (!model && api.pick) model = (list.models.find(m => m.def) || list.models[0])?.value
    const system = `You are a helpful coding assistant working in ${o.cwd} on the user's machine (${os.platform()}). Use the tools to look at files and do the work, and do not guess what is in a file. Keep answers short. ${mode === 'plan' ? 'You can only read: describe the changes instead of making them. ' : ''}${o.about || ''}`
    const body = { ...(model ? { model } : {}), ...(effort && api.mind ? { reasoning_effort: effort } : {}), stream: true, stream_options: { include_usage: true }, messages: [{ role: 'system', content: system }, ...talk], ...(tools ? { tools: mode === 'plan' ? READ : [...READ, ...WRITE] } : {}) }
    const r = await fetch(at(o, api.chat), { method: 'POST', headers: head(o), body: JSON.stringify(body), signal: ac.signal })
    if (!r.ok) {
      const t = await r.text(); let why = t; try { why = JSON.parse(t).error?.message || t } catch {}
      if (tools && /jinja|tools?\b.*(support|param)/i.test(why)) { tools = false; on.items([{ k: 'note', text: 'This model has no tools here, so it can only talk. Start llama-server with --jinja and a model that can call tools.' }]); return reply(mode, model, effort) }
      throw refused(api, r.status, why.slice(0, 600))
    }
    const out = { role: 'assistant', content: '' }, calls = []; let buf = '', think = '', used = null, by = ''; const dec = new TextDecoder()
    const line = l => {
      if (!l.startsWith('data:')) return; const d = l.slice(5).trim(); if (!d || d === '[DONE]') return
      const m = JSON.parse(d); if (m.error) throw new Error(m.error.message || 'The model stopped')
      if (m.model) by = m.model; if (m.usage) { used = m.usage; if (size) on.percent(100 * used.total_tokens / size) }
      const c = m.choices?.[0]?.delta; if (!c) return
      if (c.reasoning_content) { think += c.reasoning_content; on.delta('think', c.reasoning_content) }
      if (c.content) { out.content += c.content; on.delta('text', c.content) }
      for (const t of c.tool_calls || []) { const x = calls[t.index ?? 0] ??= { id: '', type: 'function', function: { name: '', arguments: '' } }; if (t.id) x.id = t.id; if (t.function?.name) x.function.name += t.function.name; if (t.function?.arguments) x.function.arguments += t.function.arguments }
    }
    try {
      for await (const b of r.body) { buf += dec.decode(b, { stream: true }); const l = buf.split('\n'); buf = l.pop(); for (const x of l) line(x) } if (buf) line(buf)
      if (used) { const read = Math.min(used.prompt_tokens || 0, used.prompt_cache_hit_tokens ?? used.prompt_tokens_details?.cached_tokens ?? 0), u = { in: (used.prompt_tokens || 0) - read, out: used.completion_tokens || 0, read }, by1 = model || by; on.used?.({ model: by1, ...u, cost: api.cost ? api.cost(by1, u) : 0 }) }
    } catch (e) { if (api.mind) out.reasoning_content = think; if (out.content) talk.push(out); throw e }
    // Some services want the thoughts of earlier answers back, or they refuse the next message.
    if (api.mind) out.reasoning_content = think
    on.settle(); const c = calls.filter(Boolean); c.forEach((x, i) => { x.id ||= `call_${Date.now()}_${i}` }); if (c.length) out.tool_calls = c
    if (out.content || c.length) talk.push(out); return c
  }

  function run(command) {
    return new Promise(ok => {
      const p = spawn('/bin/sh', ['-c', command], { cwd: o.cwd, env: o.env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] }); let s = '', why = ''
      const kill = w => { why ||= w; try { process.kill(-p.pid, 'SIGKILL') } catch {} }, stop = () => kill('Stopped'), t = setTimeout(() => kill('Stopped after two minutes'), 120e3)
      ac.signal.addEventListener('abort', stop); if (ac.signal.aborted) stop()
      for (const x of [p.stdout, p.stderr]) x.setEncoding('utf8').on('data', d => { s += d; if (s.length > 1 << 20) s = s.slice(-OUT * 2) })
      const end = c => { clearTimeout(t); ac.signal.removeEventListener('abort', stop); ok({ err: !!c || !!why, text: cut([s.trimEnd(), why || (c ? `Exit code ${c}` : '')].filter(Boolean).join('\n')) }) }
      p.on('error', e => { why = e.message; end(1) }); p.on('close', end)
    })
  }
  const NAMES = { read_file: 'Read', list_files: 'List', search: 'Grep', edit_file: 'Edit', write_file: 'Write', run_command: 'Bash' }
  async function use(c, mode) {
    const name = c.function.name, id = c.id + '-' + talk.length; let a
    const say = (input, r) => on.items([{ k: 'tool', id, name: NAMES[name] || name || 'Tool', input }, { k: 'result', id, err: !!r.err, text: r.text }])
    try { a = JSON.parse(c.function.arguments || '{}'); if (!a || typeof a !== 'object') throw 0 } catch { const r = { err: true, text: 'The arguments were not valid JSON' }; say({ arguments: c.function.arguments }, r); return r }
    const file = full(a.path), input = { read_file: { file_path: file }, list_files: { path: file }, search: { pattern: a.pattern, path: file }, edit_file: { file_path: file, old_string: String(a.old_text ?? ''), new_string: String(a.new_text ?? '') }, write_file: { file_path: file, content: String(a.text ?? '') }, run_command: { command: String(a.command ?? '') } }[name]
    const writes = WRITE.some(t => t.function.name === name)
    if (!input || writes && mode === 'plan') { const r = { err: true, text: input ? 'Not allowed: this chat is read only' : `There is no tool called ${name}` }; say(input || a, r); return r }
    const free = mode === 'bypassPermissions' || name !== 'run_command' && (!writes || mode === 'acceptEdits') && await inside(file)
    if (!free) { const r = await on.ask(NAMES[name], input, {}); if (r.stopped) throw new DOMException('Stopped', 'AbortError'); if (!r.allow) { const x = { err: true, text: r.message || 'The user declined this action.' }; say(input, x); return x } }
    on.items([{ k: 'tool', id, name: NAMES[name], input }]); let r
    try {
      if (name === 'run_command') r = await run(input.command)
      else if (name === 'read_file') { const st = await fs.stat(file); if (!st.isFile()) throw new Error('That is not a file'); if (st.size > 5 << 20) throw new Error('The file is too large'); const l = (await fs.readFile(file, 'utf8')).split('\n'), s = Math.max(1, a.line | 0), n = Math.min(2000, a.lines | 0 || 400), more = l.length - (s - 1 + n); r = { text: cut(l.slice(s - 1, s - 1 + n).join('\n')) + (more > 0 ? `\n… ${more} more lines` : '') } }
      else if (name === 'list_files') { const l = await fs.readdir(file, { withFileTypes: true }); r = { text: l.slice(0, 500).map(e => e.name + (e.isDirectory() ? '/' : '')).join('\n') + (l.length > 500 ? `\n… ${l.length - 500} more` : '') || 'Empty folder' } }
      else if (name === 'search') r = await new Promise(ok => { const p = spawn('grep', ['-rnIE', '--exclude-dir=.git', '--exclude-dir=node_modules', '-m', '50', '-e', String(a.pattern ?? ''), '--', file], { stdio: ['ignore', 'pipe', 'pipe'], signal: ac.signal, timeout: 30e3 }); let s = ''; for (const x of [p.stdout, p.stderr]) x.setEncoding('utf8').on('data', d => { if (s.length < OUT * 2) s += d }); p.on('error', e => ok({ err: true, text: e.message })); p.on('close', c => ok({ err: c > 1, text: cut(s) || 'Nothing found' })) })
      else if (name === 'write_file') { await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, input.content); r = { text: 'Written' } }
      else { const t = await fs.readFile(file, 'utf8'), n = input.old_string ? t.split(input.old_string).length - 1 : 0; if (n !== 1) throw new Error(n ? `old_text is in the file ${n} times. Give more of the text around it` : 'old_text is not in the file'); await fs.writeFile(file, t.replace(input.old_string, () => input.new_string)); r = { text: 'Changed' } }
    } catch (e) { r = { err: true, text: e.message } }
    on.items([{ k: 'result', id, err: !!r.err, text: r.text }]); return r
  }

  let mode = o.mode
  return {
    remote: 'local',
    async prompt(text, images, s) {
      ac = new AbortController(); mode = s.mode
      talk.push({ role: 'user', content: images.length ? [...(text ? [{ type: 'text', text }] : []), ...images.map(i => ({ type: 'image_url', image_url: { url: `data:${i.type};base64,${i.data}` } }))] : text })
      try {
        for (let n = 0; n < STEPS; n++) {
          const calls = await reply(mode, s.model, s.effort); if (!calls.length) return {}
          for (const c of calls) { ac.signal.throwIfAborted(); const r = await use(c, mode); talk.push({ role: 'tool', tool_call_id: c.id, content: r.text || 'Done' }) }
        }
        return { error: `Stopped after ${STEPS} steps. Send a message to go on.` }
      } catch (e) {
        // Every call needs an answer, or the server refuses the next message.
        const i = talk.findLastIndex(m => m.tool_calls); if (i >= 0) for (const c of talk[i].tool_calls) if (!talk.slice(i).some(m => m.tool_call_id === c.id)) talk.push({ role: 'tool', tool_call_id: c.id, content: 'Stopped by the user' })
        if (ac.signal.aborted || e.name === 'AbortError') return { stopped: true }
        throw e.cause?.code ? new Error(`${api.name} is gone (${e.cause.code})`) : e
      }
    },
    async stop() { ac?.abort() }, async mode(m) { mode = m }, async tune() {}, close() { ac?.abort() },
  }
}
