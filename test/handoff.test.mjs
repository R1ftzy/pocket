import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pocket, fakeLlama, wait } from './help.mjs'
import { makeHandoff, wrap, unwrap, lineOf } from '../handoff.mjs'

const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'pocket-hand-')), U = n => `00000000-0000-4000-8000-00000000000${n}`
test('the line of a reply is its first words, without markdown', () => {
  assert.equal(lineOf('```js\nx\n```\n\n## **Done.** See [the file](a.md)\nmore'), 'Done. See the file'); assert.equal(lineOf('- a `snake_case` name'), 'a snake_case name'); assert.equal(lineOf(''), '')
})
test('a long chat fits: the newest turns stay whole, earlier requests stay in short', async () => {
  const S = dir(), items = [{ k: 'user', text: 'FIRST WISH', at: 1 }]; for (let i = 0; i < 200; i++) items.push({ k: 'text', text: `reply ${i} ` + 'x'.repeat(900), at: 2 }, { k: 'user', text: `wish ${i}`, at: 2 })
  items.push({ k: 'tool', id: 'a', name: 'Edit', input: { file_path: '/w/good.js' } }, { k: 'result', id: 'a', text: 'ok' }, { k: 'tool', id: 'b', name: 'Edit', input: { file_path: '/w/bad.js' } }, { k: 'result', id: 'b', err: true, text: 'no' }, { k: 'text', text: 'LAST WORD', at: 3 })
  const h = await makeHandoff({ STATE: S, read: async () => items, info: async () => ({ customTitle: 'T', cwd: '/w' }), nameOf: () => 'Claude' }).make(U(1), U(2), { room: 12000 })
  assert.ok(h.text.length < 18000, String(h.text.length)); for (const x of ['FIRST WISH', 'LAST WORD', 'wish 199', '- /w/good.js']) assert.ok(h.text.includes(x), x); assert.ok(!h.text.includes('- /w/bad.js')); assert.equal(h.item.line, 'LAST WORD')
  const f = path.join(S, 'handoffs', U(2) + '.md'); assert.ok(fs.readFileSync(f, 'utf8').includes('reply 3 ')); assert.equal(fs.statSync(f).mode & 0o777, 0o600); fs.rmSync(S, { recursive: true })
})
test('a chat taken over twice brings all of it, but nothing said after the switch', async () => {
  const S = dir(), chats = { [U(1)]: [{ k: 'user', text: 'one', at: 1 }, { k: 'text', text: 'uno', at: 2 }, { k: 'user', text: 'LATER', at: 9 }], [U(2)]: [{ k: 'hand', from: U(1), name: 'Claude', next: 'Codex', at: 5 }, { k: 'user', text: 'two', at: 5 }, { k: 'text', text: 'dos', at: 6 }] }
  const H = makeHandoff({ STATE: S, read: async id => chats[id] || [], info: async () => ({}), nameOf: id => id === U(1) ? 'Claude' : 'Codex' }), { text } = await H.make(U(2), U(3))
  assert.match(text, /### User\none[^]*### Claude\nuno[^]*### User\ntwo[^]*### Codex\ndos/); assert.ok(!text.includes('LATER')); await assert.rejects(H.make(U(7), U(8)), /nothing/); fs.rmSync(S, { recursive: true })
})
test('for Claude Code the card is read back from the transcript', () => { const i = { k: 'hand', from: U(1), name: 'Codex', title: 'a </pocket-handoff>\nb' }; assert.deepEqual(unwrap(wrap({ item: i, text: 'x' })), i); assert.equal(unwrap('hello'), null) })

test('through the server', async t => {
  const L = await fakeLlama(), P = await pocket({ LLAMA_URL: L.url }), c = await P.client(); t.after(() => { L.close(); L.closeAllConnections() })
  const old = await c.say('remember the blue door', { agent: 'fake' }); await c.idle(); let id
  const jsonl = x => fs.readFileSync(path.join(P.home, 'state/agents', x + '.jsonl'), 'utf8')
  await t.test('the new agent gets the old chat, the page only a card and what you typed', async () => {
    const was = jsonl(old); id = await c.say('go on', { id: null, from: old, agent: 'llama' }); await c.idle(); assert.notEqual(id, old); assert.equal(jsonl(old), was)
    const sent = L.seen.at(-1).messages.at(-1).content; assert.match(sent, /remember the blue door[^]*Hello from default[^]*go on$/); const it = c.items(), h = it.find(i => i.k === 'hand')
    assert.equal(h.from, old); assert.equal(h.name, 'Fake'); assert.equal(h.next, 'llama.cpp'); assert.equal(h.line, 'Hello from default in s1'); assert.equal(it.find(i => i.k === 'user').text, 'go on')
    c.tx({ t: 'list' }); assert.equal((await wait(() => c.last('list')?.list.find(x => x.id === id))).title, 'go on')
  })
  await t.test('the second message does not bring it again, also after a restart of the agent', async () => {
    await c.say('next', { id }); await c.idle(); const m = L.seen.at(-1).messages; assert.equal(m.at(-1).content, 'next'); assert.equal(m.filter(x => x.role === 'user' && x.content.includes('blue door')).length, 1)
  })
  await t.test('the old chat goes on with its own agent', async () => { c.tx({ t: 'open', id: old }); await wait(() => c.last('open')?.id === old); await c.say('hello', { id: old }); await c.idle(); assert.equal(c.items().find(i => i.k === 'text').text, 'Hello from default in s1') })
  await t.test('a first message that failed is not the end of it: the next one brings the chat', async () => {
    const x = await c.say('go', { id: null, from: old, agent: 'out' }); await c.idle(); assert.equal(JSON.parse(fs.readFileSync(path.join(P.home, 'state/agents/index.json'))).chats[x].owes, true)
  })
  await t.test('a chat that is not there cannot be taken along', async () => { await assert.rejects(c.say('x', { id: null, from: U(9), agent: 'fake' })) })
  await t.test('after a restart of Pocket the model still knows it, and removing the chat removes the files', async () => {
    await P.stop(true); const Q = await pocket({ LLAMA_URL: L.url }, P.home), d = await Q.client(); t.after(() => Q.stop())
    await d.say('third', { id }); await d.idle(); const m = L.seen.at(-1).messages; assert.equal(m.at(-1).content, 'third'); assert.equal(m.filter(x => x.role === 'user' && x.content.includes('blue door')).length, 1)
    const f = path.join(P.home, 'state/handoffs', id + '.md'); assert.ok(fs.existsSync(f)); await d.rpc('remove', { id }); assert.ok(!fs.existsSync(f))
  })
})
