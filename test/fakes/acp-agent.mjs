#!/usr/bin/env node
// A stand-in for an agent that speaks ACP. What it does depends on the words in the message.
import rl from 'node:readline'
const send = m => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n'), waits = new Map(); let n = 100, mode = 'default', cancel = null
const ask = (method, params) => new Promise(r => { waits.set(++n, r); send({ id: n, method, params }) })
const up = (sessionId, update) => send({ method: 'session/update', params: { sessionId, update } })
const modes = () => ({ currentModeId: mode, availableModes: [{ id: 'default', name: 'Default' }, ...(process.env.NO_PLAN ? [] : [{ id: 'plan', name: 'Plan' }])] })
const opts = [{ id: 'mode', name: 'Mode', category: 'mode', type: 'select', currentValue: 'auto', options: [{ value: 'auto', name: 'Auto' }, { value: 'approve', name: 'Approve' }, { value: 'wild', name: 'Wild' }, { value: 'plan', name: 'Plan' }] }, { id: 'web', name: 'Web', type: 'boolean', currentValue: false }, { id: 'model', name: 'Model', category: 'model', type: 'select', currentValue: 'm1', options: [{ value: 'm1', name: 'One' }] }]
const options = [{ type: 'allow_once', kind: 'allow_once', optionId: 'yes', name: 'Yes' }, { kind: 'allow_always', optionId: 'always', name: 'Always' }, { kind: 'reject_once', optionId: 'no', name: 'No' }]
async function prompt({ sessionId: s, prompt }) {
  const t = prompt.map(p => p.text || '').join(' '), text = x => up(s, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: x } })
  if (t.includes('hang')) { text('Working on it'); return new Promise(r => { cancel = () => r({ stopReason: 'cancelled' }) }) }
  up(s, { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'Let me think.' } })
  if (t.includes('edit')) {
    const c = { toolCallId: 'e1', kind: 'edit', title: 'Edit a.txt', status: 'pending', content: [{ type: 'diff', path: '/x/a.txt', oldText: 'one', newText: 'two' }] }
    up(s, { sessionUpdate: 'tool_call', ...c }); const r = await ask('session/request_permission', { sessionId: s, toolCall: c, options })
    up(s, { sessionUpdate: 'tool_call_update', toolCallId: 'e1', status: r.outcome.optionId === 'no' ? 'failed' : 'completed' }); text(`Chose ${r.outcome.optionId || r.outcome.outcome}`)
  } else if (t.includes('run')) {
    const c = { toolCallId: 'r1', kind: 'execute', title: 'ls -la', rawInput: { command: 'ls -la' }, status: 'pending' }
    const r = await ask('session/request_permission', { sessionId: s, toolCall: c, options }); up(s, { sessionUpdate: 'tool_call_update', toolCallId: 'r1', status: 'completed', content: [{ type: 'content', content: { type: 'text', text: 'total 0' } }] }); text(`Chose ${r.outcome.optionId || r.outcome.outcome}`)
  } else { text('Hello '); text(`from ${mode} in ${s}`); if (process.env.OPTS) text(` web ${opts[1].currentValue}`) }
  return { stopReason: 'end_turn' }
}
const on = {
  initialize: () => ({ protocolVersion: 1, agentCapabilities: { loadSession: true, promptCapabilities: { image: true } }, authMethods: [] }),
  'session/new': () => { if (process.env.SIGNED_OUT) throw { code: -32000, message: 'Authentication required' }; if (process.env.OPTS) { mode = 'auto'; return { sessionId: 's1', configOptions: opts } } return { sessionId: 's1', modes: modes(), models: { currentModelId: 'm1', availableModels: [{ modelId: 'm1', name: 'One' }, { modelId: 'm2', name: 'Two' }] } } },
  'session/load': ({ sessionId }) => { up(sessionId, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'OLD MESSAGE AGAIN' } }); return { modes: modes() } },
  'session/set_config_option': p => { const o = opts.find(x => x.id === p.configId); if (!o) throw { code: -32602, message: 'No such option' }; o.currentValue = p.value; if (o.category === 'mode') mode = p.value; return { configOptions: opts } },
  'session/set_mode': p => { mode = p.modeId; return {} }, 'session/set_model': () => ({}), 'session/prompt': prompt,
}
rl.createInterface({ input: process.stdin }).on('line', async l => {
  const m = JSON.parse(l); if (!m.method) { waits.get(m.id)?.(m.result); return } if (m.method === 'session/cancel') return cancel?.()
  try { if (!on[m.method]) throw { code: -32601, message: 'No such method' }; send({ id: m.id, result: await on[m.method](m.params) }) } catch (e) { send({ id: m.id, error: { code: e.code || -1, message: e.message } }) }
})
