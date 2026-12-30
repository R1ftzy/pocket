import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { pocket, fakeLlama, wait } from './help.mjs'
import { hunks } from '../agents/wire.mjs'
const texts = c => c.items().filter(i => i.k === 'text').map(i => i.text), note = c => c.items().filter(i => i.k === 'note').map(i => i.text).join('\n')

test('a diff becomes old and new text', () => assert.deepEqual(hunks('--- a\n+++ b\n@@ -1,2 +1,2 @@\n same\n-one\n+two\n'), [{ old_string: 'same\none', new_string: 'same\ntwo' }]))

test('ACP agents', async t => {
  const P = await pocket(), c = await P.client(); t.after(() => P.stop())
  await t.test('are found, and Claude Code is reported missing', async () => { c.tx({ t: 'list' }); const m = await wait(() => c.got.findLast(x => x.t === 'agents' && x.agents.length > 2)); assert.equal(m.claude, false); assert.deepEqual(m.agents.map(a => a.id).sort(), ['codex', 'fake', 'llama', 'noplan', 'out']) })
  let id
  await t.test('answer, and the models are learned', async () => {
    id = await c.say('hello', { agent: 'fake' }); await c.idle(); assert.deepEqual(texts(c), ['Hello from default in s1']); assert.ok(c.items().some(i => i.k === 'think'))
    assert.deepEqual((await c.rpc('agents')).agents.find(a => a.id === 'fake').models.map(m => m.value), ['m1', 'm2'])
  })
  await t.test('ask before an edit; yes, always and no reach the agent', async () => {
    for (const [r, want] of [[{ allow: true }, 'yes'], [{ allow: true, always: true }, 'always'], [{ allow: false }, 'no']]) {
      await c.say('edit it', { id }); const a = await c.ask(); assert.equal(a.name, 'Edit'); assert.equal(a.input.edits[0].new_string, 'two'); c.tx({ t: 'answer', id, ask: a.id, ...r }); await c.idle(); assert.deepEqual(texts(c), [`Chose ${want}`])
    }
  })
  await t.test('Accept edits allows an edit but still asks for a command', async () => {
    c.tx({ t: 'mode', id, mode: 'acceptEdits' }); await c.say('edit it', { id }); await c.idle(); assert.deepEqual(texts(c), ['Chose yes'])
    await c.say('run it', { id }); const a = await c.ask(); assert.equal(a.input.command, 'ls -la'); c.tx({ t: 'answer', id, ask: a.id, allow: false }); await c.idle(); assert.deepEqual(texts(c), ['Chose no'])
  })
  await t.test('plan mode is set at the agent, and refused where there is none', async () => {
    c.tx({ t: 'mode', id, mode: 'plan' }); await c.say('hello', { id }); await c.idle(); assert.match(texts(c)[0], /from plan/)
    const x = await P.client(); await x.say('hello', { agent: 'noplan', mode: 'plan' }); await x.idle(); assert.match(note(x), /no plan mode/); assert.equal(texts(x).length, 0)
  })
  await t.test('stop ends the message, also while it waits for an answer', async () => {
    c.tx({ t: 'mode', id, mode: 'default' })
    await c.say('hang', { id }); await wait(() => c.got.some(m => m.t === 'delta')); c.tx({ t: 'stop', id }); await c.idle(); assert.match(note(c), /Stopped/)
    await c.say('run it', { id }); await c.ask(); c.tx({ t: 'stop', id }); await c.idle(); assert.ok(c.got.some(m => m.t === 'asked'))
  })
  await t.test('can be installed and signed in to from a terminal, with fixed commands only', async () => {
    c.tx({ t: 'list' }); assert.ok((await wait(() => c.last('agents')?.missing)).some(a => a.id === 'antigravity' && a.cmd)); const x = await c.rpc('termOpen', { cwd: P.work, agent: 'codex', what: 'login' }); assert.equal(x.title, 'Sign in'); await c.rpc('termClose', { id: x.id })
    await assert.rejects(c.rpc('termOpen', { cwd: P.work, agent: 'fake', what: 'install' }), /does not know/); await assert.rejects(c.rpc('termOpen', { cwd: P.work, agent: 'antigravity; id', what: 'install' }), /does not know/)
  })
  await t.test('say how to sign in', async () => { const x = await P.client(); await x.say('hello', { agent: 'out' }); await x.idle(); assert.match(note(x), /not signed in/) })
  await t.test('work with find, export, rename and archive, and refuse what only Claude Code can do', async () => {
    assert.ok((await c.rpc('find', { id, q: 'hello' })).length); assert.match((await c.rpc('export', { id })).text, /## Fake/); await assert.rejects(c.rpc('fork', { id }), /does not work in Fake chats/)
    c.tx({ t: 'rename', id, title: 'New name' }); await c.rpc('archive', { id, on: true }); c.tx({ t: 'list' }); const r = await wait(() => c.last('list')?.list.find(s => s.id === id && s.archived)); assert.equal(r.title, 'New name'); assert.equal(r.agent, 'fake')
  })
  await t.test('go on after a restart, without the old messages twice', async () => {
    await P.stop(true); const Q = await pocket({}, P.home); t.after(() => Q.stop()); const x = await Q.client(); x.tx({ t: 'open', id }); const o = await wait(() => x.last('open')); assert.equal(o.agent, 'fake'); assert.ok(o.items.length > 5)
    await x.say('hello', { id }); await x.idle(); assert.deepEqual(texts(x), ['Hello from default in s1']); await x.rpc('remove', { id }); assert.ok(!fs.existsSync(path.join(P.home, 'state/agents', id + '.jsonl')))
  })
})

test('Codex', async t => {
  const P = await pocket(), c = await P.client(); t.after(() => P.stop()); let id
  await t.test('answers, with the policy of the mode', async () => { for (const [mode, want] of [['default', 'untrusted workspaceWrite'], ['plan', 'on-request readOnly'], ['bypassPermissions', 'never dangerFullAccess']]) { id = await c.say('hi', { agent: 'codex', mode }); await c.idle(); assert.deepEqual(texts(c), ['Hello ' + want]) } })
  await t.test('asks about commands and edits', async () => {
    await c.say('run it', { id }); let a = await c.ask(); assert.equal(a.input.command, 'ls -la'); c.tx({ t: 'answer', id, ask: a.id, allow: true, always: true }); await c.idle(); assert.deepEqual(texts(c), ['Decision acceptForSession'])
    await c.say('edit it', { id }); a = await c.ask(); assert.deepEqual(a.input.edits, [{ old_string: 'one', new_string: 'two' }]); c.tx({ t: 'answer', id, ask: a.id, allow: false }); await c.idle(); assert.deepEqual(texts(c), ['Decision decline'])
  })
  await t.test('stops', async () => { await c.say('hang', { id }); await wait(() => c.got.some(m => m.t === 'delta')); c.tx({ t: 'stop', id }); await c.idle(); assert.match(note(c), /Stopped/) })
})

test('llama.cpp', async t => {
  const L = await fakeLlama(), P = await pocket({ LLAMA_URL: L.url }), c = await P.client(); t.after(async () => { L.closeAllConnections(); L.close(); await P.stop() })
  const use = (name, a, o) => c.say(`use ${name} ${JSON.stringify(a)}`, o); fs.writeFileSync(path.join(P.work, 'a.txt'), 'one\ntwo\n'); fs.writeFileSync(path.join(P.home, 'secret.txt'), 'SECRET'); fs.symlinkSync(P.home, path.join(P.work, 'out')); let id
  await t.test('reads in the folder without asking', async () => { id = await use('read_file', { path: 'a.txt' }, { agent: 'llama' }); await c.idle(); assert.match(texts(c).at(-1), /Got: one\ntwo/); assert.equal(c.last('state').percent, 50) })
  await t.test('asks before it reads outside, also through a link', async () => { for (const p of ['../secret.txt', 'out/secret.txt']) { await use('read_file', { path: p }, { id }); const a = await c.ask(); c.tx({ t: 'answer', id, ask: a.id, allow: false }); await c.idle(); assert.ok(!texts(c).join().includes('SECRET')) } })
  await t.test('asks before edits; Accept edits does not, except outside the folder', async () => {
    await use('edit_file', { path: 'a.txt', old_text: 'one', new_text: '$& 1' }, { id }); let a = await c.ask(); assert.equal(fs.readFileSync(path.join(P.work, 'a.txt'), 'utf8'), 'one\ntwo\n'); c.tx({ t: 'answer', id, ask: a.id, allow: true }); await c.idle(); assert.equal(fs.readFileSync(path.join(P.work, 'a.txt'), 'utf8'), '$& 1\ntwo\n')
    c.tx({ t: 'mode', id, mode: 'acceptEdits' }); await use('write_file', { path: 'd/b.txt', text: 'B' }, { id }); await c.idle(); assert.equal(fs.readFileSync(path.join(P.work, 'd/b.txt'), 'utf8'), 'B')
    await use('write_file', { path: 'out/evil.txt', text: 'B' }, { id }); a = await c.ask(); c.tx({ t: 'answer', id, ask: a.id, allow: false }); await c.idle(); assert.ok(!fs.existsSync(path.join(P.home, 'evil.txt')))
  })
  await t.test('asks before commands, and never runs one in read only', async () => {
    await use('run_command', { command: 'echo hi; exit 3' }, { id }); const a = await c.ask(); c.tx({ t: 'answer', id, ask: a.id, allow: true }); await c.idle(); assert.match(texts(c).at(-1), /hi\nExit code 3/)
    c.tx({ t: 'mode', id, mode: 'plan' }); await use('run_command', { command: 'touch no' }, { id }); await c.idle(); assert.ok(!fs.existsSync(path.join(P.work, 'no'))); assert.ok(!L.seen.at(-1).tools.some(x => x.function.name === 'run_command'))
  })
  await t.test('a mode picked just before a message counts for it', async () => {
    const both = async (mode, name, x) => { c.ws._socket.cork(); c.tx({ t: 'mode', id, mode }); const s = use(name, x, { id }); c.ws._socket.uncork(); await s; await c.idle() }
    await both('acceptEdits', 'write_file', { path: 'now.txt', text: 'B' }); assert.ok(fs.existsSync(path.join(P.work, 'now.txt')))
    await both('plan', 'write_file', { path: 'never.txt', text: 'B' }); assert.ok(!fs.existsSync(path.join(P.work, 'never.txt')))
  })
  await t.test('stops a reply and a command, and can go on', async () => {
    await c.say('hang', { id }); await wait(() => c.got.some(m => m.t === 'delta')); c.tx({ t: 'stop', id }); await c.idle(); assert.match(note(c), /Stopped/)
    c.tx({ t: 'mode', id, mode: 'bypassPermissions' }); await use('run_command', { command: 'sleep 60' }, { id }); await wait(() => c.items().some(i => i.k === 'tool')); c.tx({ t: 'stop', id }); await c.idle(); await c.say('again', { id }); await c.idle(); assert.deepEqual(texts(c), ['Got: again'])
  })
  await t.test('goes on without tools when the server has none', async () => { L.noTools = true; const x = await P.client(); await x.say('hello', { agent: 'llama' }); await x.idle(); assert.match(note(x), /--jinja/); assert.deepEqual(texts(x), ['Got: hello']) })
})

test('DeepSeek', async t => {
  const L = await fakeLlama(); L.key = 'sk-good'; let P = await pocket({ DEEPSEEK_URL: L.url }), c = await P.client(), id; t.after(async () => { L.closeAllConnections(); L.close(); await P.stop() })
  const f = path.join(P.home, 'state/agents.json'), saved = () => JSON.parse(fs.readFileSync(f, 'utf8'))
  await t.test('needs a key first', async () => { const r = await c.rpc('agents'); assert.ok(!r.agents.some(a => a.id === 'deepseek')); assert.equal(c.last('agents').missing.find(a => a.id === 'deepseek').needs, 'key'); await assert.rejects(c.rpc('probe', { agent: 'deepseek' }), /needs a key/) })
  await t.test('refuses a wrong key and does not keep it', async () => { await assert.rejects(c.rpc('deepseek', { key: 'sk-bad' }), /did not accept/); assert.equal(saved().deepseek, undefined) })
  await t.test('keeps a good key for you only, and never sends it to the page', async () => {
    const r = await c.rpc('deepseek', { key: ' sk-good ' }); assert.deepEqual(r.deepseek, { key: true, env: false }); assert.equal(saved().deepseek.key, 'sk-good'); assert.ok(saved().agents.length); assert.equal(fs.statSync(f).mode & 0o777, 0o600)
    const a = r.agents.find(a => a.id === 'deepseek') || (await c.rpc('agents')).agents.find(a => a.id === 'deepseek'); assert.deepEqual(a.models.map(m => m.name), ['Flash', 'V4 Pro']); assert.ok(!JSON.stringify(c.got).includes('sk-good'))
  })
  await t.test('sends the thoughts back, with a model and the effort', async () => {
    fs.writeFileSync(path.join(P.work, 'a.txt'), 'one'); id = await c.say('use read_file {"path":"a.txt"}', { agent: 'deepseek', effort: 'max' }); await c.idle(); await c.say('more', { id }); await c.idle(); assert.deepEqual(texts(c), ['Got: more'])
    const m = L.seen.at(-1); assert.equal(m.model, 'deepseek-flash'); assert.equal(m.reasoning_effort, 'max'); assert.ok(m.messages.some(x => x.reasoning_content === 'Hm.'))
  })
  await t.test('goes on after a restart', async () => { await P.stop(true); P = await pocket({ DEEPSEEK_URL: L.url }, P.home); c = await P.client(); await c.say('again', { id }); await c.idle(); assert.deepEqual(texts(c), ['Got: again']); assert.ok(L.seen.at(-1).messages.some(x => x.reasoning_content === 'Hm.')) })
  await t.test('can forget the key', async () => { await c.rpc('deepseek', { key: '' }); assert.equal(saved().deepseek, undefined); assert.ok(!(await c.rpc('agents')).agents.some(a => a.id === 'deepseek')) })
})
