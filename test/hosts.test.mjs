// A site can point its own name at 127.0.0.1 (DNS rebinding). Its page then has a matching Origin and Host, so only the name gives it away.
import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { pocket } from './help.mjs'

const page = (port, headers) => new Promise((ok, no) => http.get({ host: '127.0.0.1', port, path: '/', headers }, r => { let s = ''; r.on('data', d => { s += d }).on('end', () => ok({ code: r.statusCode, text: s })) }).on('error', no))
const join = (p, name, headers = {}) => p.client(`ws://127.0.0.1:${p.port}/ws`, { origin: `http://${name}`, headers: { host: name, ...headers } })

test('without POCKET_HOSTS only this machine is let in', async t => {
  const p = await pocket(); t.after(() => p.stop())
  for (const name of ['127.0.0.1', 'localhost', '[::1]']) { const at = `${name}:${p.port}`; (await join(p, at)).ws.close(); assert.equal((await page(p.port, { host: at })).code, 200) }
  for (const name of [`evil.example:${p.port}`, 'evil.example', 'localhost.evil.example', '127.0.0.1.evil.example']) {
    await assert.rejects(join(p, name), /403/)
    const r = await page(p.port, { host: name }); assert.equal(r.code, 421); assert.match(r.text, /POCKET_HOSTS/)
  }
  await assert.rejects(join(p, 'evil.example', { host: `127.0.0.1:${p.port}` }), /403/)
})
test('POCKET_HOSTS adds names, also behind a proxy', async t => {
  const p = await pocket({ POCKET_HOSTS: 'Pocket.example.com, other.example:9000' }); t.after(() => p.stop())
  for (const name of ['pocket.example.com', 'other.example:9000']) { (await join(p, name)).ws.close(); assert.equal((await page(p.port, { host: name })).code, 200) }
  (await join(p, 'pocket.example.com', { host: 'inside:1', 'x-forwarded-host': 'pocket.example.com' })).ws.close()
  assert.equal((await page(p.port, { host: 'inside:1', 'x-forwarded-host': 'pocket.example.com' })).code, 200)
  await assert.rejects(join(p, 'evil.example'), /403/); assert.equal((await page(p.port, { host: 'evil.example' })).code, 421)
})
