// Every agent that speaks the Agent Client Protocol (agentclientprotocol.com): Antigravity CLI, Qwen Code, opencode, Copilot, Goose, Cursor and others.
import { Wire, unknown } from './wire.mjs'

export const modes = [
  { id: 'default', name: 'Ask first', say: 'You answer every request the agent makes. Its own settings decide what it asks about' },
  { id: 'acceptEdits', name: 'Accept edits', say: 'Pocket allows edits to files; you answer the other requests' },
  { id: 'plan', name: 'Plan', say: 'The agent’s own plan mode, where it has one' },
  { id: 'bypassPermissions', name: 'Bypass', say: 'Pocket allows every request without asking you, this chat only' },
]
const flat = o => (o?.options || []).flatMap(x => x.options || [x])
const textOf = c => c?.type === 'text' ? c.text : c?.type === 'resource' ? c.resource?.text || '' : c?.type === 'resource_link' ? c.uri : c ? `[${c.type}]` : ''

// Its models and options, without a message: a session is opened and left. Pocket does this once for each agent, when nothing is known of it yet.
export async function probe(o) {
  const r = { models: [], options: null }, no = () => {}
  try { (await open({ ...o, mode: 'default' }, { models: l => { r.models = l }, options: l => { r.options = l }, commands: no, items: no, delta: no, settle: no, percent: no, ended: no, ask: async () => ({ stopped: true }) })).close() } catch (e) { if (!e.signedOut) throw e; r.signedOut = true }
  return r
}
export async function open(o, on) {
  let session = null, quiet = true, now = o.mode, options = [], plain = null, own = null, home = null, list = null, planId = null, natural = null, planned = false, stopping = false
  const calls = new Map(), W = new Wire({ cmd: o.cmd, args: o.args, cwd: o.cwd, env: o.env, name: o.name, asked, told, ended: e => on.ended(e) })

  // ---------- tools ----------
  const raw = c => c.rawInput && typeof c.rawInput === 'object' && !Array.isArray(c.rawInput) ? c.rawInput : {}
  function card(c) {
    const r = raw(c), file = c.locations?.[0]?.path || r.file_path || r.path || r.filePath, diffs = (c.content || []).filter(x => x.type === 'diff')
    if (diffs.length) return { name: 'Edit', input: { file_path: diffs.length === 1 ? diffs[0].path : [...new Set(diffs.map(d => d.path))].join('\n'), edits: diffs.map(d => ({ old_string: d.oldText || '', new_string: d.newText })) } }
    if (c.kind === 'execute') return { name: 'Bash', input: { command: [r.command, r.cmd, c.title].map(x => Array.isArray(x) ? x.join(' ') : x).find(x => typeof x === 'string' && x) || 'A command', ...(typeof r.description === 'string' ? { description: r.description } : {}) } }
    if (c.kind === 'read' && file) return { name: 'Read', input: { file_path: file } }
    if (c.kind === 'fetch' && r.url) return { name: 'WebFetch', input: { url: r.url } }
    return { name: { edit: 'Edit', delete: 'Delete', move: 'Move', search: 'Search', fetch: 'Fetch', think: 'Think' }[c.kind] || c.name || 'Tool', input: { title: c.title || '', ...(file ? { file_path: file } : {}), ...r } }
  }
  const ready = c => c.kind === 'edit' ? (c.content || []).some(x => x.type === 'diff') : c.rawInput != null && Object.keys(raw(c)).length || c.locations?.length
  function show(c) { if (c.shown) return; c.shown = true; on.items([{ k: 'tool', id: c.toolCallId, ...card(c) }]) }
  function call(u) {
    const c = calls.get(u.toolCallId) || {}; for (const [k, v] of Object.entries(u)) if (v != null && k !== 'sessionUpdate') c[k] = v
    calls.set(u.toolCallId, c); const over = c.status === 'completed' || c.status === 'failed'
    if (over || ready(c)) show(c)
    if (over && !c.over) {
      c.over = true; const t = (c.content || []).filter(x => x.type === 'content').map(x => textOf(x.content)).join('\n') || (typeof c.rawOutput === 'string' ? c.rawOutput : c.rawOutput?.output ?? '')
      on.items([{ k: 'result', id: c.toolCallId, err: c.status === 'failed', text: typeof t === 'string' ? t : JSON.stringify(t) }]); calls.delete(u.toolCallId)
    }
    return c
  }

  // ---------- models and modes: agents tell them in one of two ways ----------
  function learn(r) {
    if (Array.isArray(r?.configOptions)) options = r.configOptions
    if (r?.modes) own = r.modes; if (r?.models) list = r.models
    const M = options.find(x => x.category === 'model' && x.type === 'select'), E = options.find(x => x.category === 'thought_level' && x.type === 'select'), P = options.find(x => x.category === 'mode' && x.type === 'select')
    const efforts = flat(E).map(x => x.value); plain ??= efforts.find(x => /^(default|auto)$/i.test(x)) || E?.currentValue || null          // what "default" means here
    const all = M ? flat(M).map(x => ({ value: x.value, name: x.name, description: x.description || '', efforts, def: x.value === M.currentValue })) : (list?.availableModels || []).map(x => ({ value: x.modelId, name: x.name || x.modelId, description: x.description || '', efforts, def: x.modelId === list.currentModelId }))
    if (all.length) on.models(all)
    const m = P ? flat(P).map(x => x.value) : (own?.availableModes || []).map(x => x.id); planId = m.find(x => /(^|[#/_-])plan$/i.test(x)) || null
    natural ??= P?.currentValue ?? own?.currentModeId ?? null; home ??= [o.opts?.mode, o.ask].find(x => x && m.includes(x)) || natural
    // Everything else the agent lets you choose, for its page. Its modes are there when there is a choice besides planning.
    const mm = (P ? flat(P) : (own?.availableModes || []).map(x => ({ value: x.id, ...x }))).filter(x => x.value !== planId)
    on.options?.([...(mm.length > 1 ? [{ key: 'mode', name: 'Mode', choices: mm.map(x => [x.value, x.name || x.value, x.description || '']), value: (o.ask && m.includes(o.ask) ? o.ask : natural) }] : []),
      ...rest().map(x => ({ key: x.id, name: x.name || x.id, say: x.description || '', value: first[x.id] ??= x.currentValue, ...(x.type === 'select' ? { choices: flat(x).map(y => [y.value, y.name || y.value, y.description || '']) } : {}) }))])
  }
  const first = {}, rest = () => options.filter(x => !['model', 'thought_level', 'mode'].includes(x.category) && (x.type === 'select' || x.type === 'boolean'))
  // What you chose on the agent's page. A new choice goes along with the next message.
  async function choose(want = {}) {
    for (const x of rest()) { const v = want[x.id]; if (v === undefined || v === options.find(y => y.id === x.id)?.currentValue) continue; learn(await W.call('session/set_config_option', { sessionId: session, configId: x.id, ...(x.type === 'boolean' ? { type: 'boolean' } : {}), value: v }, 20e3)) }
    if (want.mode && want.mode !== home) { home = want.mode; if (!planned) await set('mode', home) }
  }
  const set = async (cat, value) => {
    const x = options.find(y => y.category === cat && y.type === 'select')
    if (x) { if (x.currentValue !== value) learn(await W.call('session/set_config_option', { sessionId: session, configId: x.id, value }, 20e3)); return }
    if (cat === 'model' && list) { if (list.currentModelId !== value) { await W.call('session/set_model', { sessionId: session, modelId: value }, 20e3); list.currentModelId = value } return }
    if (cat === 'mode' && own) { if (own.currentModeId !== value) { await W.call('session/set_mode', { sessionId: session, modeId: value }, 20e3); own.currentModeId = value } return }
    throw new Error(`${o.name} cannot change this`)
  }
  async function mode(m) {
    if (m === 'plan') { if (!planId) throw new Error(`${o.name} has no plan mode. Choose another permission mode.`); await set('mode', planId); planned = true }
    else { const at = options.find(x => x.category === 'mode' && x.type === 'select')?.currentValue ?? own?.currentModeId; if (planned || home && at !== home) await set('mode', home === planId ? 'default' : home); planned = false }
    now = m
  }

  // ---------- what a message uses ----------
  // An agent tells it call by call, as a total for the whole chat, or at the end of a message. The first of these that is there counts; the cost is always a total.
  const NONE = { in: 0, out: 0, read: 0 }, plus = (a, b, s = 1) => ({ in: a.in + s * b.in, out: a.out + s * b.out, read: a.read + s * b.read }), sum = n => n.in + n.out + n.read
  // Some count the tokens from the cache as input, others beside it; the total tells which.
  const count = u => { const i = u.inputTokens || 0, o = u.outputTokens || 0, r = u.cachedReadTokens || 0, all = u.totalTokens || i + o, inp = all > i + o + (u.thoughtTokens || 0) ? i + r + (u.cachedWriteTokens || 0) : i; return { in: Math.max(0, inp - r), out: Math.max(o, all - inp), read: r } }
  let use = {}, spent = { cost: 0, all: NONE }
  function spend(end) {
    const u = use; use = {}; const n = u.calls || (u.all ? sum(u.all) >= sum(spent.all) ? plus(u.all, spent.all, -1) : u.all : end ? count(end) : NONE), cost = u.cost == null ? null : u.cost >= spent.cost ? u.cost - spent.cost : u.cost
    spent = { cost: u.cost ?? spent.cost, all: u.all || spent.all }; if (sum(n) || cost) on.used?.({ ...(u.model ? { model: u.model } : {}), ...n, cost }, spent)
  }

  // ---------- what the agent says ----------
  function told(m, p) {
    if (m !== 'session/update' || (session && p.sessionId !== session)) return
    const u = p.update || {}, k = u.sessionUpdate
    if (k === 'available_commands_update') return on.commands((u.availableCommands || []).map(c => ({ name: c.name, hint: c.input?.hint || '', description: c.description || '' })))
    if (k === 'config_option_update') return learn(u)
    if (k === 'current_mode_update') { if (own) own.currentModeId = u.currentModeId; return }
    if (quiet) return          // an old chat being read again: Pocket has these messages already
    if (k === 'agent_message_chunk') on.delta('text', textOf(u.content)); else if (k === 'agent_thought_chunk') on.delta('think', textOf(u.content))
    else if (k === 'tool_call' || k === 'tool_call_update') { on.settle(); call(u) }
    else if (k === 'plan') { on.settle(); on.items([{ k: 'tool', id: `plan-${Date.now()}`, name: 'TodoWrite', input: { todos: (u.entries || []).map(e => ({ content: e.content, status: e.status })) } }]) }
    else if (k === 'usage_update') { if (u.size) on.percent(100 * u.used / u.size); if (u.cost?.currency === 'USD' && u.cost.amount >= 0) use.cost = u.cost.amount; if (u.cumulativeUsage) use.all = count(u.cumulativeUsage) }
    else if (k === 'token_usage' && u.usage) { const n = count(u.usage); use.calls = plus(use.calls || NONE, n); use.model = u.model || use.model }
    else if (k === 'compaction_update' && u.status === 'completed') on.items([{ k: 'note', text: 'Earlier messages were summarized' }])
  }
  async function asked(m, p) {
    if (m !== 'session/request_permission') throw unknown(m)
    if (p.sessionId !== session || stopping) return { outcome: { outcome: 'cancelled' } }
    const by = k => p.options.find(x => x.kind === k), pick = x => x ? { outcome: { outcome: 'selected', optionId: x.optionId } } : { outcome: { outcome: 'cancelled' } }
    on.settle(); const c = call(p.toolCall); show(c)
    if (now === 'bypassPermissions' || now === 'acceptEdits' && c.kind === 'edit') { const x = by('allow_once') || by('allow_always'); if (x) return pick(x) }
    const d = card(c), kinds = p.options.map(x => x.kind)
    // More than yes, always and no: the agent asks a real question, so its own answers are shown.
    if (kinds.filter(k => k.startsWith('allow')).length > 2 || new Set(kinds).size < kinds.length) {
      const q = c.title || 'Choose one', r = await on.ask('AskUserQuestion', { questions: [{ question: q, options: p.options.map(x => ({ label: x.name })) }] }, {})
      return pick(p.options.find(x => x.name === r.answers?.[q]) || (r.stopped ? null : by('reject_once')))
    }
    const r = await on.ask(d.name, d.input, { always: !!by('allow_always'), title: c.kind === 'execute' ? '' : c.title })
    return pick(r.allow ? r.always && by('allow_always') || by('allow_once') || by('allow_always') : r.stopped ? null : by('reject_once') || by('reject_always'))
  }

  const signIn = e => e.code === -32000 && /auth|api key|sign|log ?in/i.test(e.message) || /GOOSE_PROVIDER/.test(e.data) ? Object.assign(new Error(`${o.name} is not signed in: ${e.message}\nChoose it in the model panel to sign in, or run in a terminal: ${o.login || o.cmd}`), { signedOut: true }) : e
  try {
    const i = await W.call('initialize', { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: { name: 'pocket', title: 'Pocket', version: '1.0.0' } }, 45e3), can = i.agentCapabilities || {}
    const at = { cwd: o.cwd, mcpServers: [] }; let r = null
    if (o.remote && (can.sessionCapabilities?.resume || can.loadSession)) try { session = o.remote; r = await W.call(can.sessionCapabilities?.resume ? 'session/resume' : 'session/load', { ...at, sessionId: o.remote }, 90e3) || {} } catch (e) { if (W.over || signIn(e) !== e) throw e; session = null }
    if (r && o.spent) spent = o.spent
    if (!r) { session = null; r = await W.call('session/new', at, 90e3); session = r.sessionId; if (o.remote) on.items([{ k: 'note', text: `${o.name} could not open its earlier chat, so it does not know the messages above.` }]) }
    learn(r); quiet = false
    await choose(o.opts).catch(e => on.items([{ k: 'note', text: `An option stays as it is: ${e.message}` }]))
    if (o.model) await set('model', o.model).catch(e => on.items([{ k: 'note', text: `The model stays as it is: ${e.message}` }]))
    if (o.effort) await set('thought_level', o.effort).catch(() => {})
    await mode(o.mode)
  } catch (e) { W.close(); throw signIn(e) }
  return {
    remote: session,
    async prompt(text, images, s) {
      stopping = false; if (s?.opts) await choose(s.opts).catch(e => on.items([{ k: 'note', text: `An option stays as it is: ${e.message}` }]))
      const r = await W.call('session/prompt', { sessionId: session, prompt: [...images.map(i => ({ type: 'image', mimeType: i.type, data: i.data })), ...(text ? [{ type: 'text', text }] : [])] }).catch(e => { spend(); throw signIn(e) }); spend(r?.usage)
      on.settle(); calls.clear()
      return { stopped: r?.stopReason === 'cancelled', error: { refusal: 'The agent refused to answer.', max_tokens: 'The reply reached the model’s limit.', max_turn_requests: 'The agent reached its limit of steps for one message.' }[r?.stopReason] || '' }
    },
    async stop() { stopping = true; W.tell('session/cancel', { sessionId: session }) },
    mode,
    async tune({ model, effort }) { if (model) await set('model', model); if (effort !== undefined && (effort || plain)) await set('thought_level', effort || plain) },
    close() { W.close() },
  }
}
