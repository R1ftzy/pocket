// Shared chats: a read-only page of a chat on pub.s1d.me. Pocket keeps only the page's address and which messages were left out;
// the password and the secret link stay on pub and are read when needed.
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

const ENV = process.env.POCKET_PUB || path.join(os.homedir(), '.config/s1d/pub.env')
async function conf() {
  const c = { PUB_URL: 'https://pub.s1d.me' }
  try { for (const l of (await fsp.readFile(ENV, 'utf8')).split('\n')) { const m = l.match(/^\s*(PUB_URL|PUB_TOKEN)\s*=\s*["']?(.*?)["']?\s*$/); if (m) c[m[1]] = m[2] } } catch {}
  return c.PUB_TOKEN ? c : null
}
// Whether this machine may publish. Without a token the page can only be saved as a file.
export const canShare = async () => !!await conf()

async function call(method, at, body, raw) {
  const c = await conf(); if (!c) throw new Error('This machine has no key for pub.s1d.me')
  let r; try { r = await fetch(c.PUB_URL.replace(/\/$/, '') + at, { method, body: raw ? body : body && JSON.stringify(body), signal: AbortSignal.timeout(raw ? 120e3 : 20e3), headers: { authorization: 'Bearer ' + c.PUB_TOKEN, 'user-agent': 'pocket/1', 'content-type': raw ? 'application/octet-stream' : 'application/json' } }) } catch { throw new Error('pub.s1d.me is not answering. Try again later.') }
  const d = await r.json().catch(() => null)
  if (!r.ok || !d) throw Object.assign(new Error(d?.error ? 'pub.s1d.me: ' + d.error : `pub.s1d.me answered with error ${r.status}`), { status: r.status })
  return d
}
const item = d => ({ slug: d.slug, url: d.url, link: d.link || '', password: d.password || '', views: d.views || 0, who: d.visibility, title: d.title })
const gone = e => { if (e.status === 404) return null; throw e }
export const look = slug => call('GET', '/api/v1/item?slug=' + encodeURIComponent(slug)).then(item, gone)
export const drop = slug => call('POST', '/api/v1/delete', { slug }).catch(gone)
const change = (slug, changes) => call('POST', '/api/v1/update', { slug, changes }).then(item)

// pub cannot replace the file of a page. So an update puts up a new private page, gives it the old address and password, and deletes the old one.
// Only the secret link is new. If a step fails, the old page is put back and stays as it was.
export async function put(html, title, slug) {
  const old = slug && await look(slug), b = Buffer.from(html)
  const { upload } = await call('POST', '/api/v1/upload/start', { filename: 'chat.html', size: b.length })
  for (let at = 0; at < b.length;) { const { received } = await call('POST', `/api/v1/upload/${upload}?offset=${at}`, b.subarray(at, at + (16 << 20)), true); if (!(received > at)) throw new Error('pub.s1d.me did not take the page'); at = received }
  const page = item(await call('POST', `/api/v1/upload/${upload}/finish`, { title, visibility: old ? 'private' : 'password', listed: false }))
  if (!old) return page
  let away = ''
  try {
    away = (await change(old.slug, { slug: old.slug.slice(0, 60) + '-old-' + Date.now().toString(36) })).slug
    const now = await change(page.slug, { slug: old.slug, visibility: old.who, ...(old.password ? { password: old.password } : {}) })
    await drop(away).catch(() => { throw new Error('old page') }); return now
  } catch (e) {
    await drop(e.message === 'old page' ? old.slug : page.slug).catch(() => {}); if (away) await change(away, { slug: old.slug }).catch(() => {})
    throw e.message === 'old page' ? new Error('The old page could not be removed, so nothing was changed') : e
  }
}
