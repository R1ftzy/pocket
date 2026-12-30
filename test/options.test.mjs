// The page of an agent: accounts, providers, keys and options.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { pocket, FAKES } from './help.mjs'

const PATHS = `${path.join(FAKES, 'serve')}:${FAKES}:${path.dirname(process.execPath)}:/usr/bin:/bin`, texts = c => c.items().filter(i => i.k === 'text').map(i => i.text)
const read = f => JSON.parse(fs.readFileSync(f, 'utf8')), no = (p, re) => assert.rejects(p, re)

test('opencode providers', async t => {
  const P = await pocket({ PATH: PATHS }), c = await P.client(); t.after(() => P.stop()); const page = () => c.rpc('agentPage', { agent: 'opencode' }), auth = path.join(P.home, '.local/share/opencode/auth.json'), conf = path.join(P.home, 'opencode-conf.json')
  await t.test('shows what is connected and what can be', async () => { const r = await page(); assert.deepEqual(r.on.map(p => p.id), ['free']); assert.deepEqual(r.all.map(p => [p.id, p.n, p.ways.map(w => w.type)]), [['acme', 1, ['oauth', 'api']]]) })
  await t.test('a key connects a provider, and its models can be chosen', async () => {
    await no(c.rpc('provider', { op: 'key', id: 'acme', key: ' ' }), /key/); await no(c.rpc('provider', { op: 'key', id: '../config', key: 'k' }), /Bad provider/)
    await c.rpc('provider', { op: 'key', id: 'acme', key: 'sk-1', extra: { accountId: '7' } }); assert.deepEqual(read(auth).acme, { type: 'api', key: 'sk-1', metadata: { accountId: '7' } })
    const r = await page(); assert.deepEqual(r.on.map(p => [p.id, p.off]), [['free', ''], ['acme', 'key']]); assert.ok(!JSON.stringify(r).includes('sk-1'))
    const m = (await c.rpc('agents')).agents.find(a => a.id === 'opencode').models; assert.deepEqual(m.map(x => [x.value, x.efforts]), [['free/a', []], ['acme/big', ['low', 'high']]])
    await c.rpc('provider', { op: 'off', id: 'acme' }); assert.deepEqual((await page()).on.map(p => p.id), ['free'])
  })
  await t.test('signs in with a code', async () => { const s = await c.rpc('provider', { op: 'start', id: 'acme', method: 0 }); assert.equal(s.method, 'code'); await no(c.rpc('provider', { op: 'finish', id: 'acme', method: 0, code: 'bad' }), /Wrong code/); await c.rpc('provider', { op: 'finish', id: 'acme', method: 0, code: 'good' }); assert.ok((await page()).on.some(p => p.id === 'acme')) })
  await t.test('changes settings, but never your own rules', async () => {
    const set = (key, value) => c.rpc('agentSet', { agent: 'opencode', key, value }); await set('permission.bash', 'ask'); assert.equal(read(conf).permission.bash, 'ask'); await no(set('plugin', ['x']), /Unknown/); await no(set('permission.bash', 'maybe'), /Unknown/)
    fs.writeFileSync(conf, JSON.stringify({ permission: { bash: { 'git *': 'allow' } } })); assert.equal((await page()).settings.find(s => s.key === 'permission.bash').odd, true); await no(set('permission.bash', 'allow'), /rules of your own/)
    fs.writeFileSync(conf, JSON.stringify({ permission: 'ask' })); assert.equal((await page()).settings.find(s => s.key === 'permission.edit').value, 'ask'); await set('permission.edit', 'allow'); assert.deepEqual(read(conf).permission, { '*': 'ask', edit: 'allow' })
  })
  await t.test('adds a server of your own', async () => { await c.rpc('provider', { op: 'own', name: 'My Box', url: '127.0.0.1:9/v1', models: 'one, two' }); const p = read(conf).provider['my-box']; assert.equal(p.options.baseURL, 'http://127.0.0.1:9/v1'); assert.deepEqual(Object.keys(p.models), ['one', 'two']); await no(c.rpc('provider', { op: 'own', name: 'Acme', url: '127.0.0.1:9', models: 'x' }), /already/) })
})

test('Codex account and settings', async t => {
  const wrote = path.join(fs.mkdtempSync('/tmp/pocket-wrote-'), 'w'), P = await pocket({ WROTE: wrote }), c = await P.client(); t.after(() => { fs.rmSync(path.dirname(wrote), { recursive: true }); return P.stop() })
  await t.test('shows the account, the limits and what is set', async () => { const r = await c.rpc('agentPage', { agent: 'codex' }); assert.deepEqual(r.account, { name: 'a@b.c', plan: 'plus' }); assert.deepEqual(r.limits, [{ kind: 'h5', name: '5 hours', percent: 12, resets: 2e12 }]); assert.equal(r.settings.find(s => s.key === 'web_search').value, 'live'); assert.equal(r.settings.find(s => s.key === 'model_verbosity').value, 'medium') })
  await t.test('writes only settings it knows', async () => { await c.rpc('agentSet', { agent: 'codex', key: 'web_search', value: 'disabled' }); assert.deepEqual(JSON.parse(fs.readFileSync(wrote, 'utf8')), { keyPath: 'web_search', value: 'disabled', mergeStrategy: 'replace' }); await no(c.rpc('agentSet', { agent: 'codex', key: 'approval_policy', value: 'never' }), /Unknown/) })
  await t.test('signs in with a code', async () => { const s = await c.rpc('agentLogin', { agent: 'codex' }); assert.deepEqual(s, { url: 'https://example.com/device', code: 'ABCD-1234' }); await c.rpc('agentWait') })
})

test('options and keys of the others', async t => {
  const home = fs.mkdtempSync('/tmp/pocket-test-'); fs.mkdirSync(path.join(home, 'state')); fs.writeFileSync(path.join(home, 'state/agents.json'), JSON.stringify({ agents: [{ id: 'opts', name: 'Opts', command: path.join(FAKES, 'acp-agent.mjs'), env: { OPTS: '1' }, ask: 'approve' }] }))
  fs.mkdirSync(path.join(home, '.local/bin'), { recursive: true }); fs.symlinkSync(path.join(FAKES, 'acp-agent.mjs'), path.join(home, '.local/bin/cursor-agent'))
  const P = await pocket({}, home), c = await P.client(); t.after(() => P.stop()); let id
  await t.test('knows the options before the first chat', async () => { const r = await c.rpc('agentPage', { agent: 'opts' }); assert.deepEqual(r.options.map(o => [o.key, o.value, o.choices?.map(x => x[0])]), [['mode', 'approve', ['auto', 'approve', 'wild']], ['web', false, undefined]]) })
  await t.test('Ask first asks, also when the agent starts in a mode that does not', async () => { id = await c.say('hi', { agent: 'opts' }); await c.idle(); assert.match(texts(c).join(''), /from approve in s1 web false/) })
  await t.test('a new choice counts from the next message, and stays', async () => {
    await no(c.rpc('agentSet', { agent: 'opts', key: 'mode', value: 'nothing' }), /Unknown/); await c.rpc('agentSet', { agent: 'opts', key: 'mode', value: 'wild' }); await c.rpc('agentSet', { agent: 'opts', key: 'web', value: true })
    await c.say('hi', { id }); await c.idle(); assert.match(texts(c).join(''), /from wild in s1 web true/);
    c.tx({ t: 'mode', id, mode: 'plan' }); await c.say('hi', { id }); await c.idle(); assert.match(texts(c).join(''), /from plan/); c.tx({ t: 'mode', id, mode: 'default' }); await c.say('hi', { id }); await c.idle(); assert.match(texts(c).join(''), /from wild/)
    await c.say('hi', { agent: 'opts' }); await c.idle(); assert.match(texts(c).join(''), /from wild in s1 web true/)
  })
  await t.test('keeps a key, never tells it, and can forget it', async () => {
    const f = path.join(home, 'state/agents.json'); await c.rpc('agentKeys', { agent: 'cursor', values: { CURSOR_API_KEY: 'secret-1', LD_PRELOAD: '/x.so' } }); assert.deepEqual(read(f).env, { cursor: { CURSOR_API_KEY: 'secret-1' } }); assert.equal(fs.statSync(f).mode & 0o777, 0o600)
    const r = await c.rpc('agentPage', { agent: 'cursor' }); assert.equal(r.keys[0].has, true); assert.ok(!JSON.stringify(r).includes('secret-1')); await c.rpc('agentKeys', { agent: 'cursor', values: { CURSOR_API_KEY: null } }); assert.deepEqual(read(f).env, {})
  })
})
