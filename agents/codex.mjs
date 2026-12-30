// OpenAI Codex, through `codex app-server`: the same program its editor extensions use.
import { Wire, hunks, unknown } from './wire.mjs'

// What each permission mode means to Codex: when it asks, and what its sandbox lets it do.
const MODES = {
  default: ['untrusted', 'workspace-write'], acceptEdits: ['on-request', 'workspace-write'],
  plan: ['on-request', 'read-only'], bypassPermissions: ['never', 'danger-full-access'],
}
const policy = (s, cwd, net) => s === 'read-only' ? { type: 'readOnly', networkAccess: false } : s === 'danger-full-access' ? { type: 'dangerFullAccess' }
  : { type: 'workspaceWrite', writableRoots: [cwd], networkAccess: !!net, excludeTmpdirEnvVar: false, excludeSlashTmp: false }
export const modes = [
  { id: 'default', name: 'Ask first', say: 'Asks before commands, except simple ones that only read' },
  { id: 'acceptEdits', name: 'Sandbox', say: 'Works freely in this folder, asks before it leaves the sandbox' },
  { id: 'plan', name: 'Read only', say: 'Reads and answers. Asks before anything that changes files' },
  { id: 'bypassPermissions', name: 'Bypass', say: 'Runs everything without asking and without a sandbox, this chat only' },
]
const command = c => { const s = Array.isArray(c) ? c.join(' ') : String(c || ''), m = s.match(/^(?:\/\S*\/)?(?:ba|z)?sh -l?c (['"])([\s\S]*)\1$/); return m ? m[2] : s }

export async function connect(o, { asked = m => { throw unknown(m) }, told, ended } = {}) {
  const w = new Wire({ cmd: o.cmd, args: [...(o.args || []), 'app-server'], cwd: o.cwd, env: o.env, name: 'Codex', plain: true, asked, told, ended })
  try { await w.call('initialize', { clientInfo: { name: 'pocket', title: 'Pocket', version: '1.0.0' }, capabilities: { experimentalApi: false } }, 20e3) } catch (e) { w.close(); throw e }
  w.tell('initialized'); return w
}
export async function models(w) {
  const l = []; let cursor = null
  do { const r = await w.call('model/list', { cursor }, 20e3); l.push(...r.data); cursor = r.nextCursor } while (cursor && l.length < 200)
  return l.filter(m => !m.hidden).map(m => ({ value: m.model, name: m.displayName || m.model, description: m.description || '', efforts: (m.supportedReasoningEfforts || []).map(e => e.reasoningEffort), def: m.isDefault }))
}
// Read once for the model list, without a chat.
export async function probe(o) {
  const w = await connect(o); try { const a = await w.call('account/read', { refreshToken: false }, 15e3).catch(() => null); return { models: await models(w).catch(() => []), signedOut: !!a && !a.account && a.requiresOpenaiAuth !== false } } finally { w.close() }
}

// ---------- the account and the settings, for the page of Codex ----------
const SETS = [
  { key: 'web_search', name: 'Web search', choices: [['disabled', 'Off'], ['cached', 'Stored pages'], ['live', 'Live']], ramp: true, value: 'cached' },
  { key: 'sandbox_workspace_write.network_access', name: 'Internet for commands', say: 'In Ask first and Sandbox', value: false },
  { key: 'model_verbosity', name: 'Length of replies', choices: [['low', 'Short'], ['medium', 'Normal'], ['high', 'Long']], ramp: true, value: 'medium' },
  { key: 'model_reasoning_summary', name: 'Show its thoughts', choices: [['none', 'No'], ['concise', 'Short'], ['auto', 'Auto'], ['detailed', 'Long']], value: 'auto' },
]
const dig = (o, k) => k.split('.').reduce((x, p) => x?.[p], o)
// A plan may have a window of five hours, of a week, or (the free one) of a month.
export const span = m => !m ? { kind: 'other', name: 'Limit' } : m >= 40000 ? { kind: 'month', name: 'Monthly' } : m >= 10000 && m < 10200 ? { kind: 'week', name: 'Weekly' } : m >= 1440 ? { kind: 'd' + Math.round(m / 1440), name: m < 2160 ? 'Daily' : `${Math.round(m / 1440)} days` } : { kind: 'h' + Math.round(m / 60), name: `${Math.round(m / 60)} hours` }
const windows = r => [r?.rateLimits?.primary, r?.rateLimits?.secondary].filter(Boolean).map(x => ({ ...span(x.windowDurationMins), percent: x.usedPercent, resets: x.resetsAt ? x.resetsAt * 1000 : 0 }))
const speeds = l => { const t = new Map(l.flatMap(m => m.serviceTiers || []).map(x => [x.id, x.name || x.id])); return t.size ? { key: 'service_tier', name: 'Speed', say: 'Faster uses more of your limit', choices: [['', 'Normal'], ...t], value: '' } : null }
export async function info(o) {
  const w = await connect(o)
  try {
    const [a, c, l] = await Promise.all([w.call('account/read', { refreshToken: false }, 15e3), w.call('config/read', { includeLayers: false }, 15e3).catch(() => null), w.call('model/list', {}, 20e3).catch(() => ({ data: [] }))])
    const r = a.account?.type === 'chatgpt' ? await w.call('account/rateLimits/read', undefined, 15e3).catch(() => null) : null, sets = [speeds(l.data), ...SETS].filter(Boolean)
    return {
      signedOut: !a.account && a.requiresOpenaiAuth !== false, account: a.account ? { name: a.account.email || (a.account.type === 'apiKey' ? 'API key' : 'Signed in'), plan: a.account.planType && a.account.planType !== 'unknown' ? a.account.planType : '' } : null,
      limits: windows(r),
      settings: c ? sets.map(s => { const v = dig(c.config, s.key), odd = v != null && (s.choices ? !s.choices.some(x => x[0] === v) : typeof v !== 'boolean'); return { ...s, value: v == null || odd ? s.value : v, odd } }) : [],
    }
  } finally { w.close() }
}
// Only how full the plan is. An account that pays with a key has no such limits.
export async function limits(o) {
  const w = await connect(o); try { const a = await w.call('account/read', { refreshToken: false }, 15e3); return a.account?.type === 'chatgpt' ? windows(await w.call('account/rateLimits/read', undefined, 15e3)) : [] } finally { w.close() }
}
export async function setting(o, key, value) {
  const s = key === 'service_tier' ? { choices: null } : SETS.find(x => x.key === key); if (!s || (key === 'service_tier' ? !/^[\w-]{0,40}$/.test(value) : s.choices ? !s.choices.some(c => c[0] === value) : typeof value !== 'boolean')) throw new Error('Unknown setting')
  const w = await connect(o); try { await w.call('config/value/write', { keyPath: key, value: value === '' ? null : value, mergeStrategy: 'replace' }, 15e3) } finally { w.close() }
}
// With a key it is done at once. Without one you get an address and a code; `done` settles when you have signed in there.
export async function login(o, key) {
  let ok, no; const done = new Promise((a, b) => { ok = a; no = b }); done.catch(() => {})
  const w = await connect(o, { told: (m, p) => { if (m === 'account/login/completed') p.success ? ok() : no(new Error(p.error || 'The sign-in failed')) }, ended: e => no(e || new Error('The sign-in was ended')) })
  try {
    if (key) { await w.call('account/login/start', { type: 'apiKey', apiKey: key }, 20e3); w.close(); return {} }
    const r = await w.call('account/login/start', { type: 'chatgptDeviceCode' }, 30e3), t = setTimeout(() => w.close(), 15 * 60e3); done.catch(() => {}).finally(() => { clearTimeout(t); w.close() })
    return { url: r.verificationUrl, code: r.userCode, done, stop: () => w.close() }
  } catch (e) { w.close(); throw e }
}
export async function logout(o) { const w = await connect(o); try { await w.call('account/logout', undefined, 15e3) } finally { w.close() } }

export async function open(o, on) {
  let turn = null, turnId = null, thread = null, error = null; const files = new Map(), shown = new Set()
  const mine = p => !p.threadId || p.threadId === thread
  const w = await connect(o, { asked, told, ended: e => { turn?.no(e || new Error('Codex stopped')); turn = null; on.ended(e) } })
  const settings = s => { const [approvalPolicy, sandbox] = MODES[s.mode] || MODES.default; return { approvalPolicy, sandbox } }
  function tools(i) {
    if (i.type === 'commandExecution') return [{ id: i.id, name: 'Bash', input: { command: command(i.command) } }]
    if (i.type === 'fileChange') return i.changes.map((c, n) => ({ id: `${i.id}#${n}`, ...(c.kind?.type === 'add' ? { name: 'Write', input: { file_path: c.path, content: c.diff } }
      : { name: 'Edit', input: { file_path: c.path, ...(c.kind?.type === 'delete' ? { description: 'Deletes the file' } : {}), edits: hunks(c.diff) } }) }))
    if (i.type === 'mcpToolCall') return [{ id: i.id, name: `mcp__${i.server}__${i.tool}`, input: i.arguments && typeof i.arguments === 'object' ? i.arguments : { arguments: i.arguments } }]
    if (i.type === 'dynamicToolCall') return [{ id: i.id, name: i.tool, input: i.arguments || {} }]
    if (i.type === 'webSearch') return [{ id: i.id, name: 'WebSearch', input: { query: i.query || '' } }]
    if (i.type === 'imageView') return [{ id: i.id, name: 'Read', input: { file_path: i.path } }]
    if (i.type === 'collabAgentToolCall') return [{ id: i.id, name: 'Agent', input: { description: i.prompt || i.tool } }]
    return []
  }
  const show = i => { const l = tools(i).filter(t => !shown.has(t.id)); for (const t of l) shown.add(t.id); if (l.length) on.items(l.map(t => ({ k: 'tool', ...t }))) }
  function done(i) {
    if (i.type === 'agentMessage' || i.type === 'plan') return on.settle('text', i.text)
    if (i.type === 'reasoning') return on.settle('think', [...(i.summary?.length ? i.summary : i.content || [])].join('\n\n'))
    if (i.type === 'contextCompaction') return on.items([{ k: 'note', text: 'Earlier messages were summarized' }])
    show(i); const bad = ['failed', 'declined'].includes(i.status)
    const text = i.type === 'commandExecution' ? (i.aggregatedOutput || '') + (i.exitCode ? `\nExit code ${i.exitCode}` : '') : i.type === 'mcpToolCall' ? i.error?.message || (i.result?.content || []).map(c => c.text ?? `[${c.type}]`).join('\n') : i.status === 'declined' ? 'Declined' : bad ? 'Failed' : ''
    if (tools(i).length) on.items(tools(i).map(t => ({ k: 'result', id: t.id, err: bad, text })))
  }
  function told(m, p) {
    if (!mine(p)) return
    if (m === 'item/agentMessage/delta' || m === 'item/plan/delta') on.delta('text', p.delta)
    else if (m === 'item/reasoning/summaryTextDelta' || m === 'item/reasoning/textDelta') on.delta('think', p.delta)
    else if (m === 'item/started') { if (p.item.type === 'fileChange') files.set(p.item.id, p.item); show(p.item) }
    else if (m === 'item/completed') done(p.item)
    else if (m === 'turn/started') turnId = p.turn.id
    else if (m === 'turn/plan/updated') on.items([{ k: 'tool', id: `plan-${p.turnId}-${Date.now()}`, name: 'TodoWrite', input: { todos: p.plan.map(s => ({ content: s.step, status: s.status === 'inProgress' ? 'in_progress' : s.status })) } }])
    else if (m === 'thread/tokenUsage/updated') { const u = p.tokenUsage; if (u.modelContextWindow) on.percent(100 * u.last.totalTokens / u.modelContextWindow) }
    else if (m === 'error') { if (!p.willRetry) error = p.error }
    else if (m === 'turn/completed') {
      if (turnId && p.turn.id !== turnId) return
      const e = p.turn.error || (p.turn.status === 'failed' ? error || { message: 'The turn failed' } : null), t = turn; turn = turnId = null
      t?.ok({ stopped: p.turn.status === 'interrupted', error: e ? [e.message, e.additionalDetails].filter(Boolean).join('\n') : '' })
    }
  }
  async function asked(m, p) {
    if (!mine(p)) throw new Error('Unknown thread')
    if (m === 'item/commandExecution/requestApproval') {
      const net = p.networkApprovalContext
      const r = await on.ask('Bash', { command: command(p.command) || (net ? `Connect to ${net.host}` : 'A command'), ...(p.reason ? { description: p.reason } : {}) }, { always: true })
      return { decision: r.allow ? r.always ? 'acceptForSession' : 'accept' : r.stopped ? 'cancel' : 'decline' }
    }
    if (m === 'item/fileChange/requestApproval') {
      const l = files.has(p.itemId) ? tools(files.get(p.itemId)) : [], one = l.length === 1 ? l[0] : null
      const r = await on.ask(one?.name || 'Edit', one?.input || { file_path: l.map(t => t.input.file_path).join('\n') || p.grantRoot || o.cwd, edits: l.flatMap(t => t.input.edits || [{ old_string: '', new_string: t.input.content || '' }]) }, { always: true, reason: p.reason })
      return { decision: r.allow ? r.always ? 'acceptForSession' : 'accept' : r.stopped ? 'cancel' : 'decline' }
    }
    if (m === 'item/permissions/requestApproval') {
      const r = await on.ask('More access', { ...(p.reason ? { description: p.reason } : {}), access: p.permissions }, { always: true })
      return { permissions: r.allow ? p.permissions : {}, scope: r.always ? 'session' : 'turn' }
    }
    if (m === 'item/tool/requestUserInput') {
      const r = await on.ask('AskUserQuestion', { questions: p.questions.map(q => ({ question: q.question, header: q.header, options: q.options || [] })) }, {})
      return { answers: Object.fromEntries(p.questions.map(q => [q.id, { answers: r.answers?.[q.question] ? [r.answers[q.question]] : [] }])) }
    }
    if (m === 'mcpServer/elicitation/request') return { action: 'decline', content: null }
    throw unknown(m)
  }
  let net = false
  try {
    net = await w.call('config/read', { includeLayers: false }, 15e3).then(r => r.config?.sandbox_workspace_write?.network_access === true, () => false)
    const s = settings(o), base = { cwd: o.cwd, model: o.model || null, approvalPolicy: s.approvalPolicy, sandbox: s.sandbox, developerInstructions: o.about || null }
    const r = o.remote ? await w.call('thread/resume', { threadId: o.remote, excludeTurns: true, ...base }, 60e3) : await w.call('thread/start', base, 60e3)
    thread = r.thread.id
  } catch (e) { w.close(); throw e }
  models(w).then(on.models).catch(() => {})
  return {
    remote: thread,
    prompt(text, images, s) {
      const p = settings(s), input = [...images.map(i => ({ type: 'image', url: `data:${i.type};base64,${i.data}` })), ...(text ? [{ type: 'text', text, text_elements: [] }] : [])]
      error = null
      return new Promise((ok, no) => {
        turn = { ok, no }
        w.call('turn/start', { threadId: thread, input, cwd: o.cwd, approvalPolicy: p.approvalPolicy, sandboxPolicy: policy(p.sandbox, o.cwd, net), model: s.model || null, effort: s.effort || null }).then(r => { if (turn) turnId = r.turn.id }, e => { turn = null; no(e) })
      })
    },
    async stop() { if (turnId) await w.call('turn/interrupt', { threadId: thread, turnId }, 10e3) },
    async mode() {},          // a new mode goes along with the next message
    async tune() {},
    close() { w.close() },
  }
}
