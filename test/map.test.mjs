// The Agents map: what runs, who started whom, and what each one does now.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { lastStep, parentOf } from '../map.mjs'
import { pocket } from './help.mjs'

const call = (name, input, id = 't1') => JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] } }) + '\n'
const ID = '11111111-2222-4333-8444-555555555555'
let P; test.before(async () => { P = await pocket() }); test.after(() => P.stop())
// A chat that is open in another program: this test is that program.
function outside(status, subs = {}) {
  const c = path.join(P.home, '.claude'), dir = path.join(c, 'projects/x', ID, 'subagents'); fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync(path.join(c, 'sessions'), { recursive: true })
  fs.writeFileSync(path.join(c, 'sessions', process.pid + '.json'), JSON.stringify({ pid: process.pid, sessionId: ID, status, entrypoint: 'cli' }))
  fs.writeFileSync(path.join(c, 'projects/x', ID + '.jsonl'), call('Edit', { file_path: '/a/b.css', new_string: 'secret text' }))
  for (const [id, [meta, text]] of Object.entries(subs)) { fs.writeFileSync(path.join(dir, `agent-${id}.meta.json`), JSON.stringify(meta)); fs.writeFileSync(path.join(dir, `agent-${id}.jsonl`), text) }
}
test('Nothing runs: the map is empty', async () => { assert.deepEqual(await (await P.client()).rpc('map'), []) })
test('A chat, its agent and the agent of that agent, each under the one that started it', async () => {
  outside('busy', { one: [{ agentType: 'Explore', description: 'First', toolUseId: 'c1', spawnDepth: 1 }, call('Agent', { description: 'Second' }, 'c2')], two: [{ agentType: 'Explore', description: 'Second', toolUseId: 'c2', spawnDepth: 2 }, call('Read', { file_path: '/a/x.md' })], old: [{ agentType: 'Explore', description: 'Over', toolUseId: 'c0', spawnDepth: 1, finished: true }, call('Read', {})] })
  const [m, ...more] = await (await P.client()).rpc('map'); assert.equal(more.length, 0); assert.equal(m.id, ID); assert.equal(m.busy, true); assert.equal(m.live, false)
  assert.deepEqual(m.step, { name: 'Edit', input: { file_path: '/a/b.css' } })          // only what the map shows
  const by = Object.fromEntries(m.subs.map(s => [s.id, s])); assert.deepEqual(Object.keys(by).sort(), ['one', 'two']); assert.equal(by.one.parent, null); assert.equal(by.two.parent, 'one'); assert.equal(by.two.step.name, 'Read')
})
test('A chat that is idle, with no agents at work, is not on the map', async () => {
  outside('idle'); fs.rmSync(path.join(P.home, '.claude/projects/x', ID, 'subagents'), { recursive: true }); assert.deepEqual(await (await P.client()).rpc('map'), [])
})
test('The last step comes from the end of a long transcript, also when a line is cut or broken', () => {
  const f = path.join(P.home, 'long.jsonl'); fs.writeFileSync(f, call('Read', { file_path: 'x'.repeat(200e3) }) + call('Bash', { command: 'npm test', description: 'Run the tests' }) + JSON.stringify({ type: 'user', message: { content: 'ok' } }) + '\n{"type":"assistant","mess')
  assert.deepEqual(lastStep(f), { name: 'Bash', input: { description: 'Run the tests', command: 'npm test' } }); assert.equal(lastStep(f + 'no'), null); assert.equal(parentOf(P.home, { id: 'a', tool: 'zz' }, [{ id: 'b' }]), null)
})
