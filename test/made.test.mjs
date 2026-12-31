// Chats that agents started are kept apart from your own, and never push yours out.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { pocket } from './help.mjs'

const uid = n => `11111111-2222-4333-8444-${String(n).padStart(12, '0')}`
let P; test.before(async () => { P = await pocket() }); test.after(() => P.stop())
const put = (n, rows, at) => { const d = path.join(P.home, '.claude/projects/x'), f = path.join(d, uid(n) + '.jsonl'); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(f, rows.map(r => JSON.stringify({ sessionId: uid(n), cwd: '/srv/shop', timestamp: '2026-12-31T10:00:00Z', ...r }) + '\n').join('')); fs.utimesSync(f, at, at) }
const said = (text = 'hello') => [{ type: 'user', uuid: uid(900), message: { role: 'user', content: text } }, { type: 'assistant', uuid: uid(901), message: { role: 'assistant', content: [{ type: 'text', text: 'hi' }] } }]
const from = (id, via, started) => ({ type: 'derived-from', v: 1, sessions: [{ type: 'claude_code_session', id: uid(id), via, started: uid(started) }] })
const command = [{ type: 'user', isMeta: true, message: { role: 'user', content: '<local-command-caveat>x</local-command-caveat>' } }, { type: 'user', uuid: uid(902), message: { role: 'user', content: '<command-name>/usage</command-name>' } }, { type: 'system', subtype: 'local_command', content: '<local-command-stdout>74%</local-command-stdout>' }]
const list = async c => { c.got.length = 0; c.tx({ t: 'list' }); for (;;) { const m = c.last('list'); if (m) return new Map(m.list.map(s => [s.id, s])); await new Promise(r => setTimeout(r, 25)) } }

test('who started a chat', async () => {
  put(1, said(), 1000); put(2, [from(1, 'subprocess', 2), ...said()], 2000); put(3, command, 3000)
  put(4, [from(4, 'compact', 4), ...said()], 4000); put(5, [from(1, 'subprocess', 2), ...said()], 5000); put(6, [...command, ...said()], 6000)
  const l = await list(await P.client())
  assert.equal(l.get(uid(1)).from, undefined); assert.equal(l.get(uid(2)).from, uid(1)); assert.equal(l.get(uid(3)).from, '')
  assert.equal(l.get(uid(4)).from, undefined)          // a chat that was compacted
  assert.equal(l.get(uid(5)).from, undefined)          // a fork of a chat that an agent started
  assert.equal(l.get(uid(6)).from, undefined)          // a command first, then a real chat
})
test('a chat you take out stays yours', async () => { const c = await P.client(); await c.rpc('keep', { id: uid(2) }); assert.equal((await list(c)).get(uid(2)).from, undefined) })
test('many of them do not push your chats out of the list', async () => {
  for (let i = 100; i < 300; i++) put(i, [from(1, 'subprocess', i), ...said()], 9000 + i)
  const l = await list(await P.client()); assert.ok(l.has(uid(1))); assert.equal([...l.values()].filter(s => s.from != null).length, 150)
})
