import { marked } from './marked.js'
import DOMPurify from './purify.js'
import hljs from './hljs.js'
import more from './more.js'

// The live reply and the working line move into the last turn, so they keep working when they are off the page for a moment.
let M = null
const held = {}, $ = id => document.getElementById(id) || held[id]
for (const k of ['live', 'work', 'queued']) held[k] = document.getElementById(k)
// Each prompt and everything after it form one turn, so the prompt sticks until its own answer ends.
const tail = () => { const t = $('log').querySelector(':scope>.turn:last-child'); (t || $('scroll')).append(held.live, held.work, held.queued) }
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter(k => k != null)); return n }
// Bring what is on the page in line with new content by changing only what differs. Rebuilding everything makes glass and pictures flicker.
function morph(old, now) {
  if (old.nodeType !== now.nodeType || old.nodeName !== now.nodeName || old.nodeType === 1 && (old.dataset?.id !== now.dataset?.id || old.classList.contains('clawd') !== now.classList.contains('clawd'))) return old.replaceWith(now)
  if (old.nodeType !== 1) { if (old.data !== now.data) old.data = now.data; return }
  const clawd = old.classList.contains('clawd'); if (clawd && old.getAttribute('class') === now.getAttribute('class')) return
  for (const { name } of [...old.attributes]) if (!now.hasAttribute(name)) old.removeAttribute(name)
  for (const { name, value } of now.attributes) if (old.getAttribute(name) !== value) name === 'style' ? old.style.cssText = value : old.setAttribute(name, value)
  for (const k of ['onclick', 'oncontextmenu', 'onpointerenter']) old[k] = now[k]
  fill(old, [...now.childNodes])
}
function fill(box, kids) {
  kids = kids.filter(k => k != null && k !== '').map(k => k.nodeType ? k : document.createTextNode(k)); const have = [...box.childNodes]
  kids.forEach((k, i) => have[i] ? morph(have[i], k) : box.append(k)); for (const x of have.slice(kids.length)) x.remove()
}
// Claude Code leaves out two older models that still work. A model is listed until the day Anthropic retires it.
const OLD = [{ value: 'claude-sonnet-4-6', name: 'Sonnet 4.6', efforts: ['low', 'medium', 'high', 'max'] }, { value: 'claude-opus-4-5', full: 'claude-opus-4-5-20251101', name: 'Opus 4.5', efforts: ['low', 'medium', 'high'], ends: '2027-01-22', description: 'Retires on January 22, 2027' }]
function withOld(l) {
  if (!l.length) return l; const kin = ['Opus', 'Fable', 'Sonnet', 'Haiku'], v = m => parseFloat(m.name.match(/[\d.]+/)?.[0]) || 0, k = m => kin.indexOf(m.name.split(' ')[0])
  const all = [...l.filter(m => !m.added), ...OLD.filter(o => (!o.ends || Date.now() < Date.parse(o.ends)) && !l.some(m => !m.added && (m.value === o.value || m.full === o.value || m.full === o.full && o.full))).map(o => ({ full: o.value, description: '', fast: false, auto: false, thinkOff: true, added: true, ...o }))]
  const old = m => m.value.startsWith('claude-'); return [...all.filter(m => !old(m)), ...all.filter(old).sort((a, b) => v(b) - v(a) || k(a) - k(b))]
}
const store = { get: (k, d) => { try { return JSON.parse(localStorage.getItem('pocket.' + k)) ?? d } catch { return d } }, set: (k, v) => { try { localStorage.setItem('pocket.' + k, JSON.stringify(v)) } catch {} } }
const MODES = { default: ['Ask first', 'Claude asks before edits and commands'], acceptEdits: ['Accept edits', 'Edits files freely, asks before other commands'], plan: ['Plan', 'Reads and plans, changes nothing'], auto: ['Auto', 'Claude runs most things, with a safety check on each'], bypassPermissions: ['Bypass', 'Runs everything without asking, this chat only'] }

let ws, up = false, list = [], models = withOld(store.get('models', [])), id = null, cwd = store.get('cwd', '~'), st = {}, commands = [], asks = [], where = null
let mode = store.get('mode', 'default'), model = store.get('model', ''), effort = store.get('effort', ''), fast = store.get('fast', false), think = store.get('think', true), marks = [], files = [], showOld = false, inText = null, pics = [], tools = new Map(), partial = null, liveEl = null, loaded = 0, pending = null, n = 0, stick = true, title = ''

// ---------- connection ----------
const tx = m => { if (ws?.readyState === 1) { ws.send(JSON.stringify(m)); return true } return false }
let retry = 0, timer
function connect() {
  clearTimeout(timer)
  if (ws && ws.readyState < 2) return
  const u = new URL('ws', location.href); u.protocol = u.protocol.replace('http', 'ws'); u.search = u.hash = ''
  const s = ws = new WebSocket(u)
  s.onopen = () => { retry = 0; up = true; $('net').hidden = true; vis(); tx({ t: 'list' }); if (!id) probe(); if (id) tx({ t: 'open', id, limit: Math.max(150, loaded) }); paint() }
  s.onmessage = e => { seen = Date.now(); const m = JSON.parse(e.data); on[m.t]?.(m) }
  s.onclose = () => {
    if (ws !== s) return
    up = false; $('net').hidden = false
    for (const w of waits.values()) w.no(new Error('Connection lost. Try again.')); waits.clear()
    if (pending) { failSend('Connection lost. Check the chat before you send again.') }
    paint(); if (!document.hidden) timer = setTimeout(connect, Math.min(8000, 500 * 2 ** retry++))
  }
}
const vis = () => tx({ t: 'vis', on: !document.hidden })
let seen = Date.now()
setInterval(() => { if (up && !document.hidden) { if (Date.now() - seen > 60000) ws.close(); else if (Date.now() - seen > 20000) tx({ t: 'ping' }) } }, 25000)
// Phones freeze background tabs and leave a dead socket behind, so check it on return.
document.addEventListener('visibilitychange', () => {
  vis(); clearNotes()
  if (document.hidden) return
  if (partial) queueDraw()
  if (!up) return connect()
  const t = Date.now(); tx({ t: 'ping' }); setTimeout(() => { if (seen < t) { const old = ws; ws = null; old.close(); up = false; $('net').hidden = false; connect() } }, 2500)
})

// Ask the server something and wait for its answer.
const waits = new Map(); let rn = 0
const req = (name, a = {}) => new Promise((ok, no) => { const r = ++rn; if (!tx({ t: 'rpc', r, do: name, a })) return no(new Error('Not connected. Try again in a moment.')); waits.set(r, { ok, no }) })
addEventListener('error', e => tx({ t: 'oops', text: `${e.message} ${e.filename}:${e.lineno}` }))
addEventListener('unhandledrejection', e => tx({ t: 'oops', text: String(e.reason?.stack || e.reason) }))

// ---------- messages from the server ----------
let shownChat = null
const on = {
  // The server was updated while this page was open: load the new page, once, unless attachments would be lost.
  version(m) {
    const mine = new URL(import.meta.url).searchParams.get('v'); if (!mine || mine === m.v || /^\d{10}$/.test(mine)) return          // ten digits: put in place by hand, newer than the server knows
    let tried; try { tried = sessionStorage.getItem('pocket.reload') === m.v; sessionStorage.setItem('pocket.reload', m.v) } catch { tried = true }
    if (tried || pics.length || files.length || pending) toast('Pocket was updated. Reload the page.'); else { store.set('draft.' + (id || 'new'), T.value); location.reload() }
  },
  re(m) { const w = waits.get(m.r); if (!w) return; waits.delete(m.r); m.error ? w.no(new Error(m.error)) : w.ok(m.data) },
  list(m) { list = m.list; store.set('homeList', [...list].filter(s => !s.archived).sort((a, b) => b.at - a.at).slice(0, 12).map(s => ({ ...s, asks: 0, busy: false, jobs: 0, where: undefined }))); const r = list.find(x => x.id === id); if (r) { title = r.title; where = r.where } drawList(); drawHome(); homeUsage(); paint() },
  models(m) { models = withOld(m.models); store.set('models', models); matchVs(); paint() },
  vscode(m) { vs = m.vscode; vsAt = m.at; matchVs(); paint() },
  open(m) {
    if (pending && !id) { id = m.id; history.replaceState({ chat: 1 }, '', '#' + id) }
    else if (m.id !== id && !pending) return
    else if (m.id !== id) { id = m.id; history.replaceState({ chat: 1 }, '', '#' + id) }
    const keep = $('scroll').scrollHeight - $('scroll').scrollTop, was = stick
    cwd = m.cwd || cwd; st = m.state; where = m.where; take(m.state); matchVs(); if (m.commands.length) commands = m.commands; else probe(); asks = m.asks; where = m.where; partial = null; liveEl = null
    jobs = m.jobs || []; pinNew = false; loaded = m.items.length; tools.clear(); $('log').replaceChildren(); $('live').replaceChildren(); tail()
    if (m.more) $('log').append(el('button', { className: 'more', textContent: `Show earlier (${m.more})`, onclick: () => { stick = false; tx({ t: 'open', id, limit: loaded + 300 }) } }))
    quietAdd = true; try { add(m.items) } finally { quietAdd = false; pinNew = true } drawJobs()
    if (shownChat !== id) { shownChat = id; $('log').classList.remove('enter'); void $('log').offsetWidth; $('log').classList.add('enter') }
    if (m.partial) startPartial(m.partial)
    title = list.find(x => x.id === id)?.title || title || 'New chat'
    drawAsks(); paint(); if (after) { const f = after; after = null; f() } else was ? bottom() : $('scroll').scrollTop = $('scroll').scrollHeight - keep
  },
  jobs(m) { if (m.id === id) { jobs = m.jobs; drawJobs() } },
  moved(m) { if (m.id === id) { id = m.to; history.replaceState({ chat: 1 }, '', '#' + id) } },
  items(m) { if (m.id !== id) return; if (m.items.some(i => i.k === 'text' || i.k === 'think' || i.k === 'tool')) endPartial(); loaded += m.items.length; add(m.items); paint() },
  partial(m) { if (m.id === id) { endPartial(); if (m.partial) startPartial(m.partial) } },
  delta(m) { if (m.id === id && partial) { partial.text += m.d; queueDraw() } },
  state(m) { if (m.id !== id) return; if (st.busy && !m.busy) for (const u of $('log').querySelectorAll('.user')) u.past = true; st = m; take(m); if (!m.busy) { endPartial(); for (const t of tools.values()) t.classList.remove('run') } paint() },
  commands(m) { if (m.id === id) commands = m.commands },
  key(m) { pushKey = m.key; keepPush() },
  subscribed(m) { if (m.test) toast('Test sent. It should arrive in a few seconds.') },
  ask(m) { if (m.id === id) { if (panel === 'bar') close(); asks.push(m.ask); drawAsks(); navigator.vibrate?.(60) } },
  asked(m) { asks = asks.filter(a => a.id !== m.ask); $('cards').querySelector(`[data-ask="${m.ask}"]`)?.remove(); foot() },
  sent(m) { if (pending?.n !== m.n) return; pending = null; pics = []; files = []; $('text').value = ''; store.set('draft.' + (id || 'new'), ''); store.set('draft.new', ''); grow(); drawPics(); slim(); stick = true; paint() },
  conflict(m) {
    const p = pending; pending = null; paint()
    sheet(`This chat is open in ${m.where}`, el('p', { textContent: m.busy ? 'Claude is still working there. You can wait, or continue in a copy of the chat.' : `If you continue here, reload the chat in ${m.where} before you use it there again. Otherwise the two can drift apart.` }),
      m.busy ? null : btn('pri', 'Continue here', () => { close(); go({ ...p.m, force: true }) }),
      btn(m.busy ? 'pri' : 'sec', 'Continue in a copy', () => { close(); go({ ...p.m, fork: true }) }), btn('sec', 'Cancel', close))
  },
  error(m) { if (pending && pending.n === m.n) failSend(m.text); else toast(m.text) },
}
const take = s => { if (s.live) { mode = s.mode; model = s.model; effort = s.effort; fast = s.fast; think = s.think } }
const picks = () => { mode = store.get('mode', 'default'); model = store.get('model', ''); effort = store.get('effort', ''); fast = store.get('fast', false); think = store.get('think', true) }
let cmdErr = ''
async function probe() { const c = cwd; cmdErr = ''; try { const r = await req('probe', { cwd: c }); if (c === cwd && !(st.live && commands.length)) commands = r } catch (e) { if (c === cwd) cmdErr = e.message; if (c === cwd && /^No such folder/.test(e.message) && c !== '~') { toast(`${short(c)} is gone, so new chats start in your home folder`); cwd = '~'; store.set('cwd', '~'); if (!id) hello(); paint(); return probe() } } if (c === cwd) { drawCmds(); menuDraw?.() } }
const failSend = t => { pending = null; paint(); toast(t) }
let tt; const toast = t => { $('toast').textContent = t; $('toast').hidden = false; clearTimeout(tt); tt = setTimeout(() => { $('toast').hidden = true }, 5000) }

// ---------- drawing the chat ----------
const purify = html => DOMPurify.sanitize(html, { RETURN_DOM_FRAGMENT: true, FORBID_TAGS: ['style', 'form', 'input', 'button', 'textarea', 'select', 'iframe', 'svg', 'math', 'audio', 'video'], FORBID_ATTR: ['style', 'id', 'name'] })
DOMPurify.addHook('uponSanitizeAttribute', (n, d) => { if (d.attrName === 'class' && !(n.nodeName === 'CODE' && /^language-[\w+#.-]+$/.test(d.attrValue))) d.keepAttr = false })
// Maths is kept aside as plain text by the parser, then drawn as MathML after cleaning.
const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const maths = (name, level, start, re, block) => ({ name, level, start: s => { const i = s.search(start); return i < 0 ? undefined : i }, tokenizer(s) { const m = re.exec(s); if (m) return { type: name, raw: m[0], text: (m[1] ?? m[2]).trim() } }, renderer: t => `<code data-math="${block ? 2 : 1}">${esc(t.text)}</code>` })
marked.use({ extensions: [maths('mathb', 'block', /\$\$|\\\[/, /^(?:\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\])(?:\n|$)/, true), maths('mathd', 'inline', /\$\$|\\\[/, /^(?:\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\])/, true), maths('mathi', 'inline', /\$(?=\S)|\\\(/, /^(?:\$(?![\s$\d])((?:\\.|[^$\n\\])*?[^\s\\$])\$(?![\d\w])|\\\(([\s\S]+?)\\\))/, false)] })
let katex
async function drawMath(node) {
  const all = [...node.querySelectorAll('code[data-math]')]; if (!all.length) return
  katex ??= import('./katex.js').then(m => m.default)
  const k = await katex; for (const c of all) try { const s = el('span'); k.render(c.textContent, s, { output: 'mathml', displayMode: c.dataset.math === '2', throwOnError: true, trust: false }); c.replaceWith(s) } catch {}
}
// Pictures from this machine show in the text. Web addresses stay as labels: loading one would tell its site about the chat.
const PIC = /\.(png|jpe?g|gif|webp|svg)$/i
const picsNear = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { picsNear.unobserve(e.target); e.target.load() } }, { rootMargin: '600px' })
function picture(img, from) {
  const alt = img.getAttribute('alt') || '', tag = el('code', { textContent: alt || 'image' })
  let p = img.getAttribute('src') || ''; try { p = decodeURIComponent(p) } catch {}
  if (/^([a-z][a-z\d+.-]*:|\/\/)/i.test(p) || !PIC.test(p)) return tag
  if (from && !/^[/~]/.test(p)) p = from + '/' + p
  const at = here(), b = el('button', { className: 'pic', type: 'button' }, tag); b.setAttribute('aria-label', 'Open picture ' + (alt || base(p)))
  b.onclick = e => { e.preventDefault(); fileSheet(p) }
  b.load = async () => {
    try {
      const f = await req('read', { ...at, path: p }), src = f.image || (f.text && /\.svg$/i.test(p) ? 'data:image/svg+xml,' + encodeURIComponent(f.text) : '')
      if (!src) throw new Error('not found')
      const im = el('img', { src, alt }); if (!f.image) im.width = 320; await im.decode(); b.replaceChildren(im); if (stick && $('log').contains(b)) bottom()
    } catch { tag.textContent = `${alt || base(p)} (cannot be shown)` }
  }
  picsNear.observe(b); return b
}
function md(text, node = el('div', { className: 'md' }), live = false, from = '') {
  node.replaceChildren(purify(marked.parse(text, { gfm: true, breaks: false })))
  for (const a of node.querySelectorAll('a')) { if (/^https?:/i.test(a.getAttribute('href') || '')) { a.target = '_blank'; a.rel = 'noopener noreferrer' } else a.replaceWith(el('code', { textContent: a.textContent })) }
  for (const i of node.querySelectorAll('img')) i.replaceWith(live ? el('code', { textContent: i.alt || 'image' }) : picture(i, from))
  for (const p of node.querySelectorAll('pre')) { const w = el('div', { className: 'pre' }); p.replaceWith(w); w.append(p, el('button', { textContent: 'Copy', onclick: e => copy(p.textContent, e.target) })) }
  for (const t of node.querySelectorAll('table')) { const w = el('div', { className: 'tbl' }); t.replaceWith(w); w.append(t) }
  if (!live) { for (const c of node.querySelectorAll('pre code')) { const l = c.className.slice(9).toLowerCase(); if (l && hljs.getLanguage(l) && c.textContent.length < 40000) c.innerHTML = hljs.highlight(c.textContent, { language: l }).value } drawMath(node).catch(() => {}) }
  return node
}
async function copy(t, b) { try { await navigator.clipboard.writeText(t); b.textContent = 'Copied' } catch { b.textContent = 'Copy failed' } setTimeout(() => { b.textContent = 'Copy' }, 1500) }
const base = p => String(p || '').split('/').pop()
function label(name, i = {}) {
  const f = base(i.file_path || i.notebook_path || i.path)
  switch (name) {
    case 'Bash': return ['Command', i.description || i.command]
    case 'Read': return ['Read', f]
    case 'Edit': case 'MultiEdit': case 'NotebookEdit': return ['Edit', f]
    case 'Write': return ['Write', f]
    case 'Grep': case 'Glob': return ['Searched', i.pattern]
    case 'WebSearch': return ['Searched the web', i.query]
    case 'WebFetch': return ['Fetched', i.url]
    case 'Agent': case 'Task': return ['Agent', i.description]
    case 'Skill': return ['Skill', i.skill]
    case 'AskUserQuestion': return ['Asked you', i.questions?.[0]?.question]
    case 'ExitPlanMode': return ['Plan', 'Ready for review']
    case 'TodoWrite': return ['Updated tasks', '']
  }
  return [name.replace(/^mcp__/, '').replaceAll('__', ': ').replaceAll('_', ' '), i.description || i.title || '']
}
function detail(name, i = {}) {
  if (name === 'Bash') return el('pre', { textContent: i.command })
  if (name === 'ExitPlanMode' && i.plan) return md(i.plan)
  if (name === 'TodoWrite' && Array.isArray(i.todos)) return el('ul', { className: 'todo' }, ...i.todos.map(t => el('li', { className: t.status, textContent: t.content })))
  const edits = i.edits || (i.old_string != null ? [i] : null)
  if (edits) { const p = el('pre', {}, el('span', { textContent: i.file_path + '\n' })); for (const e of edits) { for (const l of String(e.old_string ?? '').split('\n')) if (e.old_string) p.append(el('del', { textContent: '- ' + l })); for (const l of String(e.new_string ?? '').split('\n')) if (e.new_string) p.append(el('ins', { textContent: '+ ' + l })) } return p }
  if (name === 'Write') return el('pre', { textContent: i.file_path + '\n\n' + (i.content ?? '') })
  return el('pre', { textContent: Object.entries(i).map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v, null, 1)}`).join('\n') })
}
let quietAdd = false
function add(items) {
  const log = $('log'), made = []; log.querySelector('.hello')?.remove()
  let turn = log.querySelector(':scope>.turn:last-child')
  const put = n => { (turn || log).append(n); made.push(n) }
  for (const i of items) {
    if (i.k === 'user') {
      const b = el('div', { className: 'user' }, i.text ? el('span', { className: 'ut', textContent: i.text }) : null, i.images ? el('small', { textContent: i.images === 1 ? '1 photo' : `${i.images} photos` }) : null)
      if (i.text.length > 900) b.classList.add('long')
      b.say = i.text.trim() || (i.images === 1 ? '1 photo' : `${i.images} photos`); b.past = !pinNew
      b.onclick = () => { if (getSelection().toString()) return; if (b.classList.contains('stuck')) { b.classList.add('ease'); b.classList.toggle('open'); drawPin(); return void setTimeout(() => b.classList.remove('ease'), 420) } b.classList.contains('long') ? b.classList.remove('long') : userSheet(i) }
      turn = el('div', { className: 'turn' }); log.append(turn); put(b); if (i.at) put(el('time', { className: 'when', textContent: clock(i.at) }))
    } else if (i.k === 'text') put(reply1(i))
    else if (i.k === 'note') put(el('div', { className: 'note' + (i.err ? ' err' : ''), textContent: i.text }))
    else if (i.k === 'think') put(el('details', { className: 'think' }, el('summary', {}, el('span', { textContent: 'Thought' })), el('div', { textContent: i.text })))
    else if (i.k === 'tool') {
      const [a, b] = label(i.name, i.input), d = el('details', { className: 'run' }, el('summary', {}, el('b', { textContent: a }), el('span', { textContent: b || '' })))
      d.addEventListener('toggle', () => { if (d.open && !d.filled) { d.filled = 1; d.append(detail(i.name, i.input)); const f = i.input?.file_path || i.input?.notebook_path; if (f) d.append(btn('sec', 'Open file', () => fileSheet(f))); if (d.result) d.append(el('pre', { textContent: d.result })); if (d.agent) d.append(btn('sec', 'Open transcript', () => jobView(d.agent, i.input?.description))) } })
      tools.set(i.id, d); put(d)
    } else if (i.k === 'result') {
      const d = tools.get(i.id); if (!d) continue
      d.classList.remove('run'); d.classList.toggle('bad', i.err); d.result = i.text; d.agent = i.agent
      if (d.filled && i.text) d.append(el('pre', { textContent: i.text }))
    }
  }
  if (!st.busy) for (const t of tools.values()) t.classList.remove('run')
  // Only new messages move in. A finished reply is already on screen as live text.
  if (!quietAdd) for (const n of made) if (!n.matches('.msg')) n.classList.add(n.matches('.user') ? 'sent' : 'new')
  tail(); follow()
}
let raf
function startPartial(p) { partial = { ...p }; liveEl = p.k === 'text' ? el('div', { className: 'md' }) : null; $('live').replaceChildren(...(liveEl ? [liveEl] : [])); queueDraw() }
function endPartial() { partial = liveEl = null; $('live').replaceChildren(); paint() }
// New words fade in. The text is drawn again and again while it grows, so each part gets the part of the fade it has already had.
let steps = []
function fresh(box) {
  const n = box.textContent.length, t = performance.now(); if (!steps.length || steps.at(-1).n > n || steps.box !== box) { steps = [{ n: 0, t: -1e4 }]; steps.box = box } if (n > steps.at(-1).n) steps.push({ n, t }); steps = Object.assign(steps.filter((s, i) => t - s.t < 500 || t - (steps[i + 1]?.t ?? t) < 500), { box })
  if (still() || steps.length < 2) return; let at = 0; const w = document.createTreeWalker(box, NodeFilter.SHOW_TEXT), nodes = []; while (w.nextNode()) nodes.push(w.currentNode)
  for (let x of nodes) { const a = at; at += x.length; if (at <= steps[0].n || x.parentElement.closest('pre')) continue
    for (let k = steps.length - 1; k > 0; k--) { const from = Math.max(a, steps[k - 1].n) - a; if (from >= x.length || steps[k].n <= a) continue; const part = from ? x.splitText(from) : x, s = el('span', { className: 'fresh' }); part.replaceWith(s); s.append(part); s.style.animationDelay = steps[k].t - t + 'ms'; if (!from) break } }
}
// The longer a reply gets, the longer it takes to draw. The pause between two drawings grows with it, so drawing never takes more than a small part of the time.
let took = 0
function queueDraw() { if (raf || document.hidden) return; raf = setTimeout(() => { raf = 0; const t = performance.now(); if (partial && liveEl) { md(partial.text, liveEl, true); fresh(liveEl); follow() } paintWork(); took = took * .6 + (performance.now() - t) * .4 }, Math.max(70, Math.min(500, took * 8))) }
const bottom = () => { const s = $('scroll'); s.scrollTop = s.scrollHeight; stick = true; $('down').hidden = true }
const follow = () => { if (stick) bottom(); else $('down').hidden = false; pin() }
// ---------- the prompt being answered stays at the top while its answer scrolls by ----------
let pinNew = true, pinRaf = 0
const pin = () => { pinRaf ||= requestAnimationFrame(() => { pinRaf = 0; drawPin() }) }
// A prompt that reaches the top stays there and closes exactly as fast as you scroll, down to two lines, so its answer follows right under it.
// One tap shows all of it, another closes it.
function drawPin() {
  const s = $('scroll'), z = s.currentCSSZoom || 1, head = parseFloat(getComputedStyle(s).getPropertyValue('--head')) || 0, top = s.getBoundingClientRect().top + head * z; const veil = s.scrollTop > 6 ? 24 : 0
  for (const u of $('log').querySelectorAll('.turn>.user')) {
    const t = u.parentNode.getBoundingClientRect(), near = t.top < top + 60 && t.bottom > -20 && store.get('pinPrompt', true)
    if (!near) { if (u.classList.contains('stuck')) { u.classList.remove('stuck', 'open', 'ease'); u.style.removeProperty('--cut'); u.style.removeProperty('--push'); u.style.opacity = '' } continue }
    const cs = getComputedStyle(u), full = u.offsetHeight, two = Math.min(full, 20 + 2 * parseFloat(cs.lineHeight)), push = parseFloat(u.style.getPropertyValue('--push')) || 0, y = u.getBoundingClientRect().top / z - push
    const line = top / z + 4, start = t.top / z + parseFloat(cs.marginTop), on = y - start > 1 || start < line - 1 && t.height / z - full < full
    // How far it has scrolled past the line. Not how far it was held back: that ends early when the answer is shorter than the prompt.
    const gone = Math.max(y - start, line - start), cut = u.classList.contains('open') ? full : Math.max(two, full - Math.max(0, gone))
    if (on !== u.classList.contains('stuck')) { u.classList.toggle('stuck', on); if (!on) u.classList.remove('open', 'ease') }
    u.style.setProperty('--cut', (on ? cut : full + 40) + 'px'); u.classList.toggle('tall', on && cut < full - 4)
    // A tall bubble meets the end of its answer early: keep its visible part in place until that part meets the end.
    const down = on ? Math.max(0, Math.min(line - y, full - cut)) : 0, out = line - y - down; u.style.setProperty('--push', down + 'px')
    u.style.opacity = on && out > 2 ? Math.max(0, 1 - out / 34) : ''          // at the end of its answer it fades instead of sliding under the header
  }
  $('veil').style.setProperty('--h', veil + 'px'); $('veil').style.setProperty('--vw', s.offsetWidth + 'px'); $('veil').style.setProperty('--vl', (s.getBoundingClientRect().left - $('veil').getBoundingClientRect().left) / z + 'px'); $('veil').classList.toggle('on', veil > 0)
}
$('scroll').addEventListener('scroll', () => { const s = $('scroll'); stick = s.scrollHeight - s.scrollTop - s.clientHeight < 80; $('down').hidden = stick; pin() }, { passive: true })
$('down').onclick = bottom

// ---------- Clawd: types while Claude works, stands while it thinks, waves when it needs an answer ----------
// Drawn on the same pixel grid as in the terminal. The delay ties every Clawd to the clock, so a redraw does not restart the movement.
function clawd(pose) {
  const N = 'http://www.w3.org/2000/svg', s = document.createElementNS(N, 'svg')
  const g = (cls, ...rs) => { const n = document.createElementNS(N, 'g'); n.setAttribute('class', cls); for (const [x, y, w, h] of rs) { const r = document.createElementNS(N, 'rect'); for (const [k, v] of Object.entries({ x, y, width: w, height: h })) r.setAttribute(k, v); n.append(r) } return n }
  const box = (cls, ...kids) => { const n = g(cls); n.append(...kids); return n }
  s.setAttribute('viewBox', '0 -2 18 14'); s.setAttribute('class', 'clawd ' + pose); s.setAttribute('aria-hidden', 'true'); s.style.setProperty('--t', `-${Date.now() % 60000}ms`)
  s.append(g('legs', [4, 7, 1, 4], [6, 7, 1, 4], [11, 7, 1, 4], [13, 7, 1, 4]),
    box('body', g('skin', [3, 0, 12, 8]), g('eyes', [5, 2, 1, 2], [12, 2, 1, 2]), g('arm l', [1, 4, 3, 2]), g('arm r', [14, 4, 3, 2])),
    g('lap', [5, 6, 8, 5], [3, 11, 12, 1]), g('logo', [8, 8, 2, 1]))
  return s
}

// ---------- home: the page Pocket opens on ----------
const ago = t => { const m = Math.max(0, Math.round((Date.now() - t) / 60000)); return m < 1 ? 'now' : m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : m < 10080 ? `${Math.round(m / 1440)} d` : new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short' }) }
let askInstall = null
addEventListener('beforeinstallprompt', e => { e.preventDefault(); askInstall = e; drawHome() })
addEventListener('appinstalled', () => { askInstall = null; store.set('pinned', true); drawHome() })
function hello() {
  const h = new Date().getHours()
  $('log').replaceChildren(el('div', { className: 'hello' }, el('div', { className: 'hi' }, clawd('stand'), el('h1', { textContent: h < 5 ? 'Up late?' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening' })),
    el('button', { className: 'where', onclick: pickFolder }, el('small', { textContent: 'New chats start in' }), short(cwd)), el('div', { id: 'homeIn' })))
  $('live').replaceChildren(); tail(); drawHome(); stick = false; $('scroll').scrollTop = 0; homeUsage()
}
const idOf = (id, ...a) => { const n = el(...a); n.dataset.id = id; return n }
function drawHome() {
  const box = $('homeIn'); if (!box) return
  const all = (list.length ? list : store.get('homeList', [])).filter(s => !s.archived).sort((a, b) => b.at - a.at)
  const need = all.filter(s => s.asks), busy = all.filter(s => (s.busy || s.jobs) && !s.asks), rest = all.filter(s => !s.asks && !s.busy && !s.jobs).slice(0, 6)
  const row = s => { const k = s.asks ? 'ask' : s.busy || s.jobs ? 'busy' : s.unread ? 'new1' : '', d = k === 'ask' ? clawd('wave') : k === 'busy' ? clawd('type') : k && el('span', { className: 'st ' + k })
    return idOf(s.id, 'button', { className: 'hrow', onclick: () => openChat(s.id) }, d || null, el('span', { className: 'ht' }, el('b', { textContent: s.title }), el('small', { textContent: [s.asks ? 'Waiting for you' : s.busy ? 'Working' : s.unread && !s.jobs ? 'New reply' : '', s.jobs ? `${s.jobs} task${s.jobs > 1 ? 's' : ''} running` : '', short(s.cwd), s.where ? `in ${s.where}` : ''].filter(Boolean).join(' · ') })), el('time', { textContent: ago(s.at) })) }
  const sec = (t, kids, cls = '') => kids.length ? el('section', { className: 'hsec ' + cls }, el('h3', { textContent: t }), el('div', { className: 'hcard' }, ...kids)) : null
  const dirs = [...new Set(all.map(s => s.cwd))].slice(0, 6).map(d => el('button', { className: 'hrow', onclick: () => { cwd = d; store.set('cwd', short(d)); commands = []; probe(); hello(); paint(); if (matchMedia('(hover:hover) and (pointer:fine)').matches) T.focus() } }, icon('M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'), el('span', { className: 'ht' }, el('b', { textContent: short(d).split('/').pop() || '/' }), el('small', { textContent: short(d) })), short(d) === short(cwd) ? el('em', { textContent: 'Selected' }) : null))
  const u = store.get('usage', null), lim = (u?.limits || []).map(l => el('div', { className: 'hlim' }, el('div', {}, el('span', { textContent: l.name }), el('b', { textContent: Math.round(l.percent) + '%' })), bar(l.percent), l.resets ? el('small', { textContent: 'Resets ' + clock(l.resets) }) : null))
  const code = location.pathname.includes('/proxy/') ? location.pathname.split('/proxy/')[0] + '/' : location.pathname.startsWith('/pocket/') ? '/code/' : '', act = (d, t, f) => el('button', { className: 'hact', onclick: f }, icon(d), t)
  const acts = el('div', { className: 'hacts' }, act('M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z', 'Files', openFiles), code ? act('M8 7l-5 5 5 5M16 7l5 5-5 5', 'VS Code', () => open(code, '_blank', 'noopener')) : null, act('M5 7l5 5-5 5M12 18h7', 'Terminal', () => M.openTerm()))
  const app = matchMedia('(display-mode:standalone)').matches || navigator.standalone, ios = /iPhone|iPad/.test(navigator.userAgent)
  const pin = !app && !store.get('pinned', false) && (askInstall || ios) ? el('div', { className: 'hcard hpin' }, el('span', { className: 'ht' }, el('b', { textContent: 'Pin Pocket to this device' }), el('small', { textContent: askInstall ? 'It opens in its own window, with its own icon' : 'Tap Share, then Add to Home Screen' })), askInstall ? btn('pri', 'Pin', async () => { const e = askInstall; askInstall = null; e.prompt(); if ((await e.userChoice).outcome === 'accepted') store.set('pinned', true); drawHome() }) : null, btn('mini', 'Not now', () => { store.set('pinned', true); drawHome() })) : null
  fill(box, [...[pin, acts, sec('Needs you', need.map(row), 'hot'), sec('Working now', busy.map(row)), sec('Usage', lim, 'use'), el('div', { className: 'hgrid' }, ...[sec('Continue', rest.map(row)), el('div', {}, ...[sec('Start in a folder', dirs), ].filter(Boolean))].filter(Boolean))].filter(Boolean)])
  fitHome()
}
// Plan limits take a moment to read, so the last values stay on screen meanwhile.
let usageBusy = false
async function homeUsage(any) {
  if (usageBusy || !up || !any && !$('homeIn') || Date.now() - (store.get('usage', null)?.at || 0) < 5 * 60e3) return
  usageBusy = true; try { const u = await req('usage', { cwd }); store.set('usage', { at: Date.now(), limits: u.limits }); drawHome(); M.drawStats() } catch {} usageBusy = false
}
setInterval(() => { if (!document.hidden && $('homeIn')) { drawHome(); homeUsage() } }, 60e3)
const short = p => String(p || '').replace(/^\/home\/[^/]+(?=\/|$)/, '~')

// ---------- permission and question cards ----------
const btn = (c, t, f) => el('button', { className: c, textContent: t, onclick: f })
function drawAsks() {
  for (const c of [...$('cards').children]) if (!asks.some(a => a.id === c.dataset.ask)) c.remove()
  for (const a of asks) if (!$('cards').querySelector(`[data-ask="${a.id}"]`)) { const c = a.name === 'AskUserQuestion' ? question(a) : permission(a); c.dataset.ask = a.id; $('cards').append(c) }
  foot(); follow()
}
const reply = (a, r) => { if (!tx({ t: 'answer', id, ask: a.id, ...r })) toast('Not connected. Try again in a moment.') }
function permission(a) {
  const plan = a.name === 'ExitPlanMode', i = a.input
  const c = el('section', { className: 'card' }, el('h2', { textContent: plan ? 'Start on this plan?' : a.title || `Allow ${label(a.name, i)[0] === 'Command' ? 'this command' : a.name}?` }))
  const why = a.description || i.description || a.reason; if (why && !plan) c.append(el('p', { textContent: why }))
  c.append(detail(a.name, i))
  const note = el('input', { type: 'text', placeholder: 'Tell Claude what to do instead', hidden: true })
  const no = btn('sec', plan ? 'Keep planning' : 'Deny', () => { if (note.hidden) { note.hidden = false; note.focus(); no.textContent = 'Send' ; foot() } else reply(a, { allow: false, message: note.value.trim() ? `The user declined and said: ${note.value.trim()}` : '' }) })
  note.onkeydown = e => { if (e.key === 'Enter') no.click() }
  c.append(note, el('div', { className: 'btns' }, no, a.always && !plan ? btn('sec', 'Always allow', () => reply(a, { allow: true, always: true })) : null, btn('pri', plan ? 'Start' : 'Allow', () => reply(a, { allow: true }))))
  return c
}
function question(a) {
  const c = el('section', { className: 'card' }), got = new Map()
  const send = btn('pri', 'Answer', () => reply(a, { allow: true, answers: Object.fromEntries([...got].map(([q, s]) => [q, [...s].join(', ')])) }))
  const check = () => { send.disabled = !a.input.questions.every(q => got.get(q.question)?.size) }
  for (const q of a.input.questions) {
    const s = new Set(); got.set(q.question, s)
    const opts = [], other = el('input', { type: 'text', placeholder: 'Something else' }); let typed = ''
    const sync = () => { opts.forEach(([b, l]) => b.setAttribute('aria-pressed', s.has(l))); check() }
    other.oninput = () => { if (typed) s.delete(typed); if (!q.multiSelect) s.clear(); typed = other.value.trim(); if (typed) s.add(typed); sync() }
    for (const o of q.options) { const b = el('button', { className: 'opt', onclick: () => { const had = s.has(o.label); if (!q.multiSelect) { s.clear(); other.value = typed = '' } had ? s.delete(o.label) : s.add(o.label); sync() } }, o.label, o.description ? el('small', { textContent: o.description }) : null); opts.push([b, o.label]) }
    c.append(el('div', { className: 'q' }, el('h2', { textContent: q.question }), ...opts.map(o => o[0]), other)); sync()
  }
  c.append(el('div', { className: 'btns' }, btn('sec', 'Skip', () => reply(a, { allow: false, message: 'The user skipped the question.' })), send)); check()
  return c
}

// ---------- chat list ----------
function drawList() {
  const f = $('search').value.trim().toLowerCase(), box = $('list'), top = box.scrollTop; let day = ''
  const out = el('div')
  const now = new Date().setHours(0, 0, 0, 0)
  for (const s of [...list].sort((a, b) => (b.asks > 0) - (a.asks > 0) || b.at - a.at)) {
    if (f && !(s.title + ' ' + s.cwd).toLowerCase().includes(f) && !inText?.has(s.id)) continue
    if (!f && !!s.archived !== showOld) continue
    const d = s.asks ? 'Needs you' : s.at >= now ? 'Today' : s.at >= now - 864e5 ? 'Yesterday' : s.at >= now - 7 * 864e5 ? 'Past week' : 'Older'
    if (d !== day) out.append(el('h3', { textContent: day = d }))
    const b = el('button', { className: 'row1' + (s.unread ? ' un' : ''), onclick: () => { side(false); openChat(s.id) } }, el('div', { className: 't' }, el('span', { textContent: s.title }), s.asks || s.busy || s.jobs || s.unread ? el('i', { textContent: s.asks ? 'Waiting' : s.busy || s.jobs ? 'Working' : 'New' }) : null), el('small', { textContent: short(s.cwd) + (s.where ? ` · open in ${s.where}` : '') }))
    if (s.id === id) b.setAttribute('aria-current', 'true')
    const dots = el('button', { className: 'ic', onclick: () => chatSheet(s) }, icon('M5 12h.01M12 12h.01M19 12h.01')); dots.setAttribute('aria-label', 'Options for ' + s.title)
    out.append(idOf(s.id, 'div', { className: 'r' }, b, dots))
  }
  if (!f) { const n = list.filter(s => s.archived).length; if (n || showOld) out.append(el('button', { className: 'more', textContent: showOld ? 'Back to current chats' : `Archived (${n})`, onclick: () => { showOld = !showOld; drawList() } })) }
  if (!out.children.length) out.append(el('h3', { textContent: f ? 'No chats match' : 'No chats yet' }))
  fill(box, [...out.childNodes])
  const wants = list.filter(s => s.asks).length; try { wants ? navigator.setAppBadge?.(wants)?.catch(() => {}) : navigator.clearAppBadge?.()?.catch(() => {}) } catch {}
  box.scrollTop = top; $('dot').hidden = !list.some(s => (s.asks || s.unread) && s.id !== id)
}
let findT; $('search').oninput = () => { inText = null; drawList(); clearTimeout(findT); const q = $('search').value.trim(); if (q.length > 2) findT = setTimeout(async () => { try { const r = await req('search', { q }); if ($('search').value.trim() === q) { inText = new Set(r); drawList() } } catch {} }, 350) }
const side = o => { document.body.classList.toggle('side', o); if (o) { tx({ t: 'list' }); document.activeElement?.blur() } }
// On a laptop the chat list can be folded away. The choice is kept in this browser.
const roomy = matchMedia('(min-width:1000px)')
function fold(o, focus = true) { store.set('slim', o); document.documentElement.classList.toggle('slim', o); if (o) document.body.classList.remove('side'); else tx({ t: 'list' }); if (focus) $(o ? 'menu' : 'fold').focus({ preventScroll: true }) }
$('fold').onclick = () => fold(true)
addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'b' && roomy.matches && !document.querySelector('dialog[open]')) { e.preventDefault(); fold(!store.get('slim', false), false) } })
$('menu').onclick = () => roomy.matches ? fold(false) : side(true); $('scrim').onclick = () => { side(false); if (!wide.matches) showFiles(false) }

function reset() { jobs = []; drawJobs();  shownChat = null; picked = false;  store.set('draft.' + (id || 'new'), $('text').value); asks = []; commands = []; tools.clear(); partial = null; st = {}; where = null; loaded = 0; stick = true; pics = []; files = []; marks = []; $('cards').replaceChildren(); $('live').replaceChildren(); drawPics() }
function openChat(to, push = true) {
  M?.chat()
  reset(); id = to; title = list.find(x => x.id === to)?.title || ''; picks(); clearNotes()
  $('log').replaceChildren(el('div', { className: 'note', textContent: 'Loading…' })); tail()
  if (push) history.pushState({ chat: 1 }, '', '#' + to)
  $('text').value = store.get('draft.' + to, ''); grow(); tx({ t: 'open', id: to }); loadMarks(); drawList(); paint()
}
function newChat(push = true) {
  M?.chat()
  reset(); id = null; title = ''; cwd = store.get('cwd', '~'); picks(); matchVs(); tx({ t: 'leave' }); probe(); side(false)
  if (push && location.hash) history.pushState({}, '', location.pathname)
  $('text').value = store.get('draft.new', ''); grow(); hello(); drawList(); paint()
}
$('new').onclick = $('new2').onclick = $('home').onclick = () => newChat()
addEventListener('popstate', () => { side(false); close(); const h = location.hash.slice(1); h ? openChat(h, false) : newChat(false) })

// ---------- bottom sheets ----------
// A panel opened from the message bar grows out of the bar itself. Others open over the page.
let panel = null, inBar = false, closing = false
const body = () => $(panel === 'bar' ? 'dockin' : 'sheetin'), scroller = () => $(panel === 'bar' ? 'dockin' : 'sheet')
let flowing = null
// The parts of the bar glide to their new places instead of jumping; parts that come or go fade. Places are counted from the bar's lower left corner.
const parts = b => { const q = b.getBoundingClientRect(), m = new Map(); if (still()) return m; for (const n of b.querySelectorAll(':scope>textarea,.row>:not(.sp)')) if (n.getClientRects().length) { const r = n.getBoundingClientRect(); m.set(n, { x: r.left - q.left, y: r.top - q.bottom, w: r.width, h: r.height }) } return m }
function glide(b, was) {
  if (!was.size) return; for (const g of b.querySelectorAll('.ghost')) g.remove()
  const now = parts(b), z = b.currentCSSZoom || 1, o = { duration: 350, easing: 'cubic-bezier(.32,.72,0,1)' }
  for (const [n, r] of now) { const a = was.get(n); if (!a) n.animate([{ opacity: 0 }, { opacity: 0, offset: .25 }, { opacity: 1 }], { duration: 350 }); else if (Math.abs(a.x - r.x) + Math.abs(a.y - r.y) > 1) n.animate([{ transform: `translate(${(a.x - r.x) / z}px,${(a.y - r.y) / z}px)` }, { transform: 'none' }], o) }
  for (const [n, a] of was) if (!now.has(n) && n.isConnected && !n.hidden) { const g = n.cloneNode(true); g.removeAttribute('id'); g.classList.add('ghost'); g.inert = true; Object.assign(g.style, { left: a.x / z + 'px', bottom: -(a.y + a.h) / z + 'px', width: a.w / z + 'px', height: a.h / z + 'px' }); b.append(g); g.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards' }).onfinish = () => g.remove() }
}
function flow(change, end, shut) {
  const b = $('box'), h0 = b.getBoundingClientRect().height, was = parts(b); flowing?.cancel(); flowing = null; b.classList.remove('flow')
  change(); const h1 = shut ? shut() : b.offsetHeight; if (!shut) glide(b, was)
  const fin = () => { flowing = null; b.classList.remove('flow'); end?.(); foot() }
  if (still() || Math.abs(h0 - h1) < 1) return fin()
  b.classList.add('flow'); flowing = b.animate([{ height: h0 + 'px' }, { height: h1 + 'px' }], { duration: 350, easing: 'cubic-bezier(.2,.8,.2,1)' }); flowing.onfinish = fin
}
let sheetNow = '', fading = null
// The fade of a closing panel must never outlive it: another panel may open before it is over.
const unfade = () => { fading?.cancel(); fading = null }
function sheet(t, ...kids) {
  sheetNow = t
  menuDraw = null; kids = kids.filter(Boolean); closing = false
  if (inBar || panel === 'bar') {
    const same = panel === 'bar' && $('dockhead').dataset.t === t, x = el('button', { className: 'ic', onclick: close }, icon('M6 6l12 12M18 6L6 18')); x.setAttribute('aria-label', 'Close')
    const find = kids.filter(k => k.matches('.find')), rest = kids.filter(k => !find.includes(k) && !k.shut)
    panel = 'bar'; unfade(); $('dock').classList.remove('out')
    flow(() => { $('cmds').hidden = true; $('dock').hidden = false; $('dockhead').dataset.t = t; $('dockhead').replaceChildren(el('div', { className: 'dt' }, el('h2', { textContent: t }), x), ...find); $('dockin').replaceChildren(...rest); if (!same) { $('dockin').scrollTop = 0; $('dock').classList.remove('in'); void $('dock').offsetWidth; $('dock').classList.add('in') } })
    document.body.classList.add('docked')
  } else {
    panel = 'page'; $('sheetin').replaceChildren(el('h2', { textContent: t }), ...kids); if (!$('sheet').open) { $('sheet').showModal(); document.activeElement?.blur() } $('sheet').scrollTop = 0
  }
}
function close() {
  if ($('set').open) $('set').close()
  if (panel === 'page') { panel = null; if ($('sheet').open) $('sheet').close() }
  // Another panel may follow in the same tap, so the bar only shrinks if none does.
  else if (panel === 'bar' && !closing) { closing = true; queueMicrotask(() => { if (closing) shrink() }) }
}
function shrink() {
  closing = false; panel = null; menuDraw = null; document.body.classList.remove('docked')
  if ($('dock').contains(document.activeElement)) document.activeElement.blur()
  const d = $('dock'); d.classList.remove('in'); d.classList.add('out')
  const fade = still() ? null : () => d.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 170, fill: 'forwards' }); unfade()
  flow(() => {}, () => { unfade(); d.hidden = true; d.classList.remove('out'); $('dockhead').replaceChildren(); $('dockin').replaceChildren(); delete $('dockhead').dataset.t }, () => { d.hidden = true; const h = $('box').offsetHeight; d.hidden = false; fading = fade?.(); return h })
}
const fromBar = (name, f) => { if (panel === 'bar' && $('dockhead').dataset.from === name) return close(); inBar = true; try { f() } finally { inBar = false } $('dockhead').dataset.from = name }
$('sheet').onclick = e => { if (e.target === $('sheet')) close() }
$('sheet').addEventListener('close', () => { if ($('sheet').open) return; if (panel === 'page') panel = null; setTimeout(() => { if (!$('sheet').open) $('sheetin').replaceChildren() }, still() ? 0 : 320) })
document.addEventListener('pointerdown', e => { if (panel === 'bar' && !$('box').contains(e.target) && !$('sheet').open) close() })
addEventListener('keydown', e => { if (e.key === 'Escape' && panel === 'bar') { e.stopPropagation(); e.preventDefault(); close(); T.focus() } }, true)
const shut = () => Object.assign(btn('sec', 'Close', close), { shut: true })
const opt = (t, d, sel, f) => { const b = el('button', { className: 'opt', onclick: () => { close(); f() } }, t, d ? el('small', { textContent: d }) : null); b.setAttribute('aria-pressed', sel); return b }
const modeSheet = () => sheet('Permissions', ...Object.entries(MODES).map(([k, [t, d]]) => opt(t, d, k === mode, () => k === 'bypassPermissions' && mode !== k ? askBypass() : setMode(k))))
$('mode').onclick = () => fromBar('mode', modeSheet)
function setMode(k) { mode = k; if (k !== 'bypassPermissions') store.set('mode', k); if (st.live) tx({ t: 'mode', id, mode: k }); paint() }
function askBypass() { sheet('Turn on Bypass?', el('p', { textContent: 'Claude will run any command and change any file on this box without asking, including deleting things or pushing code. Text in a web page or file could also trick it into doing harm. It stays on for this chat until you change it.' }), btn('sec danger', 'Turn on for this chat', () => { close(); setMode('bypassPermissions') }), btn('pri', 'Cancel', close)) }
const EFFORT = { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max' }
const info = v => models.find(m => (m.value === 'default' ? '' : m.value) === v) || (v ? models.find(m => m.full === v && m.value !== 'default') : undefined)
// A readable name for a model that is not in the list: claude-opus-5-5 is Opus 5.5.
const nice = m => { const x = String(m).match(/^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-|$)/); return x ? `${x[1][0].toUpperCase() + x[1].slice(1)} ${x[2]}${x[3] ? '.' + x[3] : ''}` : m }
const toggle = (t, d, on, f, off) => { const b = el('button', { className: 'tog', disabled: !!off, onclick: () => f(!on) }, el('span', {}, t, d ? el('small', { textContent: d }) : null), el('i')); b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', on); return b }
const keepOpen = (t, d, sel, f) => { const b = opt(t, d, sel, () => {}); b.onclick = f; return b }
let picked = false
function tune(ch, quiet) {
  const before = model
  if ('model' in ch) { model = ch.model; if (!('effort' in ch) && matching()) effort = vsEffort(model) || effort }
  if ('effort' in ch) effort = ch.effort
  if ('fast' in ch) fast = ch.fast
  const m = info(model)
  if (m && effort && !m.efforts.includes(effort)) effort = ''
  if (m && !m.fast) fast = false
  if ('think' in ch) think = ch.think
  if (m && !m.thinkOff) think = true
  picked = true
  if (!matching()) { store.set('model', model); store.set('effort', effort); store.set('fast', fast); store.set('think', think) }
  if (st.live) tx({ t: 'tune', id, model, effort, fast, think })
  paint(); if (panel && body().querySelector('.models') && (!quiet || before !== model)) modelSheet()
}
const SAY = { '': 'Claude Code decides', low: 'Quick and light', medium: 'Balanced', high: 'For hard problems', xhigh: 'Long and careful', max: 'Slowest, uses the most' }
// The effort slider. It follows the finger, then settles on the nearest step.
function effortBar(m) {
  const all = m.efforts, n = all.length - 1, name = el('b'), say = el('small'), dots = all.map((_, i) => { const d = el('i', { className: 'dot' }); d.style.setProperty('--at', i / n); return d })
  const sparks = el('i', { className: 'sparks' }, ...Array.from({ length: 9 }, (_, k) => { const x = el('b'); x.style.setProperty('--sx', (6 + k * 11) % 97 + '%'); x.style.setProperty('--sd', (.9 + (k * 37 % 10) / 10).toFixed(2) + 's'); x.style.setProperty('--sdl', (-(k * 0.29)).toFixed(2) + 's'); return x }))
  const thumb = el('div', { className: 'thumb' }), rail = el('div', { className: 'rail' }, thumb), bar = el('div', { className: 'eff', tabIndex: 0 }, el('i', { className: 'halo' }), el('div', { className: 'fill' }, el('i', { className: 'flow' }), el('i', { className: 'sheen' }), sparks), ...dots, rail), reset = btn('mini', 'Use default', () => { set(''); save() })
  bar.setAttribute('role', 'slider'); bar.setAttribute('aria-label', 'Thinking effort'); bar.setAttribute('aria-valuemin', 0); bar.setAttribute('aria-valuemax', n)
  let cur = effort, t
  const shown = () => cur || all[0]
  // The finger moves two finished layers. The light changes only when a step is passed, by playing the same movements faster.
  let step = -1; const at = p => { bar.style.setProperty('--p', p) }
  const light = p => { if (p === step) return; step = p; bar.style.setProperty('--l', p); const go = () => { for (const x of bar.getAnimations({ subtree: true })) if (x.animationName) x.updatePlaybackRate(3 / (3 - p * 2.2)) }; bar.isConnected ? go() : requestAnimationFrame(go) }
  const words = () => { const w = cur ? EFFORT[cur] || cur : 'Default'; if (name.textContent !== w) { if (name.textContent && !still()) thumb.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.18)' }, { transform: 'scale(1)' }], { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' }); name.textContent = w; say.textContent = SAY[cur] || ''; for (const x of [name, say]) if (!still()) x.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' }) }
    const i = all.indexOf(shown()); bar.setAttribute('aria-valuenow', i); bar.setAttribute('aria-valuetext', w); bar.classList.toggle('auto', !cur); bar.classList.toggle('top', i === n && !!cur); dots.forEach((d, k) => d.classList.toggle('on', !!cur && k <= i)); reset.style.visibility = cur ? '' : 'hidden' }
  const set = v => { cur = v; words(); const p = Math.max(0, all.indexOf(shown())) / n; at(p); light(p) }
  const save = () => { clearTimeout(t); t = setTimeout(() => { if (cur !== effort) tune({ effort: cur }, true) }, 200) }
  const from = e => { const b = bar.down?.box || bar.getBoundingClientRect(), k = (b.width / bar.offsetWidth || 1) * 22; return Math.min(1, Math.max(0, (e.clientX - b.left - k) / (b.width - 2 * k))) }
  const drag = e => { bar.classList.remove('auto'); const p = from(e), v = all[Math.round(p * n)]; if (v !== cur) { cur = v; words(); light(all.indexOf(v) / n); navigator.vibrate?.(8) } at(p) }
  bar.onpointerdown = e => { if (e.button) return; bar.setPointerCapture(e.pointerId); bar.down = { x: e.clientX, moved: false, box: bar.getBoundingClientRect() } }
  bar.onpointermove = e => { if (!bar.down) return; if (!bar.down.moved && Math.abs(e.clientX - bar.down.x) < 5) return; bar.down.moved = true; bar.classList.add('drag'); drag(e) }
  bar.onpointerup = e => { if (!bar.down) return; const p = from(e); bar.classList.remove('drag'); bar.down = null; set(all[Math.round(p * n)]); save() }
  bar.onpointercancel = () => { if (!bar.down) return; const moved = bar.down.moved; bar.down = null; bar.classList.remove('drag'); set(cur); if (moved) save() }
  bar.onkeydown = e => { const i = all.indexOf(shown()), to = !cur ? 0 : { ArrowRight: i + 1, ArrowUp: i + 1, ArrowLeft: i - 1, ArrowDown: i - 1, Home: 0, End: n }[e.key]; if (to == null || !/^(Arrow|Home|End)/.test(e.key)) return; e.preventDefault(); set(all[Math.min(n, Math.max(0, to))]); save() }
  set(cur); if (!bar.style.length) at(0)
  const box = el('div', { className: 'think-set' }, el('div', { className: 'eh' }, el('span', {}, name, say), reset), bar, el('div', { className: 'ends' }, el('span', { textContent: 'Faster' }), el('span', { textContent: 'Smarter' })))
  box.steps = all.join(); box.sync = () => { if (!bar.down && cur !== effort) { clearTimeout(t); set(effort) } }; return box
}
// The models as a wheel: turn it, and the one in the middle is used. It has no end: the list is there three times, and at rest the wheel
// goes back to the middle one without anything to see.
function wheel(l) {
  const w = el('div', { className: 'wheel', tabIndex: 0 }), H = 48, N = l.length, about = el('p', { className: 'wabout' }), mod = i => (i % N + N) % N; let t = 0, set = false
  const at = () => Math.max(0, l.findIndex(x => x.value === model || !model && x.full && x.full === info('')?.full)), to = i => w.scrollTo({ top: i * H, behavior: still() ? 'auto' : 'smooth' })
  w.append(...[0, 1, 2].flatMap(c => l.map((x, i) => { const b = el('button', { textContent: x.name, tabIndex: -1, onclick: () => to(c * N + i) }); if (c !== 1) b.setAttribute('aria-hidden', true); return b }))); w.setAttribute('role', 'listbox'); w.setAttribute('aria-label', 'Model')
  const turn = () => { const p = w.scrollTop / H; [...w.children].forEach((b, i) => { const d = i - p, a = Math.min(1, Math.abs(d) / 2.6); if (a === 1 && b.far) return; b.far = a === 1; b.style.opacity = 1 - a * .85; b.style.transform = `perspective(400px) rotateX(${Math.max(-70, Math.min(70, d * -24))}deg) scale(${1 - a * .12})`; b.setAttribute('aria-selected', Math.round(p) === i) })
    const x = l[mod(Math.round(p))], s = x.ends ? `Older model. ${x.description}` : x.value.startsWith('claude-') ? 'Older model' : x.description; if (about.textContent !== s) about.textContent = s }
  const rest = () => { if (!w.offsetHeight) return; const i = Math.round(w.scrollTop / H), c = N + mod(i); if (i !== c && !held) { w.scrollTop += (c - i) * H; turn() } }
  let was = -1, held = false; w.ontouchstart = () => { held = true }; w.ontouchend = w.ontouchcancel = () => { held = false; clearTimeout(t); t = setTimeout(end, 160) }
  const end = () => { rest(); if (pick && pick.value !== l[at()].value) tune({ model: pick.value }) }; let pick = null
  // A closed panel scrolls back to its start by itself; that is not a choice.
  w.onscroll = () => { if (!set || !w.offsetHeight || !panel) return; turn(); const i = Math.round(w.scrollTop / H); pick = l[mod(i)]; if (i !== was) navigator.vibrate?.(4); was = i; clearTimeout(t); t = setTimeout(end, 160) }
  w.onkeydown = e => { const d = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (d) { e.preventDefault(); to(Math.round(w.scrollTop / H) + d) } }
  requestAnimationFrame(() => { w.scrollTop = (N + at()) * H; turn(); requestAnimationFrame(() => { set = true }) }); return el('div', { className: 'wbox' }, about, w)
}
// With the wheel both switches are always there, so the panel keeps its height from model to model.
const modelPair = m => [toggle('Fast', '', !!m?.fast && fast, v => tune({ fast: v }), !m?.fast), toggle('Thinking', '', think, v => tune({ think: v }), !m?.thinkOff)]
const modelOpts = m => M.isApp() ? modelPair(m) : [m?.fast ? toggle('Fast mode', fast && st.live && st.fastState === 'off' ? 'Requested, but Claude Code reports it is off for this chat' : 'Faster replies at a higher usage cost', fast, v => tune({ fast: v })) : null, m?.thinkOff ? toggle('Thinking', 'Claude thinks before it replies', think, v => tune({ think: v })) : null].filter(Boolean)
const thinkPart = m => m?.efforts.length ? effortBar(m) : el('p', { className: 'hint think-none', textContent: 'This model has no effort setting.' })
// With the wheel, the open panel stays as it is: only what depends on the model changes. A slider in your hand is never replaced.
function modelPatch() {
  const b = panel && body(), w = b?.querySelector('.wheel'), old = b?.querySelector('.think-set,.think-none'), opts = b?.querySelector('.mopts'); if (!w || !old || !opts) return false
  const m = info(model), same = (old.steps || '') === (m?.efforts.join() || ''), put = () => { if (!same) old.replaceWith(thinkPart(m)); fill(opts, modelOpts(m)) }
  old.sync?.(); if (same && opts.children.length === modelOpts(m).length || panel !== 'bar') put(); else flow(put); return true
}
function modelSheet() {
  if (M.isApp() && modelPatch()) return
  if (!models.length) { probe(); return sheet('Model', el('p', { textContent: 'Loading models… Try again in a moment.' }), shut()) }
  const open = panel && body().querySelector('.models'), top = open ? scroller().scrollTop : 0, was = open && body().querySelector('details')?.open, m = info(model)
  const row = x => { const v = x.value === 'default' ? '' : x.value, b = keepOpen(x.name, x.description, v === model, () => tune({ model: v })); if (x.full) b.append(el('em', { textContent: x.full })); return b }
  const more = models.filter(x => x.value.startsWith('claude-')), d = el('details', { open: was ?? true }, el('summary', {}, el('span', { textContent: `Older models (${more.length})` })), ...more.map(row))
  sheet('Model', thinkPart(m), M.isApp() ? wheel(models.filter(x => x.value !== 'default')) : null, el('div', { className: 'models' }, ...(M.isApp() ? [] : [...models.filter(x => !more.includes(x)).map(row), more.length ? d : null])),
    el('div', { className: 'mopts' }, ...modelOpts(m)),
    matching() && !M.isApp() ? el('p', { className: 'hint', textContent: 'Changes here apply to this chat. New chats use the model set in VS Code.' }) : null, done())
  scroller().scrollTop = top
}
$('model').onclick = () => fromBar('model', modelSheet)

// ---------- the same model as VS Code ----------
let vs = null, vsAt = 0
const matching = () => store.get('follow', true)
// "claude-opus-5-5" and "opus" can be the same model; prefer the name in the main list.
function known(v) { if (!v) return ''; if (info(v)) return v; const bare = v.replace(/\[1m\]$/, ''), m = models.find(x => x.value !== 'default' && x.full === v) || models.find(x => x.value === bare || x.value !== 'default' && x.full === bare); return m ? m.value : v }
const vsEffort = v => { const full = info(v)?.full || v; return vs?.efforts[full] || vs?.effort || '' }
function matchVs() {
  if (!matching() || picked || st.live || !vs) return
  const l = st.last, useLast = id && l?.model && !(where === 'VS Code' && vsAt > l.at)
  model = known(useLast ? l.model : vs.model); effort = useLast ? l.effort : vsEffort(model); fast = vs.fast; think = vs.think
}

// ---------- notifications ----------
let pushKey = null, reg = null
const canPush = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
const prefs = () => ({ ask: true, done: true, other: false, ...store.get('push', {}) })
const pushOn = () => canPush && store.get('pushOn', false) && Notification.permission === 'granted'
const bell = () => { $('bell').lastElementChild.textContent = pushOn() ? 'On' : 'Off' }
const swReady = canPush ? navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then(r => { reg = r; clearNotes(); return r }) : Promise.reject(new Error('No push'))
swReady.catch(() => {})
if (canPush) navigator.serviceWorker.addEventListener('message', e => { if (e.data?.open && e.data.open !== id) { close(); side(false); openChat(e.data.open) } })
async function clearNotes() { if (reg && !document.hidden && id) for (const x of await reg.getNotifications({ tag: id })) x.close() }
const keyBytes = k => Uint8Array.from(atob(k.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
async function getSub() {
  const r = await swReady, old = await r.pushManager.getSubscription(), key = keyBytes(pushKey)
  if (old) { const k = new Uint8Array(old.options.applicationServerKey || []); if (k.length === key.length && k.every((x, i) => x === key[i])) return old; await old.unsubscribe() }
  return r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
}
// Phones replace subscriptions now and then, so send the current one again on each connection.
async function keepPush() { bell(); if (pushOn()) try { tx({ t: 'subscribe', sub: (await getSub()).toJSON(), prefs: prefs() }) } catch {} }
async function setPush(on, test) {
  try {
    if (on) {
      if (await Notification.requestPermission() !== 'granted') throw new Error('Notifications are blocked for this site. Allow them in the browser settings.')
      const sub = await getSub(); store.set('pushOn', true)
      if (!tx({ t: 'subscribe', sub: sub.toJSON(), prefs: prefs(), test })) toast('Not connected. Try again in a moment.')
    } else { store.set('pushOn', false); const s = await (await swReady).pushManager.getSubscription(); if (s) { tx({ t: 'unsubscribe', endpoint: s.endpoint }); await s.unsubscribe() } }
  } catch (e) { toast(e.message) }
  bell(); if ($('set').open) redraw()
}
function alerts() {
  if (!canPush) return [card(el('p', { className: 'say', textContent: /iPhone|iPad/.test(navigator.userAgent) ? 'On iPhone, notifications work only from the Home Screen. Tap Share, then Add to Home Screen, and open Pocket from there.' : 'This browser does not support notifications.' }))]
  const on = pushOn(), p = prefs(), set = k => v => { store.set('push', { ...p, [k]: v }); keepPush(); redraw() }
  return [card(toggle('Notify this device', 'Works while Pocket is closed', on, v => setPush(v, v)), on ? line('Test', 'Sends one notification now', btn('mini', 'Send a test', () => setPush(true, true))) : null),
    h3('Tell me when'), card(toggle('Claude needs you', 'Permissions, questions and plans', p.ask, set('ask'), !on), toggle('Claude is finished', 'A reply is ready', p.done, set('done'), !on),
      toggle('Chats outside Pocket', 'The same alerts for VS Code and terminal chats', p.other, set('other'), !on))]
}
$('bell').onclick = () => settings('alerts')

// ---------- settings, in the layout of r1ytm and r1e9 ----------
const h3 = t => el('h3', { textContent: t })
const card = (...k) => el('div', { className: 'card' }, ...k.filter(Boolean))
const line = (t, d, ...c) => el('div', { className: 'line' }, el('span', { className: 'lbl' }, t, d ? el('small', { textContent: d }) : null), ...c.filter(Boolean))
function segment(name, options, get, set) {
  const bs = options.map(([v, t]) => el('button', { textContent: t, onclick: () => { set(v); draw(v) } })), d = el('div', { className: 'segm' }, ...bs); d.style.setProperty('--n', options.length); d.setAttribute('role', 'group'); d.setAttribute('aria-label', name)
  const draw = (v = get()) => { const i = Math.max(0, options.findIndex(o => o[0] === v)); d.style.setProperty('--i', i); bs.forEach((b, k) => b.setAttribute('aria-pressed', k === i)) }
  draw(); return d
}
const flip = (t, d, get, set) => { const b = toggle(t, d, get(), () => { const v = !get(); set(v); b.setAttribute('aria-checked', v) }); return b }
// A slider that changes the page while it moves.
function range(t, get, set, min, max, step, unit) {
  const val = el('span', { className: 'val' }), inp = el('input', { type: 'range', min, max, step, value: get() }); inp.setAttribute('aria-label', t)
  const show = () => { val.textContent = inp.value + unit; inp.style.setProperty('--p', (inp.value - min) / (max - min) * 100 + '%') }
  inp.oninput = () => { show(); set(+inp.value) }; show()
  return el('div', { className: 'line rng' }, el('span', { className: 'lbl' }, t), val, inp)
}
const pick = (accept, f) => { const i = el('input', { type: 'file', accept }); i.onchange = () => i.files[0] && f(i.files[0]); i.click() }
const isGlass = () => store.get('style', 'app') === 'r1ytm'
// Change the look: the page fades to the new colours.
const look = (k, v, again) => { const go = () => { store.set(k, v); applyTheme(); if (again) redraw() }; document.startViewTransition && !still() ? document.startViewTransition(go) : go() }
const part = (k, d) => ({ ...d, ...store.get(k, {}) })
// Modern has glass too, when it is switched on.
const isModern = () => store.get('style', 'app') === 'app', frosted = () => 'glass' in document.documentElement.dataset, frost = () => flip('Glass', '', frosted, v => { look('mglass', v, true) })
const glassOnly = () => isGlass() ? null : isModern() ? card(frost()) : card(line('Not in the Classic design', '', btn('mini', 'Use r1ytm', () => { store.set('colour', null); look('style', 'r1ytm', true) })))

// A small Pocket in the colours of a theme.
function preview(key) {
  const p = LOOK.palette(key, false), v = el('span', { className: 'pv' })
  v.style.background = (p.glow.length ? p.glow.slice(0, 3).map((g, i) => `radial-gradient(circle at ${[15, 90, 60][i]}% ${[10, 30, 110][i]}%,${g},transparent 62%)`).join(',') + ',' : '') + p.base
  const box = (c, css) => { const i = el('i', { className: c }); Object.assign(i.style, css); v.append(i); return i }
  box('u', { background: p.glass ? 'rgb(255 255 255/.14)' : p.user })
  box('t1', { background: p.text, opacity: .55 }); box('t2', { background: p.text, opacity: .35 })
  const bar = box('b', { background: p.glass ? 'rgb(40 40 40/.55)' : p.card, borderColor: p.glass ? 'rgb(255 255 255/.16)' : p.line })
  const go = el('i', { className: 'go' }); go.style.background = p.accent; bar.append(go)
  return v
}
function themesPage() {
  const glass = isGlass(), cur = LOOK.palette().key, tiles = el('div', { className: 'tiles' })
  for (const [k, [n]] of Object.entries(LOOK.COLOURS)) {
    const t = el('button', { className: 'tile' + (k === cur ? ' on' : ''), onclick: () => { for (const x of tiles.children) x.classList.toggle('on', x === t); look('colour', k, true) } }, preview(k), el('span', { className: 'nm', textContent: n }))
    t.setAttribute('aria-pressed', k === cur); tiles.append(t)
  }
  const p = LOOK.palette(), mine = store.get('colors', {})
  const colour = (k, n, d) => {
    const undo = btn('mini plain', 'Reset', () => { const c = { ...store.get('colors', {}) }; delete c[k]; look('colors', c, true) }), inp = el('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(p[k]) ? p[k] : '#808080' })
    undo.style.visibility = mine[k] ? '' : 'hidden'; inp.setAttribute('aria-label', n)
    inp.oninput = () => { store.set('colors', { ...store.get('colors', {}), [k]: inp.value }); applyTheme(); undo.style.visibility = '' }
    return line(n, d, el('div', { className: 'cols' }, undo, inp))
  }
  return [card(line('Design', '', segment('Design', [['app', 'Modern'], ['claude', 'Classic'], ['r1ytm', 'r1ytm']], () => store.get('style', 'app'), v => { store.set('colour', null); look('style', v, true) })),
      glass ? null : line('Brightness', '', segment('Brightness', [['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']], () => store.get('theme', 'auto'), v => look('theme', v, true))),
      isModern() ? frost() : null, flip('Pure black', '', () => store.get('oled', false), v => look('oled', v, true))),
    h3('Colour themes'), card(tiles),
    h3('Your colours'), card(colour('accent', 'Accent', ''), colour('text', 'Text', ''), colour('tint', glass ? 'Glass tint' : 'Surfaces', ''), colour('base', 'Page', ''))]
}
function glassPage() {
  const g = (k, v) => { store.set('glass', { ...part('glass', LOOK.GLASS), [k]: v }); applyTheme() }, G = part('glass', LOOK.GLASS)
  const c = card(range('Opacity', () => G.alpha, v => g('alpha', v), 10, 95, 1, '%'), range('Blur', () => G.blur, v => g('blur', v), 0, 60, 1, 'px'), range('Colour boost', () => G.sat, v => g('sat', v), 100, 240, 5, '%'),
    range('Edge light', () => G.rim, v => g('rim', v), 0, 40, 1, '%'), isModern() ? null : range('Corner radius', () => G.radius, v => g('radius', v), 6, 30, 1, 'px'), line('Default glass', '', btn('mini', 'Reset', () => look('glass', {}, true))))
  if (!isGlass() && !frosted()) c.classList.add('dim')
  return [glassOnly(), c]
}
function fontsPage() {
  const slot = (title, key, list, sample) => {
    const body = el('div'), f = () => store.get('fonts', {})[key] || { kind: 'default', name: '' }
    const save = v => { store.set('fonts', { ...store.get('fonts', {}), [key]: v }); applyTheme() }
    const file = () => pick('.ttf,.otf,.woff,.woff2', async x => { try { await LOOK.setFont(key, x); render(); seg.redraw() } catch { toast('That is not a font file the browser can read') } })
    const note = el('small', { className: 'note' }), demo = el('div', { className: 'demo', textContent: sample })
    demo.style.fontFamily = `var(${{ ui: '--sans', read: '--serif', code: '--mono' }[key]})`
    note.dataset.slot = key; const tellNote = () => { note.textContent = LOOK.status[key] || '' }
    const render = () => {
      const k = f().kind, rows = []
      if (k === 'google' || k === 'device') {
        const inp = el('input', { type: 'text', className: 'txt', value: f().name, spellcheck: false, placeholder: k === 'google' ? `A Google font, such as ${list[0]}` : 'A font installed on this device' }); inp.setAttribute('aria-label', title + ' font name')
        if (k === 'google') { const dl = el('datalist', { id: 'fl-' + key }, ...list.map(n => el('option', { value: n }))); inp.setAttribute('list', dl.id); rows.push(dl) }
        const commit = () => { const n = inp.value.trim().slice(0, 48); if (n !== f().name) save({ kind: k, name: n }) }
        inp.onchange = commit; inp.oninput = e => { if (!e.inputType || e.inputType === 'insertReplacementText') commit() }
        const browse = k === 'google' ? el('a', { className: 'mini', href: 'https://fonts.google.com/', target: '_blank', rel: 'noopener noreferrer', textContent: 'Browse' }) : null
        rows.unshift(el('div', { className: 'line' }, inp, browse))
      } else if (k === 'file') rows.push(line(f().name || 'No file', '', btn('mini', 'Change', file)))
      body.replaceChildren(...rows, el('div', { className: 'it' }, demo, note)); tellNote()
    }
    const seg = segment(title, [['default', 'Default'], ['google', 'Google'], ['device', 'Device'], ['file', 'File']], () => f().kind, v => {
      if (v === 'file') { if (f().kind !== 'file') file(); return }
      save({ kind: v, name: v === f().kind ? f().name : '' }); render()
    }); seg.redraw = () => { const i = ['default', 'google', 'device', 'file'].indexOf(f().kind); seg.style.setProperty('--i', i); [...seg.children].forEach((b, n) => b.setAttribute('aria-pressed', n === i)) }
    render(); return [h3(title), card(el('div', { className: 'line' }, seg), body)]
  }
  return [...slot('Interface', 'ui', LOOK.GOOGLE, 'Menus, buttons and your messages'), ...slot('Replies', 'read', LOOK.GOOGLE, 'Claude’s answers read in this font'), ...slot('Code', 'code', LOOK.GOOGLE_CODE, 'const answer = 42 // code blocks'),
    ]
}
function bgPage() {
  const B = () => part('bg', LOOK.BG), set = (k, v, again) => { store.set('bg', { ...B(), [k]: v }); applyTheme(); if (again) render() }
  const img = () => pick('image/*', async f => { try { await LOOK.setImage(f); render(); seg.redraw() } catch { toast('Could not read that picture') } })
  const body = el('div')
  const render = () => {
    const b = B(), rows = []
    if (b.kind === 'color') { const i = el('input', { type: 'color', value: b.color }); i.setAttribute('aria-label', 'Background colour'); i.oninput = () => set('color', i.value); rows.push(line('Colour', '', i)) }
    else if (b.kind === 'glows') rows.push(line('Glow colours', '', el('div', { className: 'cols' }, ...b.glows.map((c, n) => { const i = el('input', { type: 'color', value: c }); i.setAttribute('aria-label', `Glow ${n + 1}`); i.oninput = () => { const g = [...B().glows]; g[n] = i.value; set('glows', g) }; return i }))))
    else if (b.kind === 'image') rows.push(line(b.name || 'Picture', '', btn('mini', 'Change', img)), range('Dim', () => b.dim, v => set('dim', v), 0, 90, 1, '%'), range('Blur', () => b.blur, v => set('blur', v), 0, 60, 1, 'px'))
    else rows.push(el('small', { className: 'note it', textContent: isGlass() ? `The glows of ${LOOK.palette().name}` : 'Plain' }))
    body.replaceChildren(...rows)
  }
  const seg = segment('Background', [['theme', 'Theme'], ['color', 'Colour'], ['glows', 'Glows'], ['image', 'Picture']], () => B().kind, v => { if (v === 'image' && !B().name) return img(); look('bg', { ...B(), kind: v }); render() })
  seg.redraw = () => { const i = ['theme', 'color', 'glows', 'image'].indexOf(B().kind); seg.style.setProperty('--i', i); [...seg.children].forEach((b, n) => b.setAttribute('aria-pressed', n === i)) }
  render()
  const c = card(el('div', { className: 'line' }, seg), body); const no = store.get('style', 'app') === 'claude'; if (no) c.classList.add('dim')
  return [no ? card(line('Not in the Classic design', '', btn('mini', 'Use Modern', () => look('style', 'app', true)))) : null, c]
}
function layoutPage() {
  const set = (k, v) => { store.set(k, v); applyTheme() }
  return [h3('Files'), card(line('Position', '', segment('Where files open', [['left', 'Left'], ['right', 'Right'], ['popup', 'Popup']], filesPos, v => { const was = filesOn; if (was) showFiles(false); store.set('filesPos', v); document.body.dataset.files = v; if (was && v !== 'popup') openFiles() })), flip('Hidden files', '', () => store.get('hidden', false), v => { store.set('hidden', v); if (filesOn) filesSheet(filesAt) })),
    h3('Sizes'), card(
      line('Text', '', segment('Text size', [['s', 'Small'], ['m', 'Normal'], ['l', 'Large'], ['x', 'Huge']], () => store.get('textSize', 'm'), v => set('textSize', v))),
      line('Code', '', segment('Code size', [['s', 'Small'], ['m', 'Normal'], ['l', 'Large'], ['x', 'Huge']], () => store.get('codeSize', 'm'), v => set('codeSize', v))),
      line('Interface', '', segment('Interface size', [['s', 'Small'], ['m', 'Normal'], ['l', 'Large'], ['x', 'Huge']], () => store.get('uiSize', 'm'), v => { set('uiSize', v); vh = 0; fit() })),
      line('Chat width', '', segment('Chat width', [['n', 'Narrow'], ['m', 'Normal'], ['w', 'Wide'], ['f', 'Full']], () => store.get('chatWidth', 'm'), v => set('chatWidth', v)))),
    h3('Phone'), card(flip('Tab bar', '', () => store.get('tabBar', true), v => { set('tabBar', v); foot() }), line('Status bar', '', segment('Status bar', [['shadow', 'Shadow'], ['glass', 'Glass'], ['clear', 'Clear']], () => store.get('sbar', 'shadow'), v => set('sbar', v)))),
    h3('Chat'), card(flip('Hide the chat list', '', () => store.get('slim', false), v => set('slim', v)), flip('Always centre the message bar', 'Keeps it in the middle of the screen when sidebars are open', () => store.get('centre', false), v => set('centre', v)), flip('Shade behind the header', '', () => store.get('shade', true), v => { set('shade', v); pin() }), flip('Keep the prompt in view', '', () => store.get('pinPrompt', true), v => { set('pinPrompt', v); pin() }), flip('Focus view', 'Hide thinking and tool steps', () => store.get('focus', false), v => set('focus', v)),
      line('Animations', '', segment('Animations', [['auto', 'System'], ['on', 'On'], ['off', 'Off']], () => store.get('motion', 'auto'), v => set('motion', v))),
      line('Frame rate', '', segment('Frame rate', [['auto', 'Auto'], ['high', 'High'], ['60', '60 Hz']], () => store.get('rate', 'auto'), v => { store.set('rate', v); M.setRate() })),
      line('Battery saver', '', segment('Battery saver', [['off', 'Off'], ...(M.canTell ? [['auto', 'Auto']] : []), ['on', 'On']], () => { const v = store.get('saver', 'auto'); return v === 'auto' && !M.canTell ? 'off' : v }, v => { store.set('saver', v); M.setSaver(true) }))),
    h3('Model'), card(flip('Match VS Code', '', matching, v => { store.set('follow', v); if (v) { picked = false; matchVs() } else if (!st.live) { store.set('model', model); store.set('effort', effort); store.set('fast', fast); store.set('think', think) } paint() }))]
}
const PAGES = [['themes', 'Themes', themesPage], ['glass', 'Glass', glassPage], ['fonts', 'Fonts', fontsPage], ['background', 'Background', bgPage], ['layout', 'Layout', layoutPage], ['connectors', 'Connectors', () => M.connectors()], ['alerts', 'Alerts', alerts]]
let setPage = 'themes', pageT = 0
function redraw() { if ($('set').open) drawPage(true) }
function drawPage(keep) {
  const pane = $('setin').querySelector('.pane'), y = pane.scrollTop, [k, n, f] = PAGES.find(p => p[0] === setPage)
  for (const b of $('setin').querySelectorAll('.snav button')) { b.classList.toggle('on', b.dataset.k === k); b.setAttribute('aria-current', b.dataset.k === k ? 'page' : 'false'); if (b.dataset.k === k) b.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }
  const put = () => { pane.replaceChildren(el('h2', { textContent: n }), ...f().filter(Boolean)); pane.scrollTop = keep ? y : 0; if (!keep) { pane.classList.remove('in'); void pane.offsetWidth; pane.classList.add('in') } }
  clearTimeout(pageT); if (keep || still() || !$('set').open || !pane.children.length) return put()
  pane.classList.remove('in'); pane.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 90, fill: 'forwards' }).onfinish = e => { put(); e.target.cancel() }
}
// Fetch every part of the page anew, past any cache, and load it.
async function freshPage() { await Promise.all([...document.scripts].map(s => s.src).concat(new URL('app.css', location.href).href, new URL('more.js', location.href).href).filter(Boolean).map(u => fetch(u, { cache: 'reload' }).catch(() => {}))); location.reload() }
function settings(page = setPage) {
  if (page === 'look') page = 'themes'
  const fresh = !$('set').open; setPage = page
  if (fresh) { close(); side(false) }
  if (fresh || !$('setin').querySelector('.snav')) {
    const x = el('button', { className: 'ic', onclick: close }, icon('M6 6l12 12M18 6L6 18')); x.setAttribute('aria-label', 'Close settings')
    const again = el('button', { className: 'ic', onclick: () => { again.classList.add('spin'); freshPage() } }, icon('M20 11a8 8 0 1 0-2.300 6.300M20 5v6h-6')); again.setAttribute('aria-label', 'Reload Pocket'); again.title = 'Reload Pocket'
    const logo = icon('M3 17v2h6v-2H3zM3 5v2h10V5H3zm10 16v-2h8v-2h-8v-2h-2v6h2zM7 9v2H3v2h4v2h2V9H7zm14 4v-2H11v2h10zm-6-4h2V7h4V5h-4V3h-2v6z'); logo.classList.add('solid')
    let sure = 0; const rs = btn('mini plain', 'Reset look', () => {
      if (!sure) { rs.textContent = 'Tap again to reset'; sure = setTimeout(() => { sure = 0; rs.textContent = 'Reset look' }, 3000); return }
      clearTimeout(sure); sure = 0; rs.textContent = 'Reset look'
      const go = () => { for (const k of ['style', 'theme', 'oled', 'mglass', 'colour', 'colors', 'glass', 'fonts', 'bg']) localStorage.removeItem('pocket.' + k); applyTheme(); redraw() }
      document.startViewTransition && !still() ? document.startViewTransition(go) : go(); toast('Look reset. Your picture and font files are kept')
    })
    $('setin').replaceChildren(el('div', { className: 'shead' }, logo, el('div', { className: 'ttl' }, 'Settings'), again, x),
      el('nav', { className: 'snav' }, ...PAGES.map(([k, n]) => el('button', { textContent: n, onclick: () => { setPage = k; drawPage(false) } }, ))), el('div', { className: 'pane' }), el('div', { className: 'sfoot' }, rs, btn('pri', 'Done', close)))
    $('setin').querySelectorAll('.snav button').forEach((b, i) => { b.dataset.k = PAGES[i][0] })
  }
  drawPage(false)
  if (fresh) { $('set').showModal(); document.activeElement?.blur() }
}
$('gear').onclick = () => settings()
addEventListener('pocket-look', () => { for (const n of $('setin').querySelectorAll('.note[data-slot]')) n.textContent = LOOK.status[n.dataset.slot] || '' })
$('set').onclick = e => { if (e.target === $('set')) close() }
function pickFolder() {
  const set = p => { cwd = p; store.set('cwd', p); commands = []; probe(); hello(); paint() }
  const inp = el('input', { value: short(cwd), autocapitalize: 'off', spellcheck: false }); inp.setAttribute('aria-label', 'Folder path'); inp.setAttribute('autocorrect', 'off')
  const use = btn('pri', 'Use this folder', () => { close(); set(inp.value.trim() || '~') })
  const head = el('h2', { textContent: 'Recent' }); head.style.marginTop = '20px'
  sheet('Folder', inp, use, btn('sec', 'Browse folders', () => openFiles()), head, ...[...new Set(list.map(s => short(s.cwd)))].slice(0, 12).map(p => opt(p, '', p === short(cwd), () => set(p))))
}
$('title').onclick = () => { if (!id) return pickFolder(); chatSheet(list.find(x => x.id === id) || { id, title, cwd }) }

// ---------- composer ----------
const T = $('text')
// The bar grows over the chat, so the chat only makes room for the bar at its normal size.
function foot() { if (flowing || panel === 'bar' || !$('cmds').hidden) return; document.documentElement.style.setProperty('--foot', document.querySelector('footer').offsetHeight + 'px'); if (stick) bottom(); fitHome() }
// On a wide screen the home page fits the window: the two lists give up rows instead of making it scroll a little.
function fitHome() {
  const g = document.querySelector('#homeIn .hgrid'); if (!g) return
  for (const r of g.querySelectorAll('.hrow')) r.hidden = false
  if (innerWidth < 700) return
  const s = $('scroll'), cols = [...g.children]
  while (s.scrollHeight > s.clientHeight + 1) {
    const c = cols.filter(c => c.querySelectorAll('.hrow:not([hidden])').length > 2).sort((a, b) => b.offsetHeight - a.offsetHeight)[0]
    if (!c) break
    [...c.querySelectorAll('.hrow:not([hidden])')].pop().hidden = true
  }
}
addEventListener('resize', fitHome)
function grow() { T.style.height = 'auto'; T.style.height = T.scrollHeight + 'px'; foot(); if (stick) bottom() }
T.oninput = () => { grow(); store.set('draft.' + (id || 'new'), T.value); drawCmds(); paint() }
T.onkeydown = e => { if (e.key === 'Tab' && !e.shiftKey) { const b = $('cmds').hidden ? null : $('cmds').querySelector('button'); if (b || !$('sug').hidden) { e.preventDefault(); (b || $('sug')).click() } return }
  if (e.key === 'Escape') { if (!$('cmds').hidden) flow(() => { $('cmds').hidden = true }); else if (st.busy && st.live) $('stop').click() }
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(hover:hover) and (pointer:fine)').matches) { e.preventDefault(); $('send').click() } }
const put = t => { T.value = t; T.focus(); grow(); store.set('draft.' + (id || 'new'), t); drawCmds(); paint() }
function drawCmds() {
  const m = T.value.match(/^\/([\w:.-]*)$/), box = $('cmds'); let kids = []
  if (m) {
    const f = m[1].toLowerCase(), names = c => [c.name, ...(c.aliases || [])].map(x => x.toLowerCase())
    const rank = c => { const ns = names(c); return ns.includes(f) ? 0 : ns.some(x => x.startsWith(f)) ? 1 : ns.some(x => x.split(/[:_-]/).some(w => w.startsWith(f))) ? 2 : ns.some(x => x.includes(f)) ? 3 : f.length > 2 && c.description.toLowerCase().includes(f) ? 4 : 9 }
    const hits = commands.map((c, i) => [rank(c), i, c]).filter(x => x[0] < 9).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, 60)
    kids = hits.map(([, , c]) => el('button', { className: 'row1', onclick: () => put(`/${c.name} `) }, `/${c.name} `, c.hint ? el('span', { className: 'arg', textContent: c.hint }) : null, el('small', { textContent: c.description })))
    if (!kids.length) kids = [el('div', { className: 'hint', textContent: commands.length ? 'No matching command' : cmdErr || 'Loading commands…' })]
  } else if (atWord()) { drawAt(); return } else { const c = commands.find(c => T.value === `/${c.name} `); if (c?.hint) kids = [el('div', { className: 'hint', textContent: c.hint })] }
  if (panel === 'bar') { if (!kids.length) return; panel = null; menuDraw = null; $('dock').hidden = true; document.body.classList.remove('docked') }
  if (box.hidden && !kids.length) return
  flow(() => { box.hidden = !kids.length; box.replaceChildren(...kids); box.scrollTop = 0 })
}
$('slash').onclick = () => fromBar('menu', menu)
$('sug').onclick = () => put(st.suggestion)
function go(m) { if (pending) return; m.n = ++n; pending = { n, m }; if (!tx(m)) failSend('Not connected. Your message is still here.'); paint() }
$('send').onclick = () => {
  const text = [T.value.trim(), ...files.map(f => `@"${f.path}"`)].filter(Boolean).join('\n'); if (!text && !pics.length) return
  if (!$('cmds').hidden) flow(() => { $('cmds').hidden = true })
  if (panel === 'bar') close()
  inUse = false; go({ t: 'send', id, cwd, text, mode, model, effort, fast, think, images: pics.map(({ type, data }) => ({ type, data })) })
}
$('stop').onclick = () => tx({ t: 'stop', id })
// In the Modern design on a phone the bar is one line until you use it.
const small = matchMedia('(max-width:999px)'); let inUse = false
function slim() { const on = M?.full() && !inUse && !T.value && !pics.length && !files.length && panel !== 'bar' && $('cmds').hidden; if (on !== $('box').classList.contains('slim')) flow(() => $('box').classList.toggle('slim', !!on)) }
T.addEventListener('focus', () => { inUse = true; slim() }); small.addEventListener('change', () => slim()); addEventListener('pocket-look', () => slim())
document.addEventListener('pointerdown', e => { if (inUse && !$('box').contains(e.target) && !document.querySelector('dialog[open]')) { inUse = false; if (!T.value) T.blur(); setTimeout(slim, 60) } })
$('file').onchange = async e => { const fs = [...e.target.files]; e.target.value = ''; await addPics(fs) }
T.onpaste = e => { const f = [...e.clipboardData.files]; if (f.length) { e.preventDefault(); addAny(f) } }
async function addPics(files) {
  for (const f of files.slice(0, 8 - pics.length)) {
    const url = URL.createObjectURL(f)
    try {
      const im = new Image(); im.src = url; await im.decode()
      const k = Math.min(1, 1568 / Math.max(im.naturalWidth, im.naturalHeight)), cv = el('canvas', { width: Math.round(im.naturalWidth * k), height: Math.round(im.naturalHeight * k) }), x = cv.getContext('2d')
      x.fillStyle = '#fff'; x.fillRect(0, 0, cv.width, cv.height); x.drawImage(im, 0, 0, cv.width, cv.height)
      const d = cv.toDataURL('image/jpeg', .85); pics.push({ type: 'image/jpeg', data: d.split(',')[1], src: d })
    } catch { toast(`Could not read ${f.name}`) }
    URL.revokeObjectURL(url)
  }
  drawPics(); paint()
}
function drawPics() { $('chips').replaceChildren(...files.map(f => { const b = el('button', { textContent: f.name + '  ×', onclick: () => { files = files.filter(x => x !== f); drawPics(); paint() } }); b.setAttribute('aria-label', 'Remove ' + f.name); return b })); $('pics').replaceChildren(...pics.map(p => { const b = el('button', { onclick: () => { pics = pics.filter(x => x !== p); drawPics(); paint() } }, el('img', { src: p.src, alt: '' })); b.setAttribute('aria-label', 'Remove photo'); return b })); slim(); foot() }

// ---------- files in messages ----------
const atWord = () => T.value.slice(0, T.selectionStart).match(/(?:^|\s)@([^\s"]*)$/)
let atN = 0
async function drawAt() {
  const m = atWord(), n = ++atN, box = $('cmds'); if (!m) return
  let r; try { r = await req('files', { cwd, q: m[1] }) } catch (e) { return toast(e.message) }
  if (n !== atN || !atWord()) return
  flow(() => {
    box.replaceChildren(...(r.length ? r.map(f => el('button', { className: 'row1', onclick: () => {
    const end = T.selectionStart, start = end - atWord()[1].length - 1, dir = f.endsWith('/'), w = /\s/.test(f) ? `@"${f}"` : '@' + f
    T.setRangeText(w + (dir ? '' : ' '), start, end, 'end'); T.focus(); T.oninput() } }, f.replace(/\/$/, '').split('/').pop() + (f.endsWith('/') ? '/' : ''), el('small', { textContent: f }))) : [el('div', { className: 'hint', textContent: 'No matching file' })]))
    box.hidden = false; box.scrollTop = 0 })
}
function mention() { close(); const p = T.selectionStart, pre = p && !/\s/.test(T.value[p - 1]) ? ' @' : '@'; T.setRangeText(pre, p, p, 'end'); T.focus(); T.oninput() }
$('add').onclick = () => fromBar('add', addSheet)
const addSheet = () => sheet('Add to your message', opt('Photos', 'From your camera or gallery', false, () => $('file').click()), opt('Files', '', false, () => M.F.ask4(addAny)), opt('A file on the box', 'Search the project folder', false, mention))
$('any').onchange = e => { const f = [...e.target.files]; e.target.value = ''; addAny(f) }
async function addAny(fs) {
  const im = fs.filter(f => /^image\/(png|jpeg|gif|webp|heic|avif)/.test(f.type)); if (im.length) await addPics(im)
  const rest = fs.filter(f => !im.includes(f)); if (rest.length) try { await M.F.send(await req('upDir', {}), rest, (f, path) => { files.push({ name: f.name, path }); drawPics(); paint() }) } catch (e) { toast(e.message) }
  drawPics(); paint(); slim()
}

// ---------- actions on messages ----------
const icon = d => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); s.setAttribute('viewBox', '0 0 24 24'); p.setAttribute('d', d); s.append(p); return s }
const clock = t => { const d = new Date(t), same = d.toDateString() === new Date().toDateString(); return d.toLocaleString([], same ? { hour: 'numeric', minute: '2-digit' } : { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) }
const act = (label, d, f) => { const b = el('button', { onclick: f }, icon(d)); b.setAttribute('aria-label', label); b.title = label; return b }
async function copyText(t) { try { await navigator.clipboard.writeText(t); toast('Copied') } catch { toast('The browser did not allow copying') } }
function quote(t) { const q = t.trim().split('\n').map(l => '> ' + l).join('\n') + '\n\n'; put(q + T.value); T.setSelectionRange(T.value.length, T.value.length) }
const MARK = 'M7 4h10v16l-5-4-5 4z'
function reply1(i) {
  const m = md(i.text), box = el('div', { className: 'msg' }, m), on = marks.some(x => x.text === i.text)
  const star = act('Bookmark', MARK, async () => { try { const n = marks.findIndex(x => x.text === i.text); marks = await req('marks', n < 0 ? { id, add: { text: i.text } } : { id, del: n }); star.classList.toggle('on', n < 0); toast(n < 0 ? 'Bookmarked' : 'Bookmark removed') } catch (e) { toast(e.message) } })
  star.classList.toggle('on', on); star.mark = i.text
  box.append(el('div', { className: 'acts' }, act('Copy', 'M9 9h10v10H9zM5 15V5h10', () => copyText(i.text)), act('Quote in your reply', 'M4 7h16M4 12h16M4 17h9', () => { const s = getSelection(); quote(s.toString() && m.contains(s.anchorNode) ? s.toString() : i.text) }), star, i.u ? act('Continue from here in a new chat', 'M7 4v9a4 4 0 0 0 4 4h6M14 13l4 4-4 4', () => forkAt(i.u)) : null, i.at ? el('span', { textContent: clock(i.at) }) : null))
  return box
}
async function loadMarks() { const at = id; try { const r = await req('marks', { id: at }); if (at !== id) return; marks = r; for (const b of $('log').querySelectorAll('.acts button')) if (b.mark) b.classList.toggle('on', marks.some(x => x.text === b.mark)) } catch {} }
async function forkAt(uuid) { if (st.busy) return toast('Claude is still working. Stop it first, or wait.'); try { const n = await req('fork', { id, uuid }); openChat(n); toast('This is a copy. The original chat is unchanged.') } catch (e) { toast(e.message) } }
function userSheet(i) {
  sheet('Your message', opt('Copy', '', false, () => copyText(i.text)), opt('Use this text again', 'Puts it in the message box', false, () => put(i.text)),
    ...(i.u && id ? [opt('Rewind chat to here', 'Continues in a new chat that ends before this message', false, () => rewind(i, { chat: true })), opt('Rewind files to here', 'Undoes the edits Claude made after this message', false, () => rewind(i, { code: true })), opt('Rewind chat and files', '', false, () => rewind(i, { chat: true, code: true }))] : []), shut())
}
async function rewind(i, o) {
  const a = { id, uuid: i.u, ...o }
  const go2 = async () => { close(); busyToast('Rewinding…'); try {
    const r = await req('rewind', a); $('toast').hidden = true
    if (o.chat) { if (r.fresh) { const c = r.cwd; newChat(); cwd = c; hello(); probe() } else openChat(r.id); put(i.text) }
    toast(o.code ? 'Files restored' : 'The original chat is still in your list') } catch (e) { toast(e.message) } }
  if (!o.code) return go2()
  busyToast('Checking files…')
  try {
    const { files: f } = await req('rewind', { ...a, dry: true }); $('toast').hidden = true
    if (!f.canRewind) return sheet('Files cannot be restored', el('p', { textContent: f.error || 'There is no saved copy from this point.' }), o.chat ? btn('pri', 'Rewind only the chat', () => { close(); rewind(i, { chat: true }) }) : null, shut())
    const n = f.filesChanged?.length || 0
    if (!n) return sheet('No files to restore', el('p', { textContent: 'Claude changed no files with its edit tools after this message.' }), o.chat ? btn('pri', 'Rewind only the chat', () => { close(); rewind(i, { chat: true }) }) : null, shut())
    sheet(`Restore ${n} file${n > 1 ? 's' : ''}?`, el('p', { textContent: 'These files go back to how they were before this message. Later changes to them are lost. Changes made by commands are not undone.' }), el('pre', { textContent: f.filesChanged.join('\n') }), btn('pri', 'Restore', go2), btn('sec', 'Cancel', close))
  } catch (e) { toast(e.message) }
}
const busyToast = t => { toast(t); clearTimeout(tt) }

// ---------- menu ----------
const sect = t => el('h3', { textContent: t })
let menuDraw = null
function menu() {
  const inp = el('input', { type: 'search', placeholder: 'Search actions and commands', autocomplete: 'off' }), box = el('div'); inp.setAttribute('aria-label', 'Search actions and commands')
  const c = !!id, A = [
    ['Message', 'Add photos or files', 'Attach from this device', addSheet, 1], ['Message', 'Mention a file', 'Point Claude at a project file', mention, 1],
    ['Files', 'Browse files', '', () => openFiles(), 1], ['Files', 'Terminal', '', () => M.openTerm(), 1], ['Files', 'Continue in the terminal', 'Opens this chat in Claude Code’s own interface', () => M.newTerm({ chat: id }), c],
    ['Chat', 'New chat', 'Start in the same folder', () => { store.set('cwd', short(cwd)); newChat() }, 1], ['Chat', 'Rewind', 'Go back to an earlier message', rewindList, c], ['Chat', 'Copy this chat', 'Continue in a copy, keep the original', () => forkAt(), c],
    ['Chat', 'Side question', 'Ask without adding to the chat', sideSheet, c], ['Chat', 'Find in this chat', '', findSheet, c], ['Chat', 'Files changed', 'Every edit Claude made in this chat', changesSheet, c], ['Chat', 'Bookmarks', '', marksSheet, c],
    ['Chat', 'Tasks and agents', 'See, stop, or move work to the background', tasksSheet, c], ['Chat', 'Copy last reply', '', () => { const l = [...$('log').querySelectorAll('.acts button')].filter(b => b.mark).pop(); l ? copyText(l.mark) : toast('No reply yet') }, c], ['Chat', 'Export', 'Save or share as a text file', exportChat, c],
    ['Model', 'Model and effort', $('model').textContent, modelSheet, 1], ['Model', 'Permissions', MODES[mode]?.[0] || mode, modeSheet, 1], ['Model', 'Output style', 'How Claude writes its replies', styleSheet, 1], ['Model', 'Context', 'What fills the context window', contextSheet, c], ['Model', 'Compact', 'Summarize older messages to free space', () => { T.value.trim() ? toast('Send or clear your message first') : go({ t: 'send', id, cwd, text: '/compact', mode, model, effort, fast, think, images: [] }) }, c],
    ['Setup', 'Stats', 'Costs, usage and system', () => M.openStats(), 1], ['Setup', 'Account and usage', 'Plan limits and version', usageSheet, 1], ['Setup', 'Connectors', 'MCP servers and claude.ai connectors', () => settings('connectors'), 1], ['Setup', 'Instructions and memory', 'CLAUDE.md and saved notes', memorySheet, 1], ['Setup', 'Permission rules and hooks', '', rulesSheet, 1],
    ['Pocket', 'Settings', 'Themes, colours, fonts, layout', () => settings('look'), 1], ['Pocket', 'Notifications', pushOn() ? 'On' : 'Off', () => settings('alerts'), 1]]
  menuDraw = () => {
    const f = inp.value.trim().toLowerCase().replace(/^\//, ''), kids = []; let g = ''
    for (const [s, t, d, fn, ok] of A) { if (!ok || (f && !(t + ' ' + d).toLowerCase().includes(f))) continue; if (s !== g) kids.push(sect(g = s)); kids.push(el('button', { className: 'row1', onclick: () => { close(); fn() } }, t, d ? el('small', { textContent: d }) : null)) }
    kids.push(sect('Commands'))
    const hits = commands.filter(c => !f || (c.name + ' ' + (c.aliases || []).join(' ') + ' ' + c.description).toLowerCase().includes(f)).sort((a, b) => f ? b.name.toLowerCase().startsWith(f) - a.name.toLowerCase().startsWith(f) : 0)
    for (const c of hits) kids.push(el('button', { className: 'row1', onclick: () => { close(); put(`/${c.name} ` + T.value.replace(/^\/\S*\s*/, '')) } }, '/' + c.name, el('small', { textContent: c.description })))
    if (!commands.length) kids.push(el('div', { className: 'hint', textContent: cmdErr || 'Loading commands…' }), cmdErr ? btn('sec', 'Try again', probe) : '')
    else if (!hits.length) kids.push(el('div', { className: 'hint', textContent: 'No matching command' }))
    box.replaceChildren(...kids)
  }
  inp.oninput = () => menuDraw()
  const draw = menuDraw; sheet('Menu', el('div', { className: 'find' }, inp), box); flow(() => { menuDraw = draw; draw() })
  if (matchMedia('(hover:hover) and (pointer:fine)').matches) inp.focus(); else inp.blur()
  if (!commands.length) probe()
}
// Open a sheet at once, then fill it when the server answers.
async function loadSheet(title, name, a, fill) {
  const wait = el('p', { textContent: 'Loading…' }); sheet(title, wait, shut())
  const draw = async b => { try { const d = await req(name, b); if (panel && sheetNow === title && (body().contains(wait) || b !== a)) fill(d, draw) } catch (e) { wait.isConnected ? wait.textContent = e.message : toast(e.message) } }
  await draw(a)
}
const here = () => id ? { id } : { cwd }
const kv = (a, b) => el('div', { className: 'kv' }, el('span', { textContent: a }), el('span', { textContent: b }))
const bar = p => { const i = el('i'); i.style.width = Math.min(100, p) + '%'; return el('div', { className: 'bar' }, i) }
const num = n => n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1000 ? Math.round(n / 1000) + 'k' : String(n)
const done = () => Object.assign(btn('pri', 'Done', close), { shut: true })
// ---------- file browser ----------
const sizeOf = n => n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(n < 10485760 ? 1 : 0)} MB` : `${(n / 1073741824).toFixed(1)} GB`
const join = (d, n) => (d === '/' ? '' : d) + '/' + n
async function download(p) { try { const u = await req('ticket', { path: p }), a = el('a', { href: u, download: '' }); document.body.append(a); a.click(); a.remove(); toast(`Downloading ${base(p)}`) } catch (e) { toast(e.message) } }
function workIn(p) { close(); side(false); if (!wide.matches) showFiles(false); store.set('cwd', short(p)); newChat(); toast(`New chats start in ${short(p)}`) }
const openDirs = new Set()
const toastDo = (t, label, f) => { toast(t); $('toast').append(btn('tdo', label, () => { $('toast').hidden = true; f() })) }
const mention1 = p => { if (!files.some(f => f.path === p)) files.push({ name: base(p), path: p }); M.chat(); drawPics(); paint() }
async function filesSheet(at = cwd, how = '') {
  const pop = filesPos() === 'popup' && !M.full(), home = pop ? $('sheetin') : $('filesin'), roll = () => pop ? $('sheet') : $('filesin').querySelector('.roll')
  const hidden = store.get('hidden', false), top = home.querySelector('.tree')?.dataset.at === at ? roll().scrollTop : 0
  if (pop && !$('sheet').open) { close(); sheet('Files', el('p', { textContent: 'Loading…' }), shut()) }
  let d; try { d = await req('dir', { path: at, hidden }) } catch (e) { toast(e.message); if (!home.querySelector('.tree')) { if (at !== '~') return filesSheet('~'); pop ? close() : showFiles(false) } return }
  if (pop ? !$('sheet').open : !filesOn && how !== 'early') return
  // The same folder with the same files is already there: leave it alone, so nothing flickers.
  const sig = JSON.stringify([d, hidden, M.full(), M.F.picking, M.F.clip]); if (!pop && how !== 'again' && home.sig === sig && home.querySelector('.tree')) { filesAt = d.path; if (M.full()) M.F.pills(d.path); return }
  const moved = home.querySelector('.tree')?.dataset.at !== d.path; home.sig = pop ? '' : sig
  filesAt = d.path; const back = () => pop ? filesSheet(at) : close(); filesBack = back; const F = M.F
  const rows = d => [...d.rows.map(r => node(join(d.path, r.name), r)), d.rows.length ? null : el('div', { className: 'hint', textContent: 'Empty folder' }), d.more ? el('div', { className: 'hint', textContent: `${d.more} more are not shown` }) : null].filter(Boolean)
  const node = (p, r) => {
    const name = el('span', { className: 'nm', textContent: r.name }), cut = F.clip?.op === 'move' && F.clip.paths.includes(p) ? ' cut' : ''
    if (F.picking) { const b = el('button', { onclick: () => { F.picked.has(p) ? F.picked.delete(p) : F.picked.add(p); b.setAttribute('aria-pressed', F.picked.has(p)); M.full() ? F.pills(d.path) : home.querySelector('.fbar').replaceWith(F.bar(d.path)) } }, el('span', { className: 'tw' }, el('i', { className: 'cb' })), name, el('small', { textContent: r.dir ? 'Folder' : sizeOf(r.size) })); b.setAttribute('aria-pressed', F.picked.has(p)); return el('div', { className: 'node' }, b) }
    const acts = () => sheet(r.name, el('p', { textContent: [short(p), r.file ? sizeOf(r.size) : ''].filter(Boolean).join(' · ') }), ...(r.dir ? [btn('pri', 'Work in this folder', () => workIn(p)), btn('sec', 'Go into this folder', () => { if (!pop) close(); filesSheet(p) })] : [btn('pri', 'Open', () => { back(); fileSheet(p) })]), btn('sec', r.dir ? 'Download as zip' : 'Download', () => { download(p); back() }), ...F.actions(p, r), btn('sec', 'Back', back))
    if (!r.dir) { const g = el('button', { className: 'ic', onclick: () => download(p) }, icon('M12 4v11M7 11l5 5 5-5M5 20h14')); g.setAttribute('aria-label', 'Download ' + r.name); return el('div', { className: 'node' + cut }, el('button', { onclick: acts }, el('span', { className: 'tw' }), name, el('small', { textContent: r.file ? sizeOf(r.size) : r.link ? 'broken link' : 'special file' })), r.file ? g : null) }
    const kids = el('div', { className: 'kids', hidden: true }), b = el('button', {}, el('span', { className: 'tw' }, icon('M9 6l6 6-6 6')), name)
    const show = async o => { b.setAttribute('aria-expanded', o); kids.hidden = !o; o ? openDirs.add(p) : openDirs.delete(p); if (o && !kids.children.length) { kids.replaceChildren(el('div', { className: 'hint', textContent: 'Loading…' })); try { kids.replaceChildren(...rows(await req('dir', { path: p, hidden }))) } catch (e) { kids.replaceChildren(); show(false); toast(/EACCES/.test(e.message) ? 'You do not have permission to open this folder' : e.message) } } }
    b.onclick = () => show(kids.hidden); b.setAttribute('aria-expanded', 'false')
    const more = el('button', { className: 'ic', onclick: acts }, icon('M5 12h.01M12 12h.01M19 12h.01')); more.setAttribute('aria-label', 'Options for folder ' + r.name)
    if (openDirs.has(p)) show(true)
    return el('div', {}, el('div', { className: 'node' + cut }, b, more), kids)
  }
  const inHome = d.path === d.home || d.path.startsWith(d.home + '/'), parts = (inHome ? d.path.slice(d.home.length) : d.path).split('/').filter(Boolean), crumbs = el('div', { className: 'crumbs' })
  const steps = [...(inHome ? [['/', '/'], ['~', d.home]] : [['/', '/']])]; for (const x of parts) steps.push([x, join(steps.at(-1)[1], x)])
  steps.forEach(([n, p], i) => { if (i > (inHome ? 1 : 0)) crumbs.append('›'); crumbs.append(i === steps.length - 1 ? el('b', { textContent: n }) : btn('', n, () => filesSheet(p))) })
  const tree = el('div', { className: 'tree' }, ...rows(d)); tree.dataset.at = d.path; if (moved) tree.classList.add('fresh2')
  const hid = toggle('Hidden files', '', hidden, v => { store.set('hidden', v); filesSheet(d.path) }), work = el('button', { className: 'pri', onclick: () => workIn(d.path), textContent: 'Work here' })
  if (pop) sheet('Files', crumbs, F.bar(d.path), tree, hid, el('div', { className: 'stick' }, el('button', { className: 'sec', onclick: close, textContent: 'Close' }), work))
  else { const x = el('button', { className: 'ic', onclick: () => showFiles(false) }, icon('M6 6l12 12M18 6L6 18')); x.setAttribute('aria-label', 'Close files'); home.replaceChildren(...(M.full() ? [el('i', { className: 'grab' }), el('div', { className: 'sh tools' }, crumbs, x)] : [el('div', { className: 'sh' }, el('h2', { textContent: 'Files' }), x), crumbs, F.bar(d.path)]), el('div', { className: 'roll' }, tree), hid, work) }
  if (M.full()) { F.pills(d.path); crumbs.scrollLeft = crumbs.scrollWidth }
  roll().scrollTop = top
}
// Files sit in a sidebar on the side you choose, or in a popup.
const filesPos = () => store.get('filesPos', 'right'), wide = matchMedia('(min-width:1200px)')
let filesBack = () => {}, filesOn = false, filesAt = '', filesCwd = ''
function showFiles(o) { const was = filesOn; filesOn = o; document.body.classList.toggle('files', o); if (wide.matches) store.set('filesOpen', o); $('tree').setAttribute('aria-expanded', o); if (M.full() && was !== o) M.panel($('files'), o); M.tabs() }
function openFiles(at = cwd) { if (M.view() !== 'chat') M.show('chat'); if (!$('set').open) { side(false); close() } filesCwd = short(cwd); if (filesPos() === 'popup' && !M.full()) return filesSheet(at); if (!$('filesin').children.length) $('filesin').replaceChildren(el('p', { className: 'hint', textContent: 'Loading…' })); showFiles(true); filesSheet(at) }
$('tree').onclick = () => filesOn ? showFiles(false) : openFiles()
document.body.dataset.files = filesPos()
const contextSheet = () => loadSheet('Context', 'context', { id }, c => sheet('Context', el('p', { textContent: `${num(c.total)} of ${num(c.max)} tokens (${Math.round(c.percent)}%)` }), bar(c.percent), ...c.parts.map(p => kv(p.name, num(p.tokens))), c.auto ? el('p', { className: 'hint', textContent: `Older messages are summarized automatically near ${num(c.auto)}.` }) : null, done()))
const usageSheet = () => loadSheet('Account and usage', 'usage', here(), u => sheet('Account and usage', ...(u.limits.length ? u.limits.flatMap(l => [kv(l.name, `${Math.round(l.percent)}%${l.resets ? ', resets ' + clock(l.resets) : ''}`), bar(l.percent)]) : [el('p', { textContent: 'No limits are in use right now.' })]), u.email ? kv('Account', u.email) : null, u.plan ? kv('Plan', u.plan) : null, u.lines ? kv('Lines changed in this run', `+${u.lines[0]} −${u.lines[1]}`) : null, kv('Claude Code', u.version || ''), kv('Folder', short(cwd)), id ? kv('Chat ID', id) : null, done()))
const styleSheet = () => loadSheet('Output style', 'style', here(), function fill(s, draw) { sheet('Output style', ...s.all.map(n => keepOpen(n === 'default' ? 'Default' : n, '', n === s.now, () => draw({ ...here(), set: n }))), el('p', { className: 'hint', textContent: 'Saved for this folder. It applies to new chats and to chats you reopen.' }), done()) })
// ---------- agents and background commands of this chat ----------
let jobs = [], jobsBox = null
const jobLive = j => j.status === 'running', jobKind = j => j.type === 'local_agent' ? j.agent || 'Agent' : j.type === 'local_bash' ? 'Command' : String(j.type || 'Task').replace(/^local_/, '').replaceAll('_', ' ')
const span = ms => { const t = Math.max(0, Math.round(ms / 1000)); return t < 60 ? `${t} s` : t < 3600 ? `${Math.floor(t / 60)} min ${t % 60} s` : `${Math.floor(t / 3600)} h ${Math.floor(t % 3600 / 60)} min` }
const tokens = n => n >= 1e6 ? `${(n / 1e6).toFixed(1)}M tokens` : n >= 1000 ? `${Math.round(n / 1000)}k tokens` : `${n} tokens`
const jobFacts = j => [jobKind(j), jobLive(j) ? span(Date.now() - j.started) : { completed: 'Done', failed: 'Failed', stopped: 'Stopped' }[j.status] + (j.ended > j.started ? ` after ${span(j.ended - j.started)}` : ''), j.uses ? `${j.uses} step${j.uses > 1 ? 's' : ''}` : '', j.tokens ? tokens(j.tokens) : ''].filter(Boolean).join(' · ')
function drawJobs() {
  const on = jobs.filter(jobLive), a = on.filter(j => j.type === 'local_agent').length, c = on.length - a, n = (k, w) => k ? `${k} ${w}${k > 1 ? 's' : ''}` : ''
  if ($('jobs').hidden !== !on.length) { $('jobs').hidden = !on.length; foot() }
  $('jobs').children[0].textContent = on.length; $('jobs').children[1].textContent = `${[n(a, 'agent'), n(c, a ? 'command' : 'background task')].filter(Boolean).join(' and ')} running`
  for (const j of jobs) { const d = j.tool && tools.get(j.tool); if (!d) continue; d.agent ||= j.type === 'local_agent' ? j.id : null
    let t = d.querySelector('summary .prog'); if (jobLive(j) && j.type === 'local_agent') { if (!t) d.firstChild.append(t = el('em', { className: 'prog' })); t.textContent = j.now || 'Starting…' } else t?.remove() }
  if (jobsBox?.isConnected) fillJobs()
}
function fillJobs() {
  const rows = jobsBox.rows, part = (t, l) => l.length ? [jobsBox.heads[t] ??= el('h3', { textContent: t }), ...l.map(j => {
    let r = rows.get(j.id)
    if (!r) { r = el('div', { className: 'x job' }, el('button', { className: 'opt', onclick: () => jobView(j.id, j.about) }, el('span'), el('small', { className: 'now' }), el('small', { className: 'facts' }))); rows.set(j.id, r) }
    const [name, now, facts] = r.firstChild.children, txt = (n, v) => { if (n.textContent !== v) n.textContent = v; n.hidden = !v }
    txt(name, j.about || jobKind(j)); txt(now, jobLive(j) ? j.now || '' : ''); txt(facts, jobFacts(j))
    r.classList.toggle('bad', j.status === 'failed')
    const want = jobLive(j) && st.live, stop = r.querySelector('.sec'); if (want && !stop) r.append(btn('sec', 'Stop', e => stopJob(j.id, e.target))); else if (!want) stop?.remove()
    return r })] : []
  const kids = [...part('Running', jobs.filter(jobLive)), ...part('Finished', jobs.filter(j => !jobLive(j)))]
  if (!kids.length) kids.push(jobsBox.none ??= el('p', { textContent: 'No agents or background commands in this chat yet.' }))
  if (kids.length !== jobsBox.children.length || kids.some((k, i) => k !== jobsBox.children[i])) jobsBox.replaceChildren(...kids)
}
async function stopJob(job, b) { b.disabled = true; b.textContent = 'Stopping…'; try { await req('tasks', { id, stop: job }) } catch (e) { toast(e.message); b.disabled = false; b.textContent = 'Stop' } }
function tasksSheet() {
  jobsBox = Object.assign(el('div', { className: 'jobs' }), { rows: new Map(), heads: {} }); fillJobs()
  sheet('Tasks and agents', jobsBox, st.busy && st.live ? btn('sec', 'Move current work to the background', async () => { try { await req('tasks', { id, background: true }); toast('Moved to the background') } catch (e) { toast(e.message) } }) : null, done())
}
// One agent's transcript or one command's output, followed live while it runs.
function jobView(job, about) {
  const chat = id, find = () => jobs.find(j => j.id === job), out = el('div', { className: 'jobout' }), facts = el('p', { className: 'facts' }), agent = find()?.type !== 'local_bash', kids = []
  let seen = 0, last = null, busy = false
  const stop = find() && jobLive(find()) && st.live ? btn('sec', 'Stop', e => stopJob(job, e.target)) : null
  out.append(el('p', { className: 'hint', textContent: 'Loading…' }))
  sheet(about || 'Task', facts, out, el('div', { className: 'btns' }, btn('sec', 'All tasks', tasksSheet), stop), done())
  const step = async () => {
    if (!out.isConnected || id !== chat) return clearInterval(timer)
    const j = find(); facts.textContent = j ? [jobFacts(j), jobLive(j) ? j.now : ''].filter(Boolean).join(' · ') : ''; if (!j || !jobLive(j)) stop?.remove()
    if (busy || !up || (last === 'over' )) return
    busy = true; const over = !j || !jobLive(j)
    try {
      const d = await req(agent ? 'agent' : 'output', agent ? { id: chat, agent: job } : { id: chat, job }), s = scroller(), low = s.scrollHeight - s.scrollTop - s.clientHeight < 60
      if (!out.isConnected) return
      if (agent) { if (d.length < seen || d.length === 400 || !seen) { out.replaceChildren(); seen = 0 } if (d.length) renderInto(out, d.slice(seen)); else out.replaceChildren(el('p', { className: 'hint', textContent: over ? 'This transcript is not available.' : 'Nothing to show yet.' })); seen = d.length }
      else { const t = d?.text || ''; if (out.was !== t || !out.was) { out.was = t; out.replaceChildren(...(d?.cut ? [el('p', { className: 'hint', textContent: 'Only the end is shown.' })] : []), t ? el('pre', { textContent: t }) : el('p', { className: 'hint', textContent: d ? 'No output yet.' : 'The output is not available.' })) } }
      if (low && !over) s.scrollTop = s.scrollHeight
      if (over) last = 'over'
    } catch (e) { if (!seen && !out.was) out.replaceChildren(el('p', { className: 'hint', textContent: e.message })) } finally { busy = false }
  }
  const timer = setInterval(step, 1500); step()
}
$('jobs').onclick = tasksSheet
setInterval(() => { if (!document.hidden && jobsBox?.isConnected && jobs.some(jobLive)) fillJobs() }, 1000)
function renderInto(box, items) { for (const i of items) if (i.k === 'text') box.append(md(i.text)); else if (i.k === 'user') box.append(el('p', { textContent: i.text })); else if (i.k === 'tool') { const [a, b] = label(i.name, i.input), d = el('details', {}, el('summary', {}, el('b', { textContent: a }), el('span', { textContent: b || '' }))); d.ontoggle = () => { if (d.open && d.children.length < 2) d.append(detail(i.name, i.input)) }; box.append(d) } return box }
const changesSheet = () => loadSheet('Files changed', 'changes', { id }, fs => sheet('Files changed', ...(fs.length ? fs.map(f => { const d = el('details', {}, el('summary', {}, el('b', { textContent: base(f.file) }), el('span', { textContent: `${f.edits.length} edit${f.edits.length > 1 ? 's' : ''}` }))); d.ontoggle = () => { if (d.open && d.children.length < 2) d.append(btn('sec', 'Open file', () => fileSheet(f.file)), ...f.edits.map(e => detail(e.name, e.input))) }; return d }) : [el('p', { textContent: 'Claude has not edited files in this chat. Changes made by commands are not listed.' })]), done()))
const marksSheet = () => loadSheet('Bookmarks', 'marks', { id }, function fill(l, draw) { marks = l; sheet('Bookmarks', ...(l.length ? l.map((m, i) => { const d = el('details', {}, el('summary', {}, el('span', { textContent: m.text.slice(0, 90) }))); d.ontoggle = () => { if (d.open && d.children.length < 2) d.append(md(m.text), btn('sec', 'Remove bookmark', () => draw({ id, del: i }))) }; return d }) : [el('p', { textContent: 'Use the bookmark button under a reply to keep it here.' })]), done()) })
function rewindList() {
  const us = [...$('log').querySelectorAll('.user')].reverse()
  sheet('Rewind', el('p', { textContent: 'Choose the message to go back to.' }), ...(us.length ? us.slice(0, 60).map(u => opt(u.textContent.slice(0, 140) || 'Photo', '', false, () => { u.classList.remove('long'); u.click() })) : [el('p', { textContent: 'No messages yet.' })]), shut())
}
function findSheet() {
  const inp = el('input', { type: 'search', placeholder: 'Words to find' }), box = el('div'); inp.setAttribute('aria-label', 'Words to find'); let t
  inp.oninput = () => { clearTimeout(t); t = setTimeout(async () => { const q = inp.value.trim(); if (!q) return box.replaceChildren(); try { const r = await req('find', { id, q }); if (inp.value.trim() !== q) return
    box.replaceChildren(...(r.length ? r.map(h => opt(h.who === 'user' ? 'You' : 'Claude', h.text, false, () => jump(h, q))) : [el('p', { textContent: 'No matches' })])) } catch (e) { toast(e.message) } }, 250) }
  sheet('Find in this chat', el('div', { className: 'find' }, inp), box); inp.focus()
}
let after = null
function jump(h, q) {
  const look = () => { const s = q.toLowerCase(), want = h.text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '').slice(0, 60), all = [...$('log').querySelectorAll(h.who === 'user' ? '.user' : '.msg')].filter(n => n.textContent.toLowerCase().includes(s)); const n = all.find(n => n.textContent.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '').includes(want)) || all[0]; if (!n) return toast('Could not scroll to that message'); stick = false; n.classList.remove('long'); n.scrollIntoView({ block: 'center' }); n.classList.add('hit') }
  if (h.back <= loaded) return look()
  after = look; stick = false; tx({ t: 'open', id, limit: h.back + 50 })
}
function sideSheet() {
  const q = el('textarea', { className: 'small', placeholder: 'Your question' }), out = el('div'); q.setAttribute('aria-label', 'Your question'); const chat = id
  const ask = btn('pri', 'Ask', async () => { if (!q.value.trim()) return; ask.disabled = true; out.replaceChildren(el('p', { textContent: 'Thinking…' })); try { out.replaceChildren(md(await req('side', { id: chat, text: q.value.trim() }))) } catch (e) { out.replaceChildren(el('p', { textContent: e.message })) } ask.disabled = false })
  sheet('Side question', el('p', { textContent: 'Claude sees this chat, but the question and answer are not added to it.' }), q, ask, out, shut()); q.focus()
}
async function exportChat() {
  sheet('Export', el('p', { textContent: 'Loading…' }), shut())
  try { const r = await req('export', { id }); if (!panel) return; const name = r.title.replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 60) || 'chat', f = new File([r.text], name + '.md', { type: 'text/markdown' })
    sheet('Export', el('p', { textContent: `${num(r.text.length)} characters. Tool output is left out.` }), btn('pri', 'Save file', () => { const a = el('a', { href: URL.createObjectURL(f), download: f.name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); close() }), navigator.canShare?.({ files: [f] }) ? btn('sec', 'Share', () => navigator.share({ files: [f] }).catch(() => {})) : null, btn('sec', 'Copy', () => { copyText(r.text); close() }), btn('sec', 'Cancel', close))
  } catch (e) { toast(e.message) }
}
const memorySheet = () => loadSheet('Instructions and memory', 'memory', here(), l => sheet('Instructions and memory', ...l.map(m => opt(m.name, m.about, false, () => fileSheet(m.path, false, true))), shut()))
async function fileSheet(p, quiet, edit) {
  let f; try { f = await req('read', { ...here(), path: p }) } catch (e) { return toast(e.message) }
  if (f.missing && !edit) return quiet ? undefined : toast('The file is no longer there')
  const name = base(f.path), where = el('p', { textContent: short(f.path) })
  if (f.image) { const im = el('img', { src: f.image, alt: name }); return sheet(name, where, im, done()) }
  if (/\.svg$/i.test(name) && f.text && !edit) where.append(el('br'), el('img', { src: 'data:image/svg+xml,' + encodeURIComponent(f.text), alt: name, width: 320 }))
  const editor = () => { const t = el('textarea', { value: f.text, spellcheck: false }); t.setAttribute('aria-label', 'File text'); const s = btn('pri', 'Save', async () => { s.disabled = true; try { f.mtime = await req('write', { path: f.path, text: t.value, mtime: f.mtime }); f.text = t.value; close(); toast('Saved') } catch (e) { toast(e.message) } s.disabled = false }); sheet(name, where, t, s, btn('sec', 'Cancel', close)) }
  if (f.missing || edit) return editor()
  const code = el('code'), l = name.split('.').pop().toLowerCase(), body = /^(md|markdown)$/.test(l) ? md(f.text, undefined, false, f.path.replace(/\/[^/]*$/, '')) : el('pre', {}, code)
  if (code.isConnected || body.contains(code)) { if (hljs.getLanguage(l) && f.text.length < 200000) code.innerHTML = hljs.highlight(f.text, { language: l }).value; else code.textContent = f.text }
  sheet(name, where, body, btn('pri', 'Edit', editor), btn('sec', 'Copy', () => copyText(f.text)), shut())
}
const WHERE = { user: 'All projects', project: 'This folder, shared', local: 'This folder, only you' }, KIND = { allow: 'Allow', ask: 'Ask', deny: 'Deny' }
const rulesSheet = () => loadSheet('Permission rules', 'rules', here(), r => {
  sheet('Permission rules', ...(r.rules.length ? r.rules.map(x => el('div', { className: 'x' }, el('div', { className: 'opt' }, `${KIND[x.kind]} ${x.rule}`, el('small', { textContent: WHERE[x.where] })), btn('sec', 'Remove', async () => { try { await req('dropRule', { ...here(), ...x }); rulesSheet() } catch (e) { toast(e.message) } }))) : [el('p', { textContent: 'No rules are saved.' })]), btn('sec', 'Add a rule', addRule),
    sect('Hooks'), ...(r.hooks.length ? r.hooks.map(h => el('div', { className: 'opt' }, h.event + (h.matcher ? ` · ${h.matcher}` : ''), el('small', { textContent: `${WHERE[h.where]}: ${h.run}` }))) : [el('p', { textContent: 'No hooks are set up.' })]), done())
})
function addRule() {
  let kind = 'allow', where = 'local'; const inp = el('input', { placeholder: 'Bash(npm test:*)', autocapitalize: 'off', spellcheck: false }); inp.setAttribute('aria-label', 'Rule')
  const seg = (o, get, set) => { const d = el('div', { className: 'seg' }), draw = () => d.replaceChildren(...Object.entries(o).map(([k, n]) => keepOpen(n, '', get() === k, () => { set(k); draw() }))); draw(); return d }
  sheet('Add a rule', inp, sect('What happens'), seg(KIND, () => kind, v => { kind = v }), sect('Where it applies'), seg(WHERE, () => where, v => { where = v }), btn('pri', 'Add', async () => { try { await req('addRule', { ...here(), kind, where, rule: inp.value }); rulesSheet() } catch (e) { toast(e.message) } }), btn('sec', 'Cancel', rulesSheet))
}
function chatSheet(s) {
  const inp = el('input', { value: s.title }); inp.setAttribute('aria-label', 'Chat name'); const call = (n, a) => req(n, { id: s.id, ...a }).catch(e => toast(e.message))
  sheet('Chat', el('p', { textContent: short(s.cwd) }), inp, btn('pri', 'Rename', () => { close(); const t = inp.value.trim(); if (t) { if (s.id === id) { title = t; paint() } tx({ t: 'rename', id: s.id, title: t }) } }),
    btn('sec', s.unread ? 'Mark as read' : 'Mark as unread', () => { close(); call('unread', { on: !s.unread }) }), btn('sec', s.archived ? 'Move out of archive' : 'Archive', () => { close(); call('archive', { on: !s.archived }) }), btn('sec', 'Copy chat ID', () => { close(); copyText(s.id) }),
    btn('sec danger', 'Delete', () => sheet('Delete this chat?', el('p', { textContent: `“${s.title}” is deleted from the box. This cannot be undone.` }), btn('sec danger', 'Delete', async () => { close(); try { await req('remove', { id: s.id }); if (s.id === id) newChat() } catch (e) { toast(e.message) } }), btn('pri', 'Keep it', close))))
}

function paintWork() {
  $('work').hidden = !st.busy || asks.length > 0 || (partial?.k === 'text' && partial.text)
  const q = where && !st.live && st.queued || 0; $('queued').hidden = !q; $('queued').textContent = q ? `${q} message${q > 1 ? 's' : ''} queued in ${where}. The text shows here when Claude picks ${q > 1 ? 'them' : 'it'} up.` : ''
  $('work').classList.toggle('thinking', partial?.k === 'think'); const pose = partial?.k === 'think' ? 'stand' : 'type', c = $('work').querySelector('.clawd')
  if (!c.classList.contains(pose)) c.replaceWith(clawd(pose))
  $('work').querySelector('em').textContent = where && !st.live ? `Working in ${where}…` : partial?.k === 'think' ? 'Thinking…' : 'Working…'
}
function paint() {
  const has = T.value.trim() || pics.length || files.length
  document.querySelector('main>header').classList.toggle('chat', !!id)
  $('title').children[0].textContent = id ? title || 'Chat' : 'New chat'
  const away = M && M.view() !== 'chat'; if (away) $('title').children[0].textContent = M.view() === 'term' ? 'Terminal' : 'Stats'
  $('title').children[1].textContent = (id && where ? `Open in ${where} · ` : st.tasks ? `${st.tasks} in background · ` : st.percent >= 50 ? `${Math.round(st.percent)}% of context used · ` : '') + short(cwd)
  $('sug').hidden = !(st.suggestion && st.live && !st.busy && !has && !asks.length); if ($('sug').lastElementChild.textContent !== (st.suggestion || '')) $('sug').lastElementChild.textContent = st.suggestion || ''
  $('mode').textContent = MODES[mode]?.[0] || mode; $('mode').classList.toggle('danger', mode === 'bypassPermissions')
  const cur = info(model); $('model').textContent = [cur?.value === 'default' ? cur.description.split(' · ')[0] || 'Default' : cur?.name || model && nice(model) || 'Default', effort && (!cur && model || cur?.efforts?.includes(effort)) ? EFFORT[effort] : '', fast && cur?.fast ? 'Fast' : ''].filter(Boolean).join(' · ')
  $('send').disabled = !up || !has || !!pending
  $('stop').hidden = !(st.busy && st.live); $('send').hidden = !$('stop').hidden && !has
  paintWork()
  if (filesOn && filesCwd !== short(cwd)) { filesCwd = short(cwd); filesSheet(cwd) }
}
// iOS does not shrink the page for its keyboard; follow the visible area instead.
const vv = window.visualViewport
// ---------- the on-screen keyboard ----------
// Where the browser allows it, the keyboard slides over the page and the page keeps its size. Only the message bar rides up on top of it, and the
// chat moves along when it is at its end. Nothing is laid out again while the keyboard moves.
const VK = matchMedia('(pointer:coarse)').matches ? navigator.virtualKeyboard : null, RIDE = { duration: 260, easing: 'cubic-bezier(.2,.7,.1,1)' }, spacer = el('div', { id: 'lift' }); let kbH = 0
function keyboard(h) {
  h = Math.max(0, Math.round(h)); if (h === kbH) return; kbH = h
  const z = document.documentElement.currentCSSZoom || 1, s = $('scroll'), f = document.querySelector('footer'), k = h / z, pad = M.full() && $('tabs').offsetHeight ? $('tabs').offsetHeight + 4 : parseFloat(getComputedStyle(f).paddingBottom) || 0, up = h ? Math.max(0, k - pad + 8) : 0
  document.body.classList.toggle('vk', h > 0); for (const n of [f, $('shade'), $('down')]) n.style.transform = up ? `translate3d(0,${-up}px,0)` : ''
  for (const n of ['dock', 'sheet', 'set', 'cards']) $(n).style.setProperty('--kb', k + 'px'); $('termv').style.bottom = h ? k + 8 + 'px' : ''
  const at = s.scrollTop, end = stick; s.append(spacer); spacer.style.height = up + 'px'; if (end) { s.scrollTop = s.scrollHeight; const d = s.scrollTop - at; if (d && !still()) $('log').animate([{ transform: `translate3d(0,${d}px,0)` }, { transform: 'none' }], RIDE) }
}
if (VK) { VK.overlaysContent = true; VK.addEventListener('geometrychange', () => keyboard(VK.boundingRect.height)) }
// Elsewhere the page is made smaller by the browser; follow it once per frame, and only when it really changed.
let tall = 0, vh = 0, fitAf = 0
const fit = () => { fitAf = 0; if (vv.scale > 1.01) return; const h = Math.round(vv.height); tall = Math.max(tall, h); document.body.classList.toggle('kb', !VK && matchMedia('(pointer:coarse)').matches && h < tall - 140 && /TEXTAREA|INPUT|IFRAME/.test(document.activeElement?.tagName)); if (h === vh) return; vh = h; document.documentElement.style.setProperty('--vh', h + 'px'); scrollTo(0, 0); if (stick) bottom() }
if (vv) { vv.addEventListener('resize', () => { fitAf ||= requestAnimationFrame(fit) }); fit() }

M = more({ $, el, btn, icon, store, req, toast, toastDo, sheet, done, close, toggle, h3, card, line, segment, bar, clock, short, base, sizeOf, still, side, fill, openChat, newChat, openFiles, showFiles, settings, here, paint: () => paint(), mention: mention1,
  cwd: () => cwd, list: () => list, usage: () => homeUsage(true), keyboard: h => keyboard(h), online: async () => { for (let i = 0; i < 100 && !up; i++) await new Promise(r => setTimeout(r, 100)); return up }, filesOn: () => filesOn, filesAt: () => filesAt, filesBack: () => filesBack(), reloadFiles: () => filesOn || filesPos() === 'popup' && $('sheet').open ? filesSheet(filesAt, 'again') : 0, earlyFiles: () => { if (!filesOn && M.full()) filesSheet(cwd, 'early') } })
addEventListener('orientationchange', () => { tall = 0 })
// The chat runs on behind the header, so the header and the shade below it are one.
{ const h = document.querySelector('main>header'), n = $('net'), f = () => document.documentElement.style.setProperty('--head', h.offsetHeight + (n.hidden ? 0 : n.offsetHeight) + 'px'), o = new ResizeObserver(() => { f(); if (stick) bottom(); pin(); fitHome() }); o.observe(h); o.observe(n); f() }
document.querySelector('footer').addEventListener('transitionend', e => { if (e.target.tagName === 'FOOTER') foot() })
hello(); paint(); slim(); foot(); bell()
$('log').addEventListener('click', e => { const a = e.target.closest('.md code'); if (a && !a.closest('pre') && /^[~.\w/-]*[\w-]+\.\w{1,8}(:\d+)?$/.test(a.textContent) && !getSelection().toString()) fileSheet(a.textContent.replace(/:\d+$/, ''), true) })
const h = location.hash.slice(1); if (h) openChat(h, false); else { T.value = store.get('draft.new', ''); grow(); paint() }
connect()
if (wide.matches && filesPos() !== 'popup' && store.get('filesOpen', false)) { const go = setInterval(() => { if (up) { clearInterval(go); openFiles() } }, 100) }
// Show the page once its fonts, its background and the chats are there.
{ const wait = (f, ms) => new Promise(y => { const t0 = performance.now(), g = () => f() || performance.now() - t0 > ms ? y() : setTimeout(g, 30); g() }), pic = () => document.querySelector('#bg .img')?.style.backgroundImage.match(/url\("(.+)"\)/)?.[1], D = document.documentElement.dataset
  const paper = async () => { if ((store.get('bg', {}).kind) !== 'image' || !('pic' in D) && D.style !== 'r1ytm') return; await wait(pic, 900); const u = pic(); if (u) { const i = new Image(); i.src = u; await i.decode().catch(() => {}) } }
  Promise.all([document.fonts.ready, paper(), wait(() => up && list.length, 700)]).then(() => requestAnimationFrame(() => requestAnimationFrame(() => showPage()))) }
window.pocketStarted = true; try { sessionStorage.removeItem('pocket.repair') } catch {}
