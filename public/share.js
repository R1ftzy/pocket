// Share a chat: choose the messages, make a page that needs nothing else, put it on pub.s1d.me or save it.
import { marked } from './marked.js'
import hljs from './hljs.js'

// Things that look like a key or password. It cannot know every kind, so the sheet says so.
const SECRET = [/-----BEGIN [A-Z ]*PRIVATE KEY/, /\b(sk|pk|rk)[-_](live|test|ant|proj|or)?[-_]?[\w-]{16,}/, /\b(gh[pousr]_|github_pat_|glpat-|hf_|npm_|xox[abeprs]-|dop_v1_|tskey-)[\w-]{10,}/, /\b(AKIA|ASIA)[A-Z0-9]{16}\b/, /\bAIza[\w-]{30,}/, /\beyJ[\w-]{10,}\.[\w-]{10,}/, /:\/\/[^\s/:@]+:[^\s/@]{3,}@/, /\bBearer\s+[\w.~+/-]{16,}/i,
  /[?&](k|key|token|sig|signature|access_token|api_key)=[\w%.~+/-]{8,}/i, /\b[\w-]*(pass(word|wd|phrase|code)?|pwd|secret|token|api[ _-]?key|access[ _-]?key|private[ _-]?key|[a-z0-9]+[_-]key|credentials?)["'`*]*\s*(:|=|\bis\b)\s*["'`*]*(?=\S*[\d!@#$%^&*_-])[^\s"'`*<>…]{6,}/i]
const secret = t => SECRET.some(r => r.test(t))
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const PIC = /\.(png|jpe?g|gif|webp|svg)$/i
const pics = t => [...t.matchAll(/!\[[^\]]*\]\(\s*<?([^)>]+?)>?\s*\)/g)].filter(m => PIC.test(m[1]) && !/^([a-z][a-z\d+.-]*:|\/\/)/i.test(m[1])).length
const plain = i => { if (i.k === 'user') return i.text; try { const n = new DOMParser().parseFromString(marked.parse(i.text.slice(0, 1500), { gfm: true }), 'text/html').body; for (const x of n.querySelectorAll('script,style')) x.remove(); for (const x of n.querySelectorAll('td,th,li,br')) x.after(' '); return n.textContent } catch { return i.text } }
const many = (n, a, b = a + 's') => `${n} ${n === 1 ? a : b}`

const CSS = `:root{color-scheme:light dark;--bg:#faf9f5;--ink:#1f1e1c;--dim:#6b6962;--line:#dfdcd2;--user:#efece2;--acc:#b0512f;--k:#a2431c;--s:#2c6b34;--n:#8a5300;--t:#2a5b9c;--b:#75409a}
@media(prefers-color-scheme:dark){:root{--bg:#1e1d1b;--ink:#ecebe6;--dim:#a09d95;--line:#3b3935;--user:#2e2c29;--acc:#e08a68;--k:#eb9a78;--s:#a2d39b;--n:#e3bd78;--t:#93bdf0;--b:#cfa6ea}}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}body{margin:0;background:var(--bg);color:var(--ink);font:17px/1.6 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;overflow-wrap:anywhere}
main{max-width:720px;margin:0 auto;padding:28px 18px 48px}header{border-bottom:1px solid var(--line);padding-bottom:16px;margin-bottom:24px}h1.top{font-size:25px;line-height:1.25;margin:0 0 6px}header p,footer{margin:0;color:var(--dim);font-size:14px}footer{border-top:1px solid var(--line);margin-top:32px;padding-top:14px}
.u:first-child{margin-top:0}.u{background:var(--user);border-radius:16px;padding:10px 15px;margin:28px 0 18px auto;width:fit-content;max-width:86%;white-space:pre-wrap}.u small{display:block;color:var(--dim)}.gap{color:var(--dim);font-size:13.5px;text-align:center;margin:18px 0}
.c{margin:14px 0}.c>:first-child{margin-top:0}.c>:last-child{margin-bottom:0}.c :is(h1,h2,h3,h4){font-size:1.1em;line-height:1.3;margin:1.3em 0 .4em}.c h1{font-size:1.3em}.c h2{font-size:1.2em}.c :is(p,ul,ol){margin:.7em 0}.c :is(ul,ol){padding-left:1.4em}.c li{margin:.25em 0}
a{color:var(--acc)}blockquote{margin:.8em 0;padding-left:12px;border-left:2px solid var(--line);color:var(--dim)}hr{border:0;border-top:1px solid var(--line);margin:1.4em 0}img{display:block;max-width:100%;max-height:80vh;border-radius:10px;margin:.4em 0}
code{font:.86em ui-monospace,Menlo,Consolas,monospace;background:var(--user);padding:.12em .35em;border-radius:5px}pre{background:var(--user);border-radius:10px;padding:12px 14px;overflow-x:auto;margin:.9em 0}pre code{background:none;padding:0;font-size:13.5px;line-height:1.5;overflow-wrap:normal}
.w{overflow-x:auto;margin:.9em 0}table{border-collapse:collapse;font-size:.92em}:is(th,td){border:1px solid var(--line);padding:6px 10px;text-align:left;vertical-align:top;min-width:70px}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.hljs-comment,.hljs-quote{color:var(--dim)}.hljs-keyword,.hljs-selector-tag,.hljs-literal,.hljs-type{color:var(--k)}.hljs-string,.hljs-attr,.hljs-addition{color:var(--s)}.hljs-number,.hljs-symbol,.hljs-meta{color:var(--n)}.hljs-title,.hljs-name,.hljs-section{color:var(--t)}.hljs-built_in,.hljs-variable,.hljs-attribute{color:var(--b)}`

export default function share({ el, btn, req, sheet, toggle, toast, copyText, close, shut, clock, md, purify, drawMath, open: isOpen }) {
  // A picture goes into the page itself, made smaller when it is large.
  async function inline(id, p) {
    const f = await req('read', { id, path: p }), svg = /\.svg$/i.test(p)
    if (svg) return f.text ? 'data:image/svg+xml,' + encodeURIComponent(f.text) : ''
    if (!f.image || f.image.length < 400e3 || /\.gif$/i.test(p)) return f.image || ''
    const im = el('img', { src: f.image }); await im.decode(); const k = Math.min(1, 1400 / Math.max(im.naturalWidth, im.naturalHeight)), c = el('canvas', { width: Math.round(im.naturalWidth * k), height: Math.round(im.naturalHeight * k) }), g = c.getContext('2d')
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height); const small = c.toDataURL('image/jpeg', .85); return small.length < f.image.length ? small : f.image
  }
  async function reply(id, text, withPics) {
    const n = el('div'); n.append(purify(marked.parse(text, { gfm: true, breaks: false })))
    for (const a of n.querySelectorAll('a')) { if (/^https?:/i.test(a.getAttribute('href') || '')) { a.target = '_blank'; a.rel = 'noopener noreferrer' } else a.replaceWith(el('code', { textContent: a.textContent })) }
    for (const i of n.querySelectorAll('img')) {
      let p = i.getAttribute('src') || '', src = ''; try { p = decodeURIComponent(p) } catch {}
      if (withPics && PIC.test(p) && !/^([a-z][a-z\d+.-]*:|\/\/)/i.test(p)) try { src = await inline(id, p) } catch {}
      i.replaceWith(src ? el('img', { src, alt: i.alt }) : el('code', { textContent: i.alt || 'picture' }))
    }
    for (const t of n.querySelectorAll('table')) { const w = el('div', { className: 'w' }); t.replaceWith(w); w.append(t) }
    for (const c of n.querySelectorAll('pre code')) { const l = c.className.slice(9).toLowerCase(); if (l && hljs.getLanguage(l) && c.textContent.length < 40000) c.innerHTML = hljs.highlight(c.textContent, { language: l }).value }
    await drawMath(n).catch(() => {}); return n.innerHTML
  }
  // The finished page: no scripts, nothing loaded from elsewhere, and search engines are asked to stay away. pub shows the title itself, so only a saved file has it on the page.
  async function page(id, title, items, on, withPics, head) {
    const out = []; let gap = 0; const skip = () => { if (gap) out.push(`<p class="gap">${many(gap, 'message')} left out</p>`); gap = 0 }
    for (const i of items) { if (!on.has(i.n)) { gap++; continue } skip()
      out.push(i.k === 'user' ? `<div class="u"><span class="sr">Question: </span>${esc(i.text)}${i.images ? `<small>${many(i.images, 'photo')}, not shown here</small>` : ''}</div>` : `<div class="c">${await reply(id, i.text, withPics)}</div>`) }
    skip(); const day = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';img-src data:"><title>${esc(title)}</title><style>${CSS}</style></head><body><main>${head ? `<header><h1 class="top">${esc(title)}</h1><p>A chat with ${esc(by())}, shared on ${day}</p></header>` : ''}${out.join('\n')}<footer>A read-only copy made with Pocket. ${esc(by())} can make mistakes.</footer></main></body></html>`
  }
  function saveFile(title, html) {
    const f = new File([html], (title.replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 60) || 'chat') + '.html', { type: 'text/html' })
    const a = el('a', { href: URL.createObjectURL(f), download: f.name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000)
  }

  async function open(id) {
    sheet('Share chat', el('p', { textContent: 'Loading…' }), shut())
    try { const d = await req('share', { id }); if (isOpen('Share chat')) d.now ? shared(id, d) : choose(id, d) } catch (e) { if (isOpen('Share chat')) sheet('Share chat', el('p', { textContent: /not a function/.test(e.message) ? 'This is ready after Pocket restarts itself. It does that when no chat is working.' : e.message }), shut()) }
  }

  // What will be on the page. Messages with something like a key in them start left out, and so do those left out last time.
  function choose(id, d) {
    const items = d.items, old = new Set(d.skip), risky = items.filter(i => secret(i.text)), on = new Set(items.filter(i => !old.has(i.h) && !risky.includes(i)).map(i => i.n)); let withPics = true
    if (!items.length) return sheet('Share chat', el('p', { textContent: 'There are no messages to share yet.' }), shut())
    const name = el('input', { value: d.now?.title || d.title, maxLength: 120 }); name.setAttribute('aria-label', 'Title of the page')
    const count = el('b'), all = el('button', { className: 'mini', onclick: () => { const full = on.size === items.length; on.clear(); if (!full) for (const i of items) on.add(i.n); draw() } }), rows = []
    const list = el('div', { className: 'shlist' }, ...items.map(i => {
      const bad = risky.includes(i), tick = el('button', { className: 'shtick', onclick: () => { on.has(i.n) ? on.delete(i.n) : on.add(i.n); draw() } }, el('i')), few = plain(i).replace(/\s+/g, ' ').trim().slice(0, 160)
      const text = el('button', { className: 'shtext' }, el('small', { textContent: (i.k === 'user' ? 'You' : by()) + (bad ? ' · may hold a key or password' : '') }), el('span', { textContent: few || many(i.images || 1, 'photo') })), row = el('div', { className: 'shrow' + (bad ? ' bad' : '') }, tick, text)
      tick.setAttribute('role', 'checkbox'); tick.setAttribute('aria-label', 'Include: ' + few.slice(0, 60)); text.setAttribute('aria-expanded', false)
      text.onclick = () => { const was = row.querySelector('.shfull'); text.setAttribute('aria-expanded', !was); if (was) return was.remove(); row.append(el('div', { className: 'shfull' }, i.k === 'user' ? el('p', { textContent: i.text || few }) : md(i.text))) }
      rows.push([i, row, tick]); return row
    }))
    const go = btn('pri', '', async () => {
      const html = await make(!d.can); if (!html) return
      if (!d.can) { saveFile(titled(), html); return close() }
      go.textContent = d.now ? 'Updating…' : 'Sharing…'
      try { const skip = [...new Set(items.filter(i => !on.has(i.n)).map(i => i.h))], r = await req('sharePut', { id, title: titled(), html, skip, seen: items.length }); toast(d.now ? 'Page updated' : 'Chat shared'); if (isOpen('Share chat')) shared(id, { ...d, now: r, skip, fresh: !!d.now }) } catch (e) { toast(e.message); draw() }
    })
    const file = d.can ? btn('sec', 'Save the page as a file', async () => { const html = await make(true); if (html) { saveFile(titled(), html); draw() } }) : null, titled = () => name.value.trim() || d.title
    const make = async head => { go.disabled = true; if (file) file.disabled = true; go.textContent = 'Making the page…'; try { const html = await page(id, titled(), items, on, withPics, head); if (html.length > 30e6) throw new Error('The page is too large. Leave out pictures or some messages.'); return html } catch (e) { toast(e.message); draw() } }
    const nPics = () => items.reduce((n, i) => n + (i.k === 'text' && on.has(i.n) ? pics(i.text) : 0), 0), picRow = el('div')
    function draw() {
      for (const [i, row, tick] of rows) { row.classList.toggle('off', !on.has(i.n)); tick.setAttribute('aria-checked', on.has(i.n)) }
      count.textContent = `${on.size} of ${many(items.length, 'message')}`; all.textContent = on.size === items.length ? 'None' : 'All'
      const p = nPics(); picRow.replaceChildren(...(p ? [toggle('Pictures', `${many(p, 'picture')} in ${by()}’s replies`, withPics, v => { withPics = v; draw() })] : []))
      go.disabled = !on.size; if (file) file.disabled = !on.size; go.textContent = d.can ? `${d.now ? 'Update with' : 'Share'} ${many(on.size, 'message')}` : 'Save the page as a file'
    }
    go.classList.add('shgo'); draw()
    sheet('Share chat', el('p', { textContent: d.can ? 'A read-only page on pub.s1d.me. Lab members only sign in; others need the secret link or the password.' : 'A read-only page in one file. You can send it to anyone, and it opens in every browser.' }), name,
      risky.length ? el('p', { className: 'shwarn', textContent: `${many(risky.length, 'message')} may hold a key or password, so ${risky.length === 1 ? 'it starts' : 'they start'} left out. Pocket can miss some: read the list before you share.` }) : null,
      el('div', { className: 'shhead' }, count, all), list, picRow, el('p', { className: 'shnote', textContent: 'Commands, their output and your photos are never included.' }), go, file, btn('sec', 'Cancel', close))
  }

  // The chat has a page: its links, and the ways to change or remove it.
  function shared(id, d) {
    const p = d.now, newer = Math.max(0, d.items.length - p.seen), link = p.link || p.url
    const line = (t, about, text) => { const b = el('button', { className: 'opt', onclick: () => copyText(text) }, t, el('small', { textContent: about })); return b }
    if (p.away) return sheet('Share chat', el('p', { textContent: `This chat has a shared page, but pub.s1d.me is not answering, so it cannot be shown or changed now.` }), el('p', { textContent: p.away }), shut())
    sheet('Share chat', el('p', { textContent: `Shared ${clock(p.at)} · ${many(p.views, 'view')}${newer ? ` · ${many(newer, 'newer message')} not on the page` : ''}` }), d.fresh && p.link ? el('p', { className: 'shnew', textContent: 'The secret link is new, so the old one stopped working. The address and password are the same.' }) : null,
      p.link ? line('Copy secret link', 'For anyone. It opens without a password.', p.link) : null, line('Copy address', p.who === 'public' ? 'Anyone can open it.' : p.who === 'private' ? 'Only you can open it.' : 'For lab members who are signed in.', p.url), p.password ? line('Copy password', 'For people who have only the address.', p.password) : null,
      navigator.share ? btn('pri', 'Send the link…', () => navigator.share({ title: p.title, url: link }).catch(() => {})) : null, btn('sec', 'Open the page', () => window.open(link, '_blank', 'noopener')), btn('sec', 'Update the page', () => choose(id, d)),
      btn('sec danger', 'Stop sharing', () => sheet('Stop sharing?', el('p', { textContent: 'The page is deleted and its links stop working. The chat itself stays.' }), btn('sec danger', 'Stop sharing', async e => { const b = e.currentTarget; b.disabled = true; try { await req('shareEnd', { id }); toast('No longer shared'); close() } catch (x) { toast(x.message); b.disabled = false } }), btn('pri', 'Keep it', close))), shut())
  }
  return open
}
