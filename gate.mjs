// The way in from outside: a second port that only paired devices get through, and the tunnel that leads to it.
// Pocket's own port has no sign-in, so a tunnel must never point at it. Everything that comes in here needs the
// cookie of a paired device; a device gets one with a code that works once, for five minutes.
import http from 'node:http'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { createHash, randomBytes, randomInt } from 'node:crypto'
import { spawn, execFile } from 'node:child_process'
import qrcode from 'qrcode-generator'
import { which } from './agents/index.mjs'
import * as push from './push.mjs'

const LETTERS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ', COOKIE = '__Host-pocket', CODE_MS = 5 * 60e3, AWAY_MS = 90 * 864e5
const hash = s => createHash('sha256').update(s).digest('hex')
export const tidy = c => String(c || '').toUpperCase().replace(/[^0-9A-Z]/g, '')
const run = (cmd, args) => new Promise((ok, no) => execFile(cmd, args, { timeout: 20e3 }, (e, out, err) => e ? no(new Error((err || e.message).trim().split('\n').slice(-3).join('\n'))) : ok(out)))
export function qr(text) { const q = qrcode(0, 'M'); q.addData(text); q.make(); const n = q.getModuleCount(); return Array.from({ length: n }, (_, y) => Array.from({ length: n }, (_, x) => q.isDark(y, x))) }
function svg(rows) {
  const n = rows.length + 8; let d = ''; rows.forEach((r, y) => r.forEach((on, x) => { if (on) d += `M${x + 4} ${y + 4}h1v1h-1z` }))
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${n}v${n}H0z"/><path fill="#000" d="${d}"/></svg>`
}
// The program from Cloudflare's own releases, kept with Pocket's data. Its checksum must match the one GitHub lists.
export async function getCloudflared(STATE) {
  const cpu = { x64: 'amd64', arm64: 'arm64', arm: 'arm' }[process.arch]; if (process.platform !== 'linux' || !cpu) throw new Error('Install cloudflared first (on a Mac: brew install cloudflared)')
  const head = { 'user-agent': 'pocket', accept: 'application/vnd.github+json' }, r = await fetch('https://api.github.com/repos/cloudflare/cloudflared/releases/latest', { headers: head, signal: AbortSignal.timeout(20e3) }); if (!r.ok) throw new Error(`GitHub answered ${r.status}`)
  const a = (await r.json()).assets?.find(x => x.name === `cloudflared-linux-${cpu}`); if (!a || !/^sha256:[0-9a-f]{64}$/.test(a.digest || '')) throw new Error('No cloudflared with a checksum was found for this machine')
  const b = Buffer.from(await (await fetch(a.browser_download_url, { signal: AbortSignal.timeout(180e3) })).arrayBuffer()); if ('sha256:' + hash(b) !== a.digest) throw new Error('The download of cloudflared is damaged. Try again')
  const f = path.join(STATE, 'bin/cloudflared'); await fsp.mkdir(path.dirname(f), { recursive: true, mode: 0o700 }); await fsp.writeFile(f + '.tmp', b, { mode: 0o755 }); await fsp.rename(f + '.tmp', f); return f
}

export function makeGate({ STATE, HERE, serve, connected, reply, SLASH, main, port }) {
  port = Number(port) || main + 1
  const FILE = path.join(STATE, 'gate.json'), codes = new Map(), open = new Map()
  let db = { kind: 'off', name: '', token: '', devices: [] }, closed = false, wrong = []
  try { db = { ...db, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) } } catch (e) { if (e.code !== 'ENOENT') console.warn('gate.json could not be read:', e.message) }
  const save = () => { fs.mkdirSync(STATE, { recursive: true, mode: 0o700 }); fs.writeFileSync(FILE + '.tmp', JSON.stringify(db), { mode: 0o600 }); fs.renameSync(FILE + '.tmp', FILE) }
  // The outside name, and whether the way to it stands.
  const now = { host: '', up: false, error: '' }

  // ---------- who is asking ----------
  function device(req) {
    const t = String(req.headers.cookie || '').split(/;\s*/).find(c => c.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1); if (!t) return null
    const h = hash(t), d = db.devices.find(x => x.hash === h); if (!d || Date.now() - d.seen > AWAY_MS) return null
    if (Date.now() - d.seen > 60e3) { d.seen = Date.now(); save() } return d
  }
  const known = req => !!now.host && String(req.headers.host || '').toLowerCase() === now.host
  const own = req => { try { return new URL(req.headers.origin).host.toLowerCase() === now.host } catch { return false } }
  const CSP = `default-src 'none'; script-src 'self' 'sha256-${createHash('sha256').update(SLASH).digest('base64')}'; style-src 'self'; img-src 'self'; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`
  const OPEN = { '/pair.js': 'text/javascript; charset=utf-8', '/pair.css': 'text/css; charset=utf-8', '/icon.png': 'image/png', '/manifest.json': 'application/manifest+json' }
  function page(req, res, file, type) {
    fs.readFile(path.join(HERE, 'public', file), (e, b) => { if (e) return void res.writeHead(500).end(); reply(req, res, b, { 'content-type': type, 'cache-control': 'no-store', 'content-security-policy': CSP, 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' }) })
  }
  const say = (res, code, o, head = {}) => res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store', ...head }).end(JSON.stringify(o))
  async function pair(req, res) {
    if (!own(req)) return say(res, 403, { error: 'Open this page at its own address' })
    let s = ''; for await (const b of req) { s += b; if (s.length > 2000) return say(res, 413, { error: 'Too long' }) }
    if (device(req)) return say(res, 200, { ok: true })          // paired before: the code stays good for another device
    let m; try { m = JSON.parse(s) } catch { m = null } if (!m || typeof m !== 'object') return say(res, 400, { error: 'Not understood' })
    // A code has 60 random bits, so guessing is hopeless; the limit only keeps the noise down.
    wrong = wrong.filter(t => Date.now() - t < 60e3); if (wrong.length >= 20) return say(res, 429, { error: 'Too many wrong codes. Wait a minute' })
    const h = hash(tidy(m.code)), until = codes.get(h); codes.delete(h)
    if (!until || until < Date.now()) { wrong.push(Date.now()); return say(res, 403, { error: 'This code is wrong, used or too old. Make a new one' }) }
    const token = randomBytes(32).toString('base64url'), d = { id: randomBytes(6).toString('hex'), name: String(m.name || 'Device').replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 40) || 'Device', hash: hash(token), made: Date.now(), seen: Date.now(), push: [] }
    db.devices.push(d); save(); console.log('paired:', d.name)
    say(res, 200, { ok: true }, { 'set-cookie': `${COOKIE}=${token}; Path=/; Max-Age=34560000; HttpOnly; Secure; SameSite=Lax` })
  }
  const server = http.createServer((req, res) => {
    if (!known(req)) return void res.writeHead(421).end('Unknown address')
    const p = req.url.split('?')[0]
    if (p === '/pair' && req.method === 'POST') return void pair(req, res).catch(() => res.destroy())
    if (p === '/pair' && req.method === 'GET') return page(req, res, 'pair.html', 'text/html; charset=utf-8')
    if (device(req)) return req.method === 'GET' || own(req) ? serve(req, res) : void res.writeHead(403).end()
    if (req.method === 'GET' && p === '/') return page(req, res, 'pair.html', 'text/html; charset=utf-8')
    if (req.method === 'GET' && Object.hasOwn(OPEN, p)) return page(req, res, p.slice(1), OPEN[p])
    req.resume(); res.writeHead(401, { 'cache-control': 'no-store' }).end('This device is not paired')
  })
  server.on('upgrade', (req, sock, head) => {
    sock.on('error', () => {})
    const d = known(req) && own(req) && device(req); if (!d) return void sock.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n')
    connected(req, sock, head, d.id)
  })
  const listen = () => server.listening ? Promise.resolve() : new Promise((ok, no) => { const bad = e => no(e.code === 'EADDRINUSE' ? new Error(`Port ${port} is in use. Set POCKET_GATE_PORT to another one`) : e); server.once('error', bad); server.listen(port, '127.0.0.1', () => { server.off('error', bad); ok() }) })

  // ---------- the tunnel ----------
  let child = null, again = null, tries = 0
  const cloudflared = () => { const f = path.join(STATE, 'bin/cloudflared'); return fs.existsSync(f) ? f : which('cloudflared') }
  function halt() { clearTimeout(again); again = null; const c = child; child = null; c?.kill('SIGTERM'); now.up = false; now.host = ''; now.error = '' }
  // Cloudflare. Without a name: a free address that is new each time. With a name and a token: your own domain, always the same.
  function cloudflare() {
    const bin = cloudflared(); if (!bin) throw Object.assign(new Error('cloudflared is not installed'), { code: 'NEED' })
    const args = db.token ? ['tunnel', '--no-autoupdate', 'run'] : ['tunnel', '--no-autoupdate', '--config', '/dev/null', '--url', `http://127.0.0.1:${port}`]
    const c = child = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, ...(db.token ? { TUNNEL_TOKEN: db.token } : {}) } }); let last = '', all = '', gone = false
    if (db.token) now.host = db.name
    c.stderr.setEncoding('utf8').on('data', d => {
      if (child !== c) return; all = (all + d).slice(-4000); const u = all.match(/https:\/\/(?!api\.)([a-z0-9-]+\.trycloudflare\.com)/); if (!db.token && u) now.host = u[1]
      if (/registered tunnel connection|connection \S+ registered/i.test(all)) { if (!now.up && now.host) { console.log('tunnel: https://' + now.host); tries = 0 } now.up = !!now.host; now.error = '' }
      last = d.split('\n').filter(l => /\b(ERR|error)\b/i.test(l)).pop()?.replace(/^\S+Z\s+/, '').slice(0, 300) || last
    })
    const end = why => { if (gone) return; gone = true; if (child !== c || closed) return; child = null; now.up = false; if (!db.token) now.host = ''; now.error = why; const ms = Math.min(300e3, 3000 * 2 ** tries++); console.warn('tunnel stopped:', why); again = setTimeout(() => { try { cloudflare() } catch (e) { now.error = e.message } }, ms); again.unref() }
    c.on('error', e => end(e.message)); c.on('close', () => end(last || 'cloudflared stopped'))
  }
  // Tailscale: the address stays the same, and only your own Tailscale devices can reach it.
  async function tailscale() {
    const bin = which('tailscale'); if (!bin) throw new Error('Tailscale is not installed')
    const host = JSON.parse(await run(bin, ['status', '--json'])).Self?.DNSName?.replace(/\.$/, '').toLowerCase(); if (!host) throw new Error('Tailscale is not signed in, or MagicDNS is off')
    const had = JSON.parse(await run(bin, ['serve', 'status', '--json']).catch(() => '{}') || '{}'), mine = `http://127.0.0.1:${port}`, there = Object.entries(had.Web || {}).filter(([k]) => k.endsWith(':443')).flatMap(([, w]) => Object.values(w.Handlers || {}))
    if (there.some(h => h.Proxy !== mine) || had.TCP?.['443'] && !there.length) throw new Error('Tailscale Serve already uses port 443 for something else. Pocket leaves that alone')
    if (!there.length) await run(bin, ['serve', '--bg', '--https=443', mine]); now.host = host; now.up = true
  }
  async function start() {
    if (db.kind === 'off') return; await listen()
    if (db.kind === 'cloudflare') cloudflare(); else if (db.kind === 'tailscale') await tailscale(); else { now.host = db.name; now.up = true }
  }
  const until = (f, ms) => new Promise(ok => { const t = Date.now(), g = () => f() || Date.now() - t > ms ? ok() : setTimeout(g, 100); g() })
  const info = () => ({ kind: db.kind, name: db.name, up: now.up, url: now.host ? 'https://' + now.host : '', error: now.error, port, fixed: db.kind !== 'cloudflare' || !!db.token, have: { cloudflared: !!cloudflared(), tailscale: !!which('tailscale') },
    devices: db.devices.filter(d => Date.now() - d.seen < AWAY_MS).map(({ id, name, made, seen }) => ({ id, name, made, seen, on: !!open.get(id)?.size })) })
  return {
    info,
    // kind: off, cloudflare, tailscale, or own (a proxy with HTTPS that you run, which leads to the gate's port).
    async tunnel(kind, name, token) {
      if (kind === 'get') { await getCloudflared(STATE); return info() }
      if (!['off', 'cloudflare', 'tailscale', 'own'].includes(kind)) throw new Error('Unknown kind of tunnel')
      name = String(name || '').trim().toLowerCase().replace(/^https:\/\//, '').replace(/\/.*$/, '')
      if (name && !/^[a-z0-9.-]+(:\d+)?$/.test(name)) throw new Error('That is not a name of a site')
      if (kind === 'own' && !name) throw new Error('Give the address it is opened under'); if (kind === 'cloudflare' && !!name !== !!token) throw new Error('A tunnel with your own name needs both the name and the token from Cloudflare')
      if (db.kind === 'tailscale' && kind !== 'tailscale' && now.up) await run(which('tailscale'), ['serve', '--https=443', 'off']).catch(e => console.warn('tailscale:', e.message))
      halt(); tries = 0; const was = db.kind; Object.assign(db, { kind, name, token: token || '' })
      try { await start() } catch (e) { halt(); db.kind = 'off'; if (was !== 'off') save(); throw e }
      save(); if (kind === 'off') { for (const l of open.values()) for (const w of l) w.terminate(); server.close(); server.closeAllConnections() } else await until(() => now.up || now.error, 25e3)
      return info()
    },
    offer() {
      if (!now.up) throw new Error(db.kind === 'off' ? 'Turn on a tunnel first' : now.error || 'The tunnel is still starting. Try again in a moment')
      for (const [k, t] of codes) if (t < Date.now()) codes.delete(k); while (codes.size > 4) codes.delete(codes.keys().next().value)
      const c = Array.from({ length: 12 }, () => LETTERS[randomInt(32)]).join(''), url = `https://${now.host}/pair#${c}`; codes.set(hash(c), Date.now() + CODE_MS)
      return { url, site: 'https://' + now.host, code: c.replace(/(.{4})(?=.)/g, '$1-'), svg: svg(qr(url)), until: Date.now() + CODE_MS }
    },
    drop(id) {
      const d = db.devices.find(x => x.id === id); if (!d) throw new Error('No such device'); db.devices = db.devices.filter(x => x !== d); save()
      for (const e of d.push || []) push.unsubscribe(e); for (const w of open.get(id) || []) w.terminate(); open.delete(id); return info()
    },
    holds(id, ws) { if (!id) return; if (!open.has(id)) open.set(id, new Set()); open.get(id).add(ws); ws.on('close', () => open.get(id)?.delete(ws)) },
    // Notifications of a device stop when it is removed.
    pushes(id, endpoint) { const d = db.devices.find(x => x.id === id); if (d && !(d.push ||= []).includes(endpoint)) { d.push = [...d.push, endpoint].slice(-5); save() } },
    resume() { start().catch(e => { now.error = e.message; console.warn('tunnel:', e.message) }) },
    close() { closed = true; halt() },
  }
}
