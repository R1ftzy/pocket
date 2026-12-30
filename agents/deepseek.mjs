// DeepSeek has no program of its own, only a chat API. So it gets the same agent as llama.cpp: the tools run here, and Pocket asks you first.
// What you write, and the files it reads, go to DeepSeek's servers.
import * as llama from './llama.mjs'
import { price } from './used.mjs'

export const URL0 = 'https://api.deepseek.com'
export const modes = llama.modes
const NAMES = { flash: ['Flash', 'Fast, and it can see pictures'], 'v4-pro': ['V4 Pro', 'The strongest one, text only'] }
const api = {
  name: 'DeepSeek', chat: '/chat/completions', list: '/models', size: 1e6, mind: true, pick: true, cost: price,
  model(id, i) { const k = id.replace(/^deepseek-/, ''), n = NAMES[k]; return { value: id, name: n?.[0] || k.split('-').map(w => w[0]?.toUpperCase() + w.slice(1)).join(' '), description: n?.[1] || 'In DeepSeek’s cloud', efforts: ['low', 'high', 'max'], def: !i } },
  errors: { 401: 'DeepSeek did not accept the key. Give it another one in Settings, Agents.', 402: 'There is no credit left on your DeepSeek account.', 429: 'DeepSeek gets too many messages from this key. Wait a moment and send it again.' },
  down: (o, e) => e.cause ? `DeepSeek could not be reached: ${e.cause.code || e.message}` : e.message,
}
export const probe = (o, ms = 8000) => llama.probe({ ...o, api }, ms)
export const open = (o, on) => llama.open({ ...o, api }, on)
