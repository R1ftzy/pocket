import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { pocket, wait } from './help.mjs'
const HOST = 'quiet-test-name.trycloudflare.com'
const go = (port, p, { method = 'GET', body, ...headers } = {}) => new Promise((ok, no) => { const r = http.request({ host: '127.0.0.1', port, path: p, method, headers: { host: HOST, ...headers } }, async x => { let s = ''; for await (const b of x) s += b; ok({ code: x.statusCode, body: s, head: x.headers }) }); r.on('error', no); r.end(body) })

test('the gate', async t => {
  const P = await pocket(), c = await P.client(), at = (p, o) => go(P.gate, p, o), pair = (code, o = {}) => at('/pair', { method: 'POST', origin: 'https://' + HOST, body: JSON.stringify({ code, name: 'Phone' }), ...o }); t.after(() => P.stop()); let cookie, id
  await t.test('is closed until a tunnel is on', async () => { await assert.rejects(at('/')); await assert.rejects(c.rpc('pair'), /tunnel/) })
  await t.test('opens with the tunnel', async () => { const g = await c.rpc('tunnel', { kind: 'cloudflare' }); assert.equal(g.url, 'https://' + HOST); assert.ok(g.up) })
  await t.test('shows a stranger only the pairing page', async () => {
    const r = await at('/'); assert.match(r.body, /Pair this device/); for (const p of ['/app.js', '/term.html', '/dl/x', '/gfont.css?x', '/ws']) assert.equal((await at(p)).code, 401, p)
    assert.equal((await at('/', { host: 'evil.example' })).code, 421); assert.equal((await at('/app.js', { 'x-forwarded-host': '127.0.0.1' })).code, 401)
    for (const p of ['/ws', '/tty/x']) await assert.rejects(P.client(`ws://127.0.0.1:${P.gate}${p}`, { origin: 'https://' + HOST, headers: { host: HOST } }), /401/)
  })
  await t.test('takes a code once, from its own page only', async () => {
    const o = await c.rpc('pair'), code = new URL(o.url).hash.slice(1); assert.match(o.svg, /^<svg/)
    assert.equal((await pair(code, { origin: 'https://evil.example' })).code, 403); assert.equal((await pair('AAAA-AAAA-AAAA')).code, 403)
    const r = await pair(o.code.toLowerCase()); assert.equal(r.code, 200); const s = r.head['set-cookie'][0]; for (const x of ['HttpOnly', 'Secure', 'SameSite=Lax', '__Host-']) assert.ok(s.includes(x)); cookie = s.split(';')[0]; assert.equal((await pair(code)).code, 403)
    const f = path.join(P.home, 'state/gate.json'); assert.ok(!fs.readFileSync(f, 'utf8').includes(cookie.split('=')[1])); assert.equal(fs.statSync(f).mode & 0o77, 0)
  })
  const wsAt = origin => P.client(`ws://127.0.0.1:${P.gate}/ws`, { origin, headers: { host: HOST, cookie } })
  await t.test('lets the paired device in, but no other site in its browser', async () => {
    assert.equal((await at('/app.js', { cookie })).code, 200); assert.equal((await at('/up/x', { method: 'PUT', cookie, origin: 'https://evil.example' })).code, 403); await assert.rejects(wsAt('https://evil.example'), /401/)
    const d = await wsAt('https://' + HOST), g = await d.rpc('gate'); assert.equal(g.devices.length, 1); assert.ok(g.devices[0].on); id = g.devices[0].id
  })
  await t.test('throws a removed device out at once', async () => { const d = await wsAt('https://' + HOST); let shut = false; d.ws.on('close', () => { shut = true }); await c.rpc('unpair', { device: id }); await wait(() => shut); assert.equal((await at('/app.js', { cookie })).code, 401); await assert.rejects(wsAt('https://' + HOST), /401/) })
  await t.test('slows down wrong codes', async () => { let last; for (let i = 0; i < 25; i++) last = await pair('BBBBBBBBBBB' + i); assert.equal(last.code, 429) })
  await t.test('closes with the tunnel', async () => { await c.rpc('tunnel', { kind: 'off' }); await assert.rejects(at('/')) })
  await t.test('takes your own proxy, and refuses bad names', async () => { await assert.rejects(c.rpc('tunnel', { kind: 'own', name: 'a b' }), /name/); assert.equal((await c.rpc('tunnel', { kind: 'own', name: 'https://Pocket.example.com/' })).url, 'https://pocket.example.com') })
})
