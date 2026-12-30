// What the agents used, what it costs, and how full their plans are.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { pocket, wait } from './help.mjs'
import { price, others } from '../agents/used.mjs'
import { span } from '../agents/codex.mjs'

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`), dir = t => { const d = fs.mkdtempSync('/tmp/pocket-stats-'); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d }
const put = (f, l) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, l.map(x => JSON.stringify(x) + '\n').join('')) }, M = 1e6

test('prices', () => {
  const u = { in: 1e5, read: 1e5, out: 1e4 }; near(price('gpt-6.1-sol', u), .2 + .01 + .1); near(price('gpt-6.1-sol-2026-11-02', u), .31)
  near(price('gpt-6.1-sol', { in: 3e5, read: 0, out: 1e4 }), 3e5 * 4 / M + 1e4 * 15 / M)          // above 272,000 tokens
  const deep = { in: M, read: 0, out: M }; near(price('deepseek-flash', deep, Date.UTC(2026, 11, 30, 12)), .75); near(price('deepseek-flash', deep, Date.UTC(2026, 11, 30, 2)), 1.5); near(price('deepseek-flash', deep, Date.UTC(2026, 11, 27, 2)), .75)          // a Wednesday, and a Sunday
  assert.equal(price('something-new', u), null)
})

test('the windows of a plan', () => assert.deepEqual([300, 10080, 43200, 1440, 0].map(m => [span(m).kind, span(m).name]), [['h5', '5 hours'], ['week', 'Weekly'], ['month', 'Monthly'], ['d1', 'Daily'], ['other', 'Limit']]))

test('reads what Codex, opencode and Pocket wrote down', async t => {
  const d = dir(t), was = { ...process.env }; Object.assign(process.env, { CODEX_HOME: path.join(d, 'codex'), XDG_DATA_HOME: path.join(d, 'data') }); t.after(() => { for (const k of ['CODEX_HOME', 'XDG_DATA_HOME']) k in was ? process.env[k] = was[k] : delete process.env[k] })
  const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', roll = id => path.join(d, `codex/sessions/2026/12/30/rollout-2026-12-30T10-00-00-${id}.jsonl`), at = s => `2026-12-30T10:00:${s}.000Z`
  const total = (s, i, r, o) => ({ timestamp: at(s), type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: i, cached_input_tokens: r, output_tokens: o, total_tokens: i + o } } } })
  const first = [{ timestamp: at('00'), type: 'session_meta', payload: { cwd: '/home/me/shop' } }, { timestamp: at('01'), type: 'turn_context', payload: { model: 'gpt-6.1-sol' } }, total('02', 1000, 400, 100), total('03', 1000, 400, 100), total('09', 2500, 1400, 200)]
  put(roll(A), first); put(roll(B), [...first, total('30', 3000, 1400, 300)]); put(path.join(d, 'state/agents/used.jsonl'), [{ t: 5, agent: 'goose', chat: 'g1', model: 'm', cost: .5, in: 10, out: 5, read: 1 }, { t: 6, agent: 'opencode', chat: 'x', model: 'm', cost: 9, in: 9, out: 9, read: 9 }])
  put(path.join(d, 'state/agents/index.json'), [{ chats: { mine: { remote: A } } }])
  fs.mkdirSync(path.join(d, 'data/opencode'), { recursive: true }); const db = new (await import('node:sqlite')).DatabaseSync(path.join(d, 'data/opencode/opencode.db')); db.exec('CREATE TABLE session(id, parent_id, title); CREATE TABLE message(session_id, time_created, data)')
  db.exec("INSERT INTO session VALUES ('s1', null, 'Main'), ('s2', 's1', 'Helper')"); const say = db.prepare('INSERT INTO message VALUES (?, ?, ?)'), msg = (cost, input) => JSON.stringify({ role: 'assistant', modelID: 'big', cost, tokens: { input, output: 2, reasoning: 3, cache: { read: 7, write: 1 } } }); say.run('s1', 100, msg(.1, 20)); say.run('s2', 200, msg(.2, 40)); say.run('s1', 50, JSON.stringify({ role: 'user' })); db.close()
  const read = async old => { const l = [], n = new Map(); const keep = await others(path.join(d, 'state'), old, (...r) => l.push(r), (c, x) => n.set(c, x)); return { l, n, keep } }, r = await read(), by = k => r.l.filter(x => x[0] === k)
  // Codex repeats its running total, and a copied chat repeats the first one: each answer counts once.
  assert.deepEqual(by('codex').map(x => [x[1], x[3], ...x.slice(5)]), [['mine', 'gpt-6.1-sol', 600, 100, 400], ['mine', 'gpt-6.1-sol', 500, 100, 1000], [B, 'gpt-6.1-sol', 500, 100, 0]]); near(by('codex')[0][4], price('gpt-6.1-sol', { in: 600, read: 400, out: 100 })); assert.equal(r.n.get(B), 'Codex in shop'); assert.ok(!r.n.has(A))
  // What a helper used belongs to its chat; what Pocket noted for opencode is not counted a second time.
  assert.deepEqual(by('opencode').map(x => x.slice(1)), [['s1', 100, 'big', .1, 21, 5, 7], ['s1', 200, 'big', .2, 41, 5, 7]]); assert.deepEqual(by('goose'), [['goose', 'g1', 5, 'm', .5, 10, 5, 1]])
  // The second time only what is new in a file is read, with the same outcome.
  fs.appendFileSync(roll(B), JSON.stringify(total('40', 3100, 1400, 300)) + '\n'); const r2 = await read(JSON.parse(JSON.stringify(r.keep))); assert.deepEqual(r2.l.filter(x => x[0] === 'codex').length, 4); assert.equal(r2.l.filter(x => x[0] === 'codex').at(-1)[5], 100)
})

test('the page gets the numbers, the limits, and who changed the model', async t => {
  const P = await pocket(), c = await P.client(); t.after(() => P.stop()); const now = Date.now()
  await t.test('stats by day, agent and model', async () => {
    put(path.join(P.home, 'state/agents/used.jsonl'), [{ t: now, agent: 'goose', chat: 'g1', model: 'm', cost: .5, in: 10, out: 5, read: 1 }, { t: now, agent: 'llama', chat: 'l1', model: '/x/tiny.gguf', cost: 0, in: 3, out: 4, read: 0 }, { t: now, agent: 'fake', chat: 'f1', model: 'new', cost: null, in: 1, out: 1, read: 0 }])
    const r = await c.rpc('stats'); assert.deepEqual(r.days[r.today].goose, { m: [.5, 16] }); assert.deepEqual(r.agents.llama, { cost: 0, tokens: 7 }); assert.equal(r.chats.g1.agent, 'goose'); assert.equal(r.chats.g1.hour, .5); assert.deepEqual(r.unknown, { fake: ['new'] }); assert.equal(r.names.goose, 'Goose')
  })
  await t.test('limits of every agent that tells them', async () => assert.deepEqual((await c.rpc('limits', { cwd: P.work })).limits, [{ agent: 'codex', kind: 'h5', name: '5 hours', percent: 12, resets: 2e12 }]))
  await t.test('a change of the model says whose it is, for every page that is open', async () => {
    const id = await c.say('hi', { agent: 'fake' }); await c.idle(); const two = await P.client(); two.tx({ t: 'open', id }); await wait(() => two.last('open')); for (const [n, x] of [['a', 'fast'], ['b', 'deep']]) c.tx({ t: 'tune', id, by: n, model: x })
    for (const p of [c, two]) { await wait(() => p.last('state')?.by === 'b'); assert.equal(p.last('state').model, 'deep') }
  })
})
