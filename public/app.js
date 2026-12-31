import { marked } from './marked.js'
import DOMPurify from './purify.js'
import hljs from './hljs.js'
import more from './more.js'
import agentPages from './agents.js'
import { pet, dotPet, tint as petTint, order } from './pets.js'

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
  for (const k of ['onclick', 'oncontextmenu', 'onpointerenter', 'edit']) old[k] = now[k]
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
// Haptic feedback: every vibration goes through here. It is off until you turn it on.
const canBuzz = !!navigator.vibrate && matchMedia('(pointer:coarse)').matches
// soft: a notch of a slider. It never cuts off a stronger tick that is still going, and leaves a gap so notches stay apart: trrrr, not one long hum.
// Small motors need longer pulses before you feel them, so the strength stretches each pulse, not the pauses.
const FORCE = { l: 1, m: 1.9, s: 3.2 }
let buzzEnd = 0
const buzz = (p, soft) => { const t = performance.now(); if (!canBuzz || soft && t < buzzEnd || !store.get('haptics', false)) return; const k = FORCE[store.get('force', 'm')] || 1, l = [p].flat().map((x, i) => i % 2 ? x : Math.round(x * k)); navigator.vibrate(l); buzzEnd = t + l.reduce((a, b) => a + b, 0) + (!soft && l.length === 1 && p >= SNAP ? 70 : 14) }
// Notches along a slider: call it with how far the finger is, 0 to 1. null starts anew.
const ratchet = (n = 24) => { let was = null; return p => { const k = p === null ? null : Math.round(p * n); if (k !== null && was !== null && k !== was) buzz(5, true); was = k } }
addEventListener('input', e => { if (e.isTrusted && e.target.type === 'range') buzz(5, true) }, true)
const SNAP = 42    // where a slider clicks into place
const setBuzz = v => { store.set('haptics', v); buzz([18, 60, 18]) }
addEventListener('click', e => { if (e.isTrusted && e.target.closest?.('button,summary,a')) buzz(16) }, true)
const MODES = { default: ['Ask first', 'Claude asks before edits and commands'], acceptEdits: ['Accept edits', 'Edits files freely, asks before other commands'], plan: ['Plan', 'Reads and plans, changes nothing'], auto: ['Auto', 'Claude runs most things, with a safety check on each'], bypassPermissions: ['Bypass', 'Runs everything without asking, this chat only'] }

let ws, up = false, list = [], models = withOld(store.get('models', [])), id = null, cwd = store.get('cwd', '~'), st = {}, commands = [], asks = [], where = null
let mode = store.get('mode', 'default'), model = store.get('model', ''), effort = store.get('effort', ''), fast = store.get('fast', false), think = store.get('think', true), marks = [], files = [], shelf = '', inText = null, pics = [], tools = new Map(), partial = null, liveEl = null, loaded = 0, pending = null, n = 0, stick = true, title = ''

// ---------- agents other than Claude Code ----------
// agent: whose chat this is. The choices for each agent are kept apart, because their models and modes have other names.
let missing = [], agents = store.get('agents', []), hasClaude = true, agent = 'claude'
const A = () => agent === 'claude' ? null : agents.find(a => a.id === agent) || { id: agent, name: agent, modes: [], models: [] }
const who = () => A()?.name || 'Claude', agentName = k => [...agents, ...missing].find(a => a.id === k)?.name || k
const modes = () => A() ? Object.fromEntries(A().modes.map(m => [m.id, [m.name, m.say]])) : MODES
const mods = () => { const a = A(); return a ? [{ value: 'default', name: 'Default', description: 'The agent’s own choice', efforts: (a.models.find(m => m.def) || a.models[0])?.efforts || [] }, ...a.models] : models }
const keepPick = () => store.set('pick.' + agent, { mode: mode === 'bypassPermissions' ? 'default' : mode, model, effort })
// The agent for new chats: the one you chose, if it is still here.
const newAgent = () => { const k = store.get('agent', 'claude'); return k !== 'claude' && agents.some(a => a.id === k) ? k : !hasClaude && agents.length ? agents[0].id : 'claude' }
// Each agent has a mascot of its own (pets.js). For Claude it is Clawd.
const face = (k, pose = 'still') => clawd(pose, k)
// The three agents you used last have a place in the model panel. A new one takes the place of the one you did not use for longest;
// the others stay where they are.
const everyone = () => [...(hasClaude ? [{ id: 'claude', name: 'Claude' }] : []), ...agents]
function recent() {
  const all = everyone(), l = store.get('agents.recent', []).filter(x => all.some(a => a.id === x.id))
  for (const a of [...all].sort((a, b) => !!a.signedOut - !!b.signedOut)) if (l.length < 3 && !l.some(x => x.id === a.id)) l.push({ id: a.id, at: 0 })
  return l
}
function used(k) {
  const l = recent(), x = l.find(x => x.id === k); if (x) x.at = Date.now(); else { const n = { id: k, at: Date.now() }; if (l.length < 3) l.push(n); else l[l.indexOf(l.reduce((a, b) => b.at < a.at ? b : a))] = n }
  store.set('agents.recent', l)
}
// The title of the model panel is the agent: the chosen one with its name, the others as their shapes beside it.
let facesWas = null
function agentRow() {
  const one = (a, on) => { const b = el('button', { className: 'ag', title: a.name, onclick: () => on && !A()?.signedOut ? 0 : useAgent(a.id) }, face(a.id), on ? el('b', { textContent: a.name }) : null); b.setAttribute('aria-pressed', on); b.setAttribute('aria-label', a.name); b.k = a.id; return b }
  if (!recent().some(x => x.id === agent)) used(agent)
  const r = el('div', { className: 'agrow' }, ...recent().map(x => everyone().find(a => a.id === x.id)).filter(Boolean).map(a => one(a, a.id === agent)), el('button', { className: 'ag agall', title: 'All agents', textContent: 'More', onclick: () => turnInto(providers) })); r.setAttribute('role', 'group'); r.setAttribute('aria-label', 'Agent')
  requestAnimationFrame(() => {
    const on = r.querySelector('[aria-pressed=true]'), was = facesWas; facesWas = null; if (!on) return
    // The name grows out of the new one while the old one closes to its shape.
    // Nothing is laid out again on the way: each one slides from where it was, and the new one opens under its cut edge.
    if (was && !still()) for (const [b, x, w] of [...r.children].map(b => [b, b.offsetLeft, b.offsetWidth])) { const [x0, w0] = was.get(b.k) || [x, w]; if (Math.abs(x0 - x) > 1 || w > w0 + 1) b.animate([{ transform: `translateX(${x0 - x}px)`, clipPath: `inset(0 ${Math.max(0, w - w0)}px 0 0 round 22px)` }, { transform: 'none', clipPath: 'inset(0 0 0 0 round 22px)' }], { duration: 340, easing: GLIDE }); if (b === on) b.querySelector('b').animate([{ opacity: 0 }, { opacity: 0, offset: .3 }, { opacity: 1 }], { duration: 340 }) }
  }); return r
}

// ---------- the provider picker: the model panel turns into it and back ----------
// The chosen agent flies between its place in the title and the middle of the wheel. It is a copy over the panel; the real ones wait for it.
function spot() {
  const d = $('dock'), pill = d.querySelector('.agrow [aria-pressed=true]'), row = d.querySelector('.prov .wheel [aria-selected=true]:not([aria-hidden])') || d.querySelector('.prov .wheel [aria-selected=true]'), n = pill || row; if (!n) return null
  const cut = !pill && d.querySelector('.wcut'), at = x => x.getBoundingClientRect(); return { box: at(cut ? cut.firstChild : n), face: at(n.querySelector('.clawd')), name: at(n.querySelector('b')), k: n.k, r: pill ? '22px 22px 22px 22px' : '27px 9px 9px 27px', hide: pill || d.querySelector('.prov .wbox'), along: pill ? [] : [d.querySelector('.prov .wheel'), cut], bg: getComputedStyle(pill || cut.firstChild).backgroundColor }
}
function turnInto(f) {
  const a = still() ? null : spot(); swap = !!a; f(); swap = false; if (!a) return
  requestAnimationFrame(() => {
    const b = panel === 'bar' && spot(); if (!b || a.k !== b.k) return
    const d = $('dock'), z = d.currentCSSZoom || 1, q = d.getBoundingClientRect(), W = Math.max(a.box.width, b.box.width), H = Math.max(a.box.height, b.box.height), mark = face(a.k), name = el('b', { textContent: a.k === 'claude' ? 'Claude' : agentName(a.k) }), fly = el('div', { className: 'agfly' }, mark, name)
    Object.assign(fly.style, { width: W / z + 'px', height: H / z + 'px' }); d.append(fly); b.hide.classList.add('wait')
    const put = s => `translate(${(s.box.left - q.left) / z}px,${(s.box.top + s.box.height / 2 - q.top - H / 2) / z}px)`, cut = s => `inset(${(H - s.box.height) / 2 / z}px ${(W - s.box.width) / z}px ${(H - s.box.height) / 2 / z}px 0px round ${s.r})`, inner = (s, x) => `translate(${(x.left - s.box.left) / z}px,${(H / 2 + x.top - s.box.top - s.box.height / 2) / z}px)`
    // The other rows travel with it, so nothing ever passes over them.
    for (const n of b.along) n.animate([{ transform: `translateY(${(a.box.top + a.box.height / 2 - b.box.top - b.box.height / 2) / z}px)` }, { transform: 'none' }], { ...FLOW, fill: 'none' })
    fly.animate([{ transform: put(a), clipPath: cut(a), backgroundColor: a.bg }, { transform: put(b), clipPath: cut(b), backgroundColor: b.bg }], FLOW).onfinish = () => { fly.remove(); b.hide.classList.remove('wait') }
    mark.animate([{ transform: inner(a, a.face) }, { transform: inner(b, b.face) }], FLOW); name.animate([{ transform: inner(a, a.name) }, { transform: inner(b, b.name) }], FLOW)
  })
}
// ---------- the same two on a wide window with a mouse: everything at once, one click each ----------
// The agents stand on the left and the models of the chosen one on the right, so there is no second page and nothing to turn.
const desk = () => mouse.matches, mouse = matchMedia('(min-width:700px) and (hover:hover) and (pointer:fine)')
mouse.addEventListener('change', () => { if (panel === 'bar') close() })
// The arrow keys go to the nearest button in that direction.
function roam(box) {
  box.addEventListener('keydown', e => {
    const d = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key], on = e.target.closest('button'); if (!d || !on) return
    const mid = b => { const q = b.getBoundingClientRect(); return [q.left + q.width / 2, q.top + q.height / 2] }, [x, y] = mid(on); let best = null, least = 1e9; e.preventDefault()
    for (const b of box.querySelectorAll('button')) { if (b === on || !b.offsetHeight) continue; const [u, v] = mid(b), far = (u - x) * d[0] + (v - y) * d[1], off = Math.abs((u - x) * d[1]) + Math.abs((v - y) * d[0]); if (far > 4 && far + off * 2 < least) { least = far + off * 2; best = b } }
    best?.focus()
  }); return box
}
let sideAt = null
// `a`: the agent that is shown, `kids`: what stands beside the list. The ones that are not on this machine wait behind "Add an agent".
function duo(a, ...kids) {
  const row = (x, f, pic) => { const t = pic ? '' : agentState(x), b = el('button', { className: 'dag', onclick: f }, pic || face(x.id), el('b', { textContent: x.name }), t && t !== 'In use' ? el('small', { textContent: t }) : null); b.setAttribute('aria-pressed', pic ? !!a.gone : x.id === a.id); return b }
  const l = agentList(), gone = l.some(x => x.gone), pill = el('i', { className: 'dsel' }), side = roam(el('div', { className: 'dside' }, pill, ...l.filter(x => !x.gone).map(x => row(x, () => x.signedOut ? needs(x) : useAgent(x.id))), gone ? row({ name: 'Add an agent' }, addAgent, icon('M12 5v14M5 12h14')) : null)), box = el('div', { className: 'duo' + (a.id === agent ? '' : ' other') }, side, el('div', { className: 'dpane' }, ...kids.filter(Boolean)))
  side.setAttribute('role', 'group'); side.setAttribute('aria-label', 'Agent'); const was = panel === 'bar' && $('dock').querySelector('.duo') ? sideAt : null, held = $('dock').contains(document.activeElement) && document.activeElement.closest('.dside')
  sheet('Model', box); const on = side.querySelector('[aria-pressed=true]'); if (!on) return pill.remove()
  // The mark goes from the agent before to this one.
  sideAt = on.offsetTop; pill.style.transform = `translateY(${sideAt}px)`; if (was !== null && !still()) { if (was !== sideAt) pill.animate([{ transform: `translateY(${was}px)` }, { transform: `translateY(${sideAt}px)` }], { duration: 340, easing: GLIDE }); box.lastChild.animate([{ opacity: .35 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' }) }
  if (held) on.focus(); else if (was === null) (box.querySelector('.mgrid [aria-pressed=true]') || on).focus({ preventScroll: true })
}
const addAgent = () => duo({ gone: true }, roam(el('div', { className: 'mtiles' }, ...agentList().filter(x => x.gone).map(x => el('button', { className: 'mtile madd', onclick: () => needs(x) }, face(x.id), el('span', {}, el('b', { textContent: x.name }), el('small', { textContent: agentState(x) })))))))
const needs = a => a.needs ? linkSheet(a) : a.gone ? getAgent(a) : a.id === 'codex' ? optionsOf(a.id) : desk() ? duo(a, ...signIn(a)) : inTerm(a, 'login')
const signIn = a => [el('p', { textContent: `${a.name} is on this machine, but not signed in. Pocket opens a terminal with the command typed in. Press Enter there, sign in, then come back.` }), cutBar('Sign in', 'Sign in', () => inTerm(a, 'login')), el('div', { className: 'mopts' }, ...agentOpts(a.id))]
// The models as tiles. The older ones are behind a row that opens: the panel grows with them, and scrolls only when there is no more room.
// A long list gets a field to search in.
let oldOpen = false
function modelGrid(l) {
  const old = x => !A() && x.value.startsWith('claude-'), v = x => x.value === 'default' ? '' : x.value, on = x => l[rowOf(l)] === x, all = []
  const one = x => { const [, from, short] = A() && x.name.match(/^([^/]+)\/(.+)$/) || [], [a, ...d] = A() ? [short || x.name, x.description || from] : (x.description || '').split(' · '), full = !A() && /\d/.test(a) && a.startsWith(x.name), small = old(x), cost = !small && d.find(t => t?.startsWith('$')), b = el('button', { className: 'mtile' + (small ? ' msmall' : ''), title: x.ends ? x.description : short ? x.name : cost ? `Price in and out: ${cost.replace('Mtok', 'million tokens')}` : '', onclick: e => { if (!e.detail && on(x)) { close(); T.focus() } else tune({ model: v(x) }) } }, el('b', { textContent: full || short ? a : x.name }, ...(cost ? [el('i', { textContent: cost.replace(/ ?(\(.*|per Mtok.*)/, '') })] : [])), small ? x.ends ? el('small', { textContent: x.description }) : null : el('small', { textContent: (full || A() ? d : [a, ...d]).filter(t => t && t !== cost).join(' · ') })); b.x = x; all.push(b); return b }
  const main = el('div', { className: 'mtiles' }, ...l.filter(x => !old(x)).map(one)), rest = l.filter(old), more = rest.length ? el('div', { className: 'mtiles mrest' }, ...rest.map(one)) : null, now = el('small'), g = roam(el('div', { className: 'models mgrid' }, main))
  if (more) {
    const b = el('button', { className: 'mold', onclick: () => { oldOpen = !oldOpen; flow(open); if (oldOpen && !still()) more.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' }) } }, el('b', { textContent: 'Older models' }), now, icon('M6 9.5l6 6 6-6'))
    const open = () => { g.classList.toggle('all', oldOpen); more.hidden = !oldOpen; b.setAttribute('aria-expanded', oldOpen); if (!oldOpen) g.scrollTop = 0 }
    if (rest.some(on)) oldOpen = true; g.append(b, more); open()
  }
  // The lower edge fades for as long as there is more below it.
  const edge = () => g.classList.toggle('below', g.scrollHeight - g.clientHeight - g.scrollTop > 6); g.onscroll = edge; new ResizeObserver(edge).observe(g); if (more) new ResizeObserver(edge).observe(more)
  g.sync = () => { for (const b of all) b.setAttribute('aria-pressed', !!on(b.x)); now.textContent = rest.find(on)?.name || rest.length || '' }; g.sig = sigOf(l); g.sync(); g.setAttribute('role', 'group'); g.setAttribute('aria-label', 'Model'); if (l.length < 16) return [g]
  const f = el('input', { className: 'mfind', type: 'search', placeholder: `Search ${l.length} models`, autocomplete: 'off', spellcheck: false }); f.setAttribute('aria-label', 'Search models')
  f.oninput = () => { const q = f.value.trim().toLowerCase().split(/\s+/); for (const b of all) b.hidden = !q.every(w => `${b.x.name} ${b.x.value}`.toLowerCase().includes(w)) }; f.onkeydown = e => { const b = all.find(b => !b.hidden); if (e.key === 'Enter' && b) tune({ model: v(b.x) }); else if (e.key === 'ArrowDown' && b) { e.preventDefault(); e.stopPropagation(); b.focus() } }
  return A() ? [f, g] : [g]
}
const DO = { Use: 'M5 12.5l4.500 4.500L19 7.500', 'In use': 'M5 12.5l4.500 4.500L19 7.500', Install: 'M12 4.500v11M7 11l5 5 5-5M6 20h12', 'Sign in': 'M10 16.500l4.500-4.500L10 7.500M14.500 12H4M14 4.500h5.500v15H14', 'Add key': 'M8 15.500a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7zM11.500 12H20v3.500M16.500 12v2.500', Connect: 'M9.500 14.500l5-5M11 7.500l2-2a3.900 3.900 0 0 1 5.500 5.500l-2 2M13 16.500l-2 2A3.900 3.900 0 0 1 5.500 13l2-2', 'Get it': 'M7.500 16.500l9-9M9.500 7.500h7v7' }
const backTo = (f, t) => { const b = el('button', { className: 'ic', onclick: f }, icon('M14.5 6l-6 6 6 6')); b.setAttribute('aria-label', t); return b }
// The end of a small panel: one shape cut in two, back and the thing to do.
const cutBar = (what, t, f) => { const go = el('button', { className: 'cdo', onclick: f }, icon(DO[what]), t); return Object.assign(el('div', { className: 'cutbar' }, desk() ? null : backTo(providers, 'Back to the agents'), f ? go : null), { go }) }
const ORDER = ['claude', 'codex', 'antigravity', 'llama', 'deepseek']
const agentList = () => { const place = a => { const i = ORDER.indexOf(a.id); return i < 0 ? 9 : i }; return [...everyone(), ...missing.map(a => ({ ...a, gone: true }))].sort((a, b) => place(a) - place(b)) }
const agentState = a => a.gone ? a.needs === 'key' ? 'Add key' : a.needs ? 'Connect' : a.cmd ? 'Install' : 'Get it' : a.signedOut ? 'Sign in' : a.id === agent ? 'In use' : ''
function providers() {
  if (desk()) return modelSheet(true)
  const l = agentList(), state = agentState
  const act = a => { if (!a.gone && !a.signedOut) return a.id === agent ? turnInto(() => modelSheet(true)) : turnInto(() => useAgent(a.id)); needs(a) }
  // The row in the middle is the control: one shape cut in two, who it is and what a tap does.
  const verb = el('b'), cut = el('div', { className: 'wcut' }, el('i'), verb), show = a => { const t = state(a) || 'Use'; if (verb.t === t) return; verb.t = t; verb.classList.toggle('on', t !== 'In use'); verb.replaceChildren(icon(DO[t]), t); if (cut.isConnected && !still()) verb.firstChild.animate([{ transform: 'scale(.4)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 300, easing: 'cubic-bezier(.2,.8,.2,1)' }) }
  sheet('Agents', el('div', { className: 'dtop' }, backTo(() => turnInto(() => modelSheet(true)), 'Back to the models')), el('div', { className: 'prov' }, wheel(l, { name: 'Agent', at: Math.max(0, l.findIndex(a => a.id === agent)), cut, turn: show, tap: act, row: a => [face(a.id), el('b', { textContent: a.name }), el('small', { textContent: state(a) })] })))
}
// What llama.cpp and DeepSeek need before they can be used: an address, or a key.
function linkSheet(a) {
  const local = a.id === 'llama', f = el('input', { type: local ? 'url' : 'password', placeholder: local ? 'http://127.0.0.1:8080' : 'sk-…', autocapitalize: 'off', autocomplete: 'off', spellcheck: false }), err = el('p', { className: 'hint' }); f.setAttribute('aria-label', local ? 'Address of llama-server' : 'DeepSeek key')
  const end = cutBar(local ? 'Connect' : 'Use', local ? 'Connect' : 'Save and use', async () => {
    const go = end.go; go.disabled = true; err.textContent = local ? 'Looking for the server…' : 'Trying the key…'
    try { if (local) { await req('llama', { url: f.value.trim() || f.placeholder, key: '' }); await req('probe', { agent: a.id }) } else { if (!f.value.trim()) throw new Error('Paste your key first'); await req('deepseek', { key: f.value }) } } catch (e) { go.disabled = false; err.textContent = e.message; return }
    if (f.isConnected) { f.blur(); useAgent(a.id) }
  }); f.onkeydown = e => { if (e.key === 'Enter') end.go.click() }
  const show = desk() ? duo.bind(null, a) : sheet.bind(null, a.name, face(a.id, 'stand'))
  show(el('p', { textContent: local ? 'Start llama-server with a model on this machine, or give the address of another one.' : 'Paste a key from platform.deepseek.com. It is kept on this machine only. Your messages, and the files DeepSeek reads for you, go to DeepSeek’s servers.' }), f, err, end)
}
// A chat stays with its agent, so in a chat another agent is first a question (`handSheet`). On the start page it is simply the agent for the next chat.
// `quiet`: from a page of its own, so the model panel stays closed.
function useAgent(k, quiet) {
  settle(); if (k === agent) { if (A()) probe(); return }
  if (id) { if (hand && k !== hand.k0) take2(k); else if (hand) { letGo(); return quiet ? 0 : modelSheet(true) } else return handSheet(k); return quiet ? 0 : modelSheet(true) }
  following = true          // the panel is drawn once, at the end
  facesWas = new Map([...document.querySelectorAll('.agrow .ag')].map(b => [b.k, [b.offsetLeft, b.offsetWidth]]))
  used(k); store.set('agent', k); agent = k; picked = false; picks(); commands = []; matchVs(); probe(); requestAnimationFrame(() => setTimeout(helloAs))          // the page behind the panel changes a moment later, so the panel answers at once
  paint(); following = false; if (!quiet) modelSheet(true)
}
// ---------- going on with another agent ----------
// `hand`: this chat is still on the screen, but the next message goes to another agent, in a new chat that takes this one along. Until then nothing
// has happened: the chat, its agent and its settings are as they were, and `letGo` brings them back.
let hand = null
const callIt = k => k === 'claude' ? 'Claude' : agentName(k)
// A line of the last reply, so you see what goes along.
function lastLine() {
  const m = [...$('log').querySelectorAll('.msg>.md')].pop(), n = m && [...m.children].find(x => !x.matches('pre,.pre,hr') && x.textContent.trim().length > 3), u = [...$('log').querySelectorAll('.user')].pop()
  return ((n?.matches('ul,ol,table') ? n.querySelector('li,td') : n)?.textContent || u?.say || '').replace(/\s+/g, ' ').trim().slice(0, 200)
}
const pass = (a, b) => el('span', { className: 'pass' }, face(a, 'still'), icon('M5 12h13M13 7l5 5-5 5'), face(b, 'still'))
const colorOf = (n, k) => { n.style.setProperty('--ag', petTint(k)); return n }
function handSheet(k) {
  const k0 = hand?.k0 || agent, to = callIt(k), half = (what, sub, pic, f) => el('button', { className: 'hhalf', onclick: f }, pic, el('span', {}, el('b', { textContent: what }), el('small', { textContent: sub })))
  const go = colorOf(el('button', { className: 'hgo', onclick: () => { close(); buzz(12); take2(k) } }, pass(k0, k), el('b', { textContent: `Continue with ${to}` }), el('small', { textContent: 'Your next message takes this chat along' })), k)
  const show = () => { swap = panel === 'bar'; sheet(`Switch to ${to}`, el('div', { className: 'hand3' }, go, el('div', { className: 'hhalves' },
    half('New chat', 'Starts empty', face(k), () => { close(); const text = T.value; T.value = ''; used(k); store.set('agent', k); store.set('cwd', short(cwd)); newChat(); if (text && !T.value) { T.value = text; grow(); paint() } }),
    half('Stay here', `Keep ${callIt(k0)}`, face(k0), () => { close(); letGo() })))) }
  panel === 'bar' ? show() : fromBar('hand', show)
}
function take2(k) {
  const was = hand?.was || { mode, model, effort, fast, think, picked, commands, cmdErr }, k0 = hand?.k0 || agent
  following = true; hand = { from: id, k0, k, was, line: lastLine() }; agent = k; picked = false; picks(); commands = []; probe(); drawHand(); paint(); following = false
}
function letGo() {
  if (!hand) return; const { k0, was } = hand; hand = null; following = true; agent = k0; ({ mode, model, effort, fast, think, picked, commands, cmdErr } = was); drawHand(); drawCmds(); paint(); following = false
}
function drawHand() {
  const n = $('hand'), put = () => { n.hidden = !hand; if (!hand) return n.replaceChildren()
    const x = el('button', { className: 'ic', onclick: () => { buzz(8); letGo() } }, icon('M6 6l12 12M18 6L6 18')); x.setAttribute('aria-label', `Stay with ${callIt(hand.k0)}`)
    n.replaceChildren(colorOf(el('button', { className: 'hcarry', onclick: () => handSheet(hand.k) }, pass(hand.k0, hand.k), el('span', {}, el('b', { textContent: 'Takes this chat along' }), el('small', { textContent: hand.line }))), hand.k), x) }
  if (!hand && n.hidden) return; begun ? flow(put) : put(); slim()
}
// The first thing in a chat that was taken over: where it came from. A tap opens the chat before it.
const handItem = i => colorOf(el('button', { className: 'hfrom', onclick: () => openChat(i.from) }, pass(i.agent, agent), el('span', {}, el('b', { textContent: `From ${i.name}: ${i.title}` }), i.line ? el('small', { textContent: i.line }) : null)), agent)

const inTerm = (a, what) => { close(); M.newTerm({ agent: a.id, what }) }
function getAgent(a) {
  const show = desk() ? duo.bind(null, a) : sheet.bind(null, a.name, face(a.id, 'stand'))
  if (!a.cmd) return show(el('p', { textContent: a.no || `${a.name} is not on this machine, and Pocket does not know how to install it here.` }), cutBar('Get it', '', null))
  const cmd = el('button', { className: 'acmd', title: 'Copy', onclick: () => copyText(a.cmd) }, el('code', { textContent: a.cmd }), icon('M9 9h10v10H9zM5 15V5h10'))
  show(el('p', { textContent: `${a.name} is not on this machine yet. This command installs it here. Pocket types it into a terminal; it runs when you press Enter.` }), cmd, cutBar('Install', 'Open the terminal', () => inTerm(a, 'install')))
}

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
// here: somebody is at this window. Without it, a page left open on a desk would keep your phone silent.
let lastTouch = Date.now(), wasHere = true
const isHere = () => !document.hidden && document.hasFocus() && Date.now() - lastTouch < 120e3
const vis = () => tx({ t: 'vis', on: !document.hidden, here: wasHere = isHere() })
const checkHere = () => { if (up && isHere() !== wasHere) vis() }
for (const e of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchmove']) addEventListener(e, () => { lastTouch = Date.now(); if (!wasHere) checkHere() }, { passive: true, capture: true })
addEventListener('focus', () => { lastTouch = Date.now(); checkHere(); clearNotes() }); addEventListener('blur', () => setTimeout(checkHere, 100)); setInterval(checkHere, 15e3)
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
  list(m) { list = m.list; listed(); $('mapb').lastElementChild.textContent = list.filter(s => s.busy || s.jobs || s.asks).length || ''; store.set('homeList', [...list].filter(s => !shelfOf(s)).sort((a, b) => b.at - a.at).slice(0, 12).map(s => ({ ...s, asks: 0, busy: false, jobs: 0, where: undefined }))); const r = list.find(x => x.id === id); if (r) { title = r.title; where = r.where } drawList(); drawHome(); homeUsage(); paint() },
  models(m) { models = withOld(m.models); store.set('models', models); matchVs(); paint() },
  vscode(m) { vs = m.vscode; vsAt = m.at; matchVs(); paint() },
  agents(m) { following = true; const mine = JSON.stringify(A()), row = JSON.stringify([agents.map(a => a.id), missing]); try { const was = newAgent(); agents = m.agents; missing = m.missing || []; hasClaude = m.claude; store.set('agents', agents); if (!id && was !== newAgent() && !$('text').value) newChat(false); else { drawList(); if (!id && (!$('log').querySelector('.hello') || !$('log').querySelector('.wag') !== !(agents.length || missing.length))) hello(); paint() } } finally { following = false }; AG.fresh()
    if (panel && document.querySelector('.agrow,.duo:not(.other)')?.isConnected && (JSON.stringify(A()) !== mine || JSON.stringify([agents.map(a => a.id), missing]) !== row)) settled(() => { if (panel && document.querySelector('.agrow,.duo:not(.other)')) modelSheet(true) }) },
  open(m) {
    // The message has gone to the other agent: here is its chat. The one before keeps its place in the history and in the list.
    if (hand && m.id !== id && pending?.m.from) { store.set('draft.' + id, ''); hand = null; drawHand(); used(agent); store.set('agent', agent); id = m.id; title = ''; marks = []; owed = null; shownChat = null; stick = true; picked = true; history.pushState({ chat: 1 }, '', '#' + id); drawList() }
    if (pending && !id) { id = m.id; history.replaceState({ chat: 1 }, '', '#' + id) }
    else if (m.id !== id && !pending) return
    else if (m.id !== id) { id = m.id; history.replaceState({ chat: 1 }, '', '#' + id) }
    const keep = $('scroll').scrollHeight - $('scroll').scrollTop, was = stick
    if (!hand && (m.agent || 'claude') !== agent) { agent = m.agent || 'claude'; picks() }
    cwd = m.cwd || cwd; st = m.state; if (A() && !hand && !st.live && st.last && !picked) { model = st.last.model; effort = st.last.effort } where = m.where; if (!st.live) owed = null; else if (owed) owe({ t: 'mode', mode }, tuned()); take(m.state); matchVs(); if (hand) hand.was.commands = m.commands; else if (m.commands.length) commands = m.commands; else probe(); asks = m.asks; where = m.where; partial = null; liveEl = null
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
  commands(m) { if (m.id === id) hand ? hand.was.commands = m.commands : commands = m.commands },
  key(m) { pushKey = m.key; keepPush() },
  subscribed(m) { if (m.test) toast('Test sent. It should arrive in a few seconds.') },
  ask(m) { if (m.id === id) { if (panel === 'bar') close(); asks.push(m.ask); drawAsks(); buzz(60) } },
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
// A pick of yours shows at once. Until the server has it, what the server says is older than the pick, so it does not count. `owed` is that pick.
let owed = null, owedT
function owe(...l) { owed = Math.random().toString(36).slice(2); clearTimeout(owedT); owedT = setTimeout(function late() { if (!up) return owedT = setTimeout(late, 5e3); owed = null; take(st); paint() }, 12e3); l.forEach((m, i) => tx({ ...m, id, by: i === l.length - 1 ? owed : '' })) }
const tuned = () => ({ t: 'tune', model, effort, fast, think })
const take = s => { if (!s.live) return; if (owed) { if (s.by !== owed) return; owed = null; clearTimeout(owedT) } if (hand) return void Object.assign(hand.was, { mode: s.mode, model: s.model, effort: s.effort, fast: s.fast, think: s.think }); mode = s.mode; model = s.model; effort = s.effort; fast = s.fast; think = s.think }
const picks = () => { if (A()) { const p = store.get('pick.' + agent, {}); mode = p.mode || 'default'; model = p.model || ''; effort = p.effort || ''; fast = false; think = true; return } mode = store.get('mode', 'default'); model = store.get('model', ''); effort = store.get('effort', ''); fast = store.get('fast', false); think = store.get('think', true) }
let cmdErr = ''
async function probe() { const c = cwd; cmdErr = ''; if (A()) { commands = []; drawCmds(); if (!id || hand || !A().models.length) req('probe', { cwd: c, agent }).catch(e => { cmdErr = e.message; if (!id) toast(e.message) }); return } try { const r = await req('probe', { cwd: c }); if (c === cwd && !A() && !(st.live && !hand && commands.length)) commands = r } catch (e) { if (c === cwd) cmdErr = e.message; if (c === cwd && /^No such folder/.test(e.message) && c !== '~') { toast(`${short(c)} is gone, so new chats start in your home folder`); cwd = '~'; store.set('cwd', '~'); if (!id) hello(); paint(); return probe() } } if (c === cwd) { drawCmds(); menuDraw?.() } }
const failSend = t => { pending = null; paint(); toast(t) }
// Popovers sit in the browser's top layer, so a message also shows over Settings and other panels. Opened again each time to be the topmost.
const onTop = n => { try { if (n.matches(':popover-open')) n.hidePopover(); n.showPopover() } catch {} }
let tt; const toast = t => { const n = $('toast'); n.textContent = t; n.hidden = false; onTop(n); clearTimeout(tt); tt = setTimeout(() => { n.hidden = true }, Math.min(9000, 3000 + String(t).length * 45)) }
$('toast').onclick = e => { if (e.target === $('toast')) $('toast').hidden = true }
// News from another chat while Pocket is in front of you: a banner that opens the chat.
function note(m) {
  if (!m.id || m.id === id && view() === 'chat') return
  const box = $('notes'), drop = n => { if (n.gone) return; n.gone = true; clearTimeout(n.t); const end = () => { n.remove(); if (!box.children.length) try { box.hidePopover() } catch {} }; still() ? end() : n.animate([{}, { opacity: 0, transform: 'translateY(-10px) scale(.97)' }], { duration: 180, fill: 'forwards' }).onfinish = end }
  for (const o of [...box.children]) if (o.dataset.id === m.id) { clearTimeout(o.t); o.remove() }
  const x = el('button', { className: 'ic', onclick: () => drop(n) }, icon('M6 6l12 12M18 6L6 18')); x.setAttribute('aria-label', 'Dismiss')
  const n = el('div', { className: 'nb' + (m.kind === 'ask' ? ' ask' : '') }, el('button', { className: 'nbt', onclick: () => { drop(n); close(); side(false); openChat(m.id) } }, clawd(m.kind === 'ask' ? 'wave' : 'stand', list.find(x => x.id === m.id)?.agent), el('span', {}, el('b', { textContent: m.title || 'Pocket' }), el('small', { textContent: m.body || '' }))), x)
  n.dataset.id = m.id; box.prepend(n); while (box.children.length > 3) { clearTimeout(box.lastChild.t); box.lastChild.remove() }
  onTop(box); const wait = () => { clearTimeout(n.t); n.t = setTimeout(() => drop(n), m.kind === 'ask' ? 15000 : 7000) }; wait(); n.onpointerenter = () => clearTimeout(n.t); n.onpointerleave = wait
}
const view = () => document.body.dataset.view || 'chat'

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
// How much of Claude's work a chat shows: replies only, a line for each step, or every step opened.
const DEPTH = [['replies', 'Replies'], ['steps', 'Steps'], ['edits', 'Edits'], ['all', 'All']]
// Whether a step stands open: all of them, or only changes to files.
const opens = (d, v = depth()) => v === 'all' || v === 'edits' && !!d.edit
const depth = () => store.get('detail', store.get('focus', false) ? 'replies' : 'steps')
function setDepthOf(v) {
  // What you are reading stays where it is while the steps around it come and go.
  const box = $('scroll'), top = box.getBoundingClientRect().top + 60, mark = stick ? null : [...$('log').querySelectorAll('.msg,.user')].find(n => n.getBoundingClientRect().bottom > top), was = mark?.getBoundingClientRect().top
  store.set('detail', v); store.set('focus', v === 'replies'); applyTheme()
  for (const d of $('log').querySelectorAll('details')) { const o = opens(d, v); if (o) d.fillIn?.(); d.open = o }
  if (stick) bottom(); else if (mark) box.scrollTop += (mark.getBoundingClientRect().top - was) / (box.currentCSSZoom || 1)
  pin()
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
    else if (i.k === 'hand') { turn = null; put(handItem(i)) }
    else if (i.k === 'note') put(el('div', { className: 'note' + (i.err ? ' err' : ''), textContent: i.text }))
    else if (i.k === 'think') put(el('details', { className: 'think', open: depth() === 'all' }, el('summary', {}, el('span', { textContent: 'Thought' })), el('div', { textContent: i.text })))
    else if (i.k === 'tool') {
      const [a, b] = label(i.name, i.input), d = el('details', { className: 'run' }, el('summary', {}, el('b', { textContent: a }), el('span', { textContent: b || '' })))
      d.fillIn = () => { if (!d.filled) { d.filled = 1; d.append(detail(i.name, i.input)); const f = i.input?.file_path || i.input?.notebook_path; if (f) d.append(btn('sec', 'Open file', () => fileSheet(f))); if (d.result) d.append(el('pre', { textContent: d.result })); if (d.agent) d.append(btn('sec', 'Open transcript', () => jobView(d.agent, i.input?.description))) } }
      d.addEventListener('toggle', () => { if (d.open) d.fillIn() }); d.edit = /^(Edit|MultiEdit|Write|NotebookEdit)$/.test(i.name); if (opens(d)) { d.fillIn(); d.open = true }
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
function clawd(pose, k = 'claude') {
  const N = 'http://www.w3.org/2000/svg', s = document.createElementNS(N, 'svg')
  const g = (cls, ...rs) => { const n = document.createElementNS(N, 'g'); n.setAttribute('class', cls); for (const [x, y, w, h, c] of rs) { const r = document.createElementNS(N, 'rect'); for (const [k, v] of Object.entries({ x, y, width: w, height: h, ...(c ? { fill: c } : {}) })) r.setAttribute(k, v); n.append(r) } return n }
  const box = (cls, ...kids) => { const n = g(cls); n.append(...kids); return n }
  s.setAttribute('viewBox', '0 -2 18 14'); s.setAttribute('class', 'clawd ' + pose); s.setAttribute('aria-hidden', 'true'); s.style.setProperty('--t', `-${Date.now() % 60000}ms`)
  if (k === 'codex') { s.dataset.id = k; return dotPet(s, g('lap', [5, 6, 8, 5], [3, 11, 12, 1]), g('logo', [8, 8, 2, 1]), g('arm l', [3, 6, 2, 2]), g('arm r', [13, 6, 2, 2])) }
  if (k !== 'claude') { const p = pet(k); s.dataset.id = k; s.append(g('legs', ...p.legs), box('body', g('skin', ...p.skin), g('eyes', ...p.eyes), g('arm l', ...p.l), g('arm r', ...p.r)), g('lap', [5, 6, 8, 5], [3, 11, 12, 1]), g('logo', [8, 8, 2, 1])); return s }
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
// Another agent on the start page: only its figure and its name change. The rest stays where it is.
function helloAs() {
  const hi = $('log').querySelector('.hi'), wag = $('log').querySelector('.wag'); if (!hi || !wag) return hello()
  const a = face(agent, 'stand'), b = face(agent), name = el('span', {}, el('small', { textContent: 'With' }), who()); hi.firstChild.replaceWith(a); wag.replaceChildren(b, name); wag.setAttribute('aria-label', `Agent: ${who()}`)
  if (still()) return; for (const n of [a, b]) n.animate([{ scale: .55, opacity: .2 }, { scale: 1, opacity: 1 }], { duration: 340, easing: GLIDE }); name.animate([{ opacity: .2 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' })
}
function hello() {
  const h = new Date().getHours()
  $('log').replaceChildren(el('div', { className: 'hello' }, el('div', { className: 'hi' }, face(agent, 'stand'), el('h1', { textContent: h < 5 ? 'Up late?' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening' })),
    el('div', { className: 'wpipe' }, el('button', { className: 'where', onclick: pickFolder }, el('small', { textContent: 'New chats start in' }), short(cwd)), agents.length || missing.length ? el('button', { className: 'where wag', onclick: () => fromBar('agent', providers), ariaLabel: `Agent: ${who()}` }, face(agent), el('span', {}, el('small', { textContent: 'With' }), who())) : null), el('div', { id: 'homeIn' })))
  $('live').replaceChildren(); tail(); drawHome(); stick = false; $('scroll').scrollTop = 0; homeUsage()
}
const idOf = (id, ...a) => { const n = el(...a); n.dataset.id = id; return n }
// The parts of the home page come in together, once the running chats are known. Before, the usage meter was there first and then jumped down behind the message bar.
let calm = false; const listed = () => { if (calm) return; calm = true; drawHome(); if (!still()) for (const s of document.querySelectorAll('#homeIn .hsec')) s.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' }) }
setTimeout(() => listed(), 1500)
function drawHome() {
  const box = $('homeIn'); if (!box) return
  const all = (list.length ? list : store.get('homeList', [])).filter(s => !shelfOf(s)).sort((a, b) => b.at - a.at)
  const need = all.filter(s => s.asks), busy = all.filter(s => (s.busy || s.jobs) && !s.asks), rest = all.filter(s => !s.asks && !s.busy && !s.jobs).slice(0, 6)
  const row = s => { const k = s.asks ? 'ask' : s.busy || s.jobs ? 'busy' : s.unread ? 'new1' : '', d = k === 'ask' ? clawd('wave', s.agent) : k === 'busy' ? clawd('type', s.agent) : k && el('span', { className: 'st ' + k })
    return idOf(s.id, 'button', { className: 'hrow', onclick: () => openChat(s.id) }, d || null, el('span', { className: 'ht' }, el('b', { textContent: s.title }), el('small', { textContent: [s.asks ? 'Waiting for you' : s.busy ? 'Working' : s.unread && !s.jobs ? 'New reply' : '', s.jobs ? `${s.jobs} task${s.jobs > 1 ? 's' : ''} running` : '', s.agent ? agentName(s.agent) : '', short(s.cwd), s.where ? `in ${s.where}` : ''].filter(Boolean).join(' · ') })), el('time', { textContent: ago(s.at) })) }
  const sec = (t, kids, cls = '') => kids.length ? el('section', { className: 'hsec ' + cls }, el('h3', { textContent: t }), el('div', { className: 'hcard' }, ...kids)) : null
  const dirs = [...new Set(all.map(s => s.cwd))].slice(0, 6).map(d => el('button', { className: 'hrow', onclick: () => { cwd = d; store.set('cwd', short(d)); commands = []; probe(); hello(); paint(); if (matchMedia('(hover:hover) and (pointer:fine)').matches) T.focus() } }, icon('M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'), el('span', { className: 'ht' }, el('b', { textContent: short(d).split('/').pop() || '/' }), el('small', { textContent: short(d) })), short(d) === short(cwd) ? el('em', { textContent: 'Selected' }) : null))
  const lim = M.limits(null)
  const code = location.pathname.includes('/proxy/') ? location.pathname.split('/proxy/')[0] + '/' : location.pathname.startsWith('/pocket/') ? '/code/' : '', act = (d, t, f) => el('button', { className: 'hact', onclick: f }, icon(d), t)
  const acts = el('div', { className: 'hacts' }, act('M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z', 'Files', openFiles), code ? act('M8 7l-5 5 5 5M16 7l5 5-5 5', 'VS Code', () => open(code, '_blank', 'noopener')) : null, act('M5 7l5 5-5 5M12 18h7', 'Terminal', () => M.openTerm()))
  const app = matchMedia('(display-mode:standalone)').matches || navigator.standalone, ios = /iPhone|iPad/.test(navigator.userAgent)
  const pin = !app && !store.get('pinned', false) && (askInstall || ios) ? el('div', { className: 'hcard hpin' }, el('span', { className: 'ht' }, el('b', { textContent: 'Pin Pocket to this device' }), el('small', { textContent: askInstall ? 'It opens in its own window, with its own icon' : 'Tap Share, then Add to Home Screen' })), askInstall ? btn('pri', 'Pin', async () => { const e = askInstall; askInstall = null; e.prompt(); if ((await e.userChoice).outcome === 'accepted') store.set('pinned', true); drawHome() }) : null, btn('mini', 'Not now', () => { store.set('pinned', true); drawHome() })) : null
  fill(box, [...(!calm ? [acts] : [pin, acts, sec('Needs you', need.map(row), 'hot'), sec('Working now', busy.map(row)), lim.length ? el('section', { className: 'hsec use' }, h3('Usage'), el('div', { className: 'slims' }, ...lim)) : null, el('div', { className: 'hgrid' }, ...[sec('Continue', rest.map(row)), el('div', {}, ...[sec('Start in a folder', dirs), ].filter(Boolean))].filter(Boolean))]).filter(Boolean)])
  fitHome()
}
// Plan limits take a moment to read, so the last values stay on screen meanwhile.
let usageBusy = false
async function homeUsage(any) {
  if (usageBusy || !up || !any && !$('homeIn') || Date.now() - (store.get('usage', null)?.at || 0) < 5 * 60e3) return
  usageBusy = true; try { const u = await req('limits', { cwd }); store.set('usage', { at: Date.now(), limits: u.limits }); drawHome(); if ($('set').open && inCc() && setPage === 'quick') redraw(); M.drawStats() } catch {} usageBusy = false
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
  const note = el('input', { type: 'text', placeholder: `Tell ${who()} what to do instead`, hidden: true })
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
// By project: the chats of one project together, the one you used last on top. The server finds the project of each chat.
// Colours are given out in turn, and kept: projects next to each other never look the same.
const seat = p => { const l = store.get('projSeats', []); let i = l.indexOf(p); if (i < 0) { i = l.push(p) - 1; store.set('projSeats', l) } return i }
// A Material shape with something in it. Only the shape turns or changes into another one; what is in it stays upright.
const shape = (name, inside, cls = '') => { const n = el('i', { className: 'm3 ' + cls }, el('span', {}, ...[inside].flat())); n.style.setProperty('--m', `var(--m-${name})`); return n }
// The name and colour you gave a project, or its folder's name and a colour in turn.
const called = s => s.look?.name || s.project, tint = (p, look) => {
  const i = p ? seat(p) : 0, W = LOOK.tints; if (!W?.length || look?.hue != null) return { h: look?.hue ?? Math.round(12 + i * 137.5) % 360, ...(W?.length ? { pa: .32 } : {}) }
  // With a picture behind the page: its colours in turn, and when they run out the same ones lighter, then darker.
  const t = W[i % W.length]; return { h: t.h, c: t.c, l: Math.max(.38, Math.min(.86, t.l + [0, .14, -.14][Math.floor(i / W.length) % 3])), pa: .42 }
}
const wear = (n, t) => { for (const k in t) n.style.setProperty('--' + k, t[k]) }
addEventListener('pocket-tints', () => drawList())
const byProject = () => store.get('byProject', true)
// Where a chat is kept: '' is the list itself, 'old' the archive, 'made' the chats that agents started. One that waits for you is always in the list.
const shelfOf = s => s.archived ? 'old' : s.from != null && !s.asks ? 'made' : ''
let listBy = null, born = null, bornAt = 0, bornT = 0; const allOf = new Set()
// The chats of a project you just opened drop in one after the other; what is under them moves out of the way.
const drops = (p, from = 0) => { born = p; bornAt = from; clearTimeout(bornT); bornT = setTimeout(() => { born = null; drawList() }, 900) }
// A list that gets shorter: its button stays under the finger, whatever went away above it.
const hold = (box, find, draw) => { const y = find()?.getBoundingClientRect().top; draw(); const n = find(); if (n && y != null) box.scrollTop += (n.getBoundingClientRect().top - y) / (n.getBoundingClientRect().width / n.offsetWidth || 1) }
function moved(draw) {
  const box = $('list'), at = () => new Map([...box.querySelectorAll(':scope>[data-id]')].map(n => [n.dataset.id, { n, x: n.offsetLeft, y: n.offsetTop - box.scrollTop, w: n.offsetWidth }])), was = at(); draw(); if (still()) return
  for (const [k, { n, x, y, w }] of at()) {
    const o = was.get(k); if (!o || Math.abs(o.y - y) > 1600) continue; const f = {}, t = {}; if (o.x !== x || o.y !== y) { f.translate = `${o.x - x}px ${o.y - y}px`; t.translate = '0 0' }
    // A tile that becomes the head of its project grows to it, and the other way round.
    if (o.w !== w) { f.width = o.w + 'px'; t.width = w + 'px' }; if (Object.keys(f).length) n.animate([f, t], { duration: 420, easing: GLIDE })
  }
}
function row(s, small, plain) {
  const b = el('button', { className: 'row1' + (s.unread ? ' un' : ''), onclick: () => { side(false); openChat(s.id) } }, el('div', { className: 't' }, el('span', { textContent: s.title }), !plain && (s.asks || s.busy || s.jobs || s.unread) ? el('i', { textContent: s.asks ? 'Waiting' : s.busy || s.jobs ? 'Working' : 'New' }) : null), el('small', { textContent: (s.agent ? agentName(s.agent) + ' · ' : '') + small + (s.where ? ` · open in ${s.where}` : '') }))
  if (s.id === id) b.setAttribute('aria-current', 'true')
  const dots = el('button', { className: 'ic', onclick: () => chatSheet(s) }, icon('M5 12h.01M12 12h.01M19 12h.01')); dots.setAttribute('aria-label', 'Options for ' + s.title)
  return idOf(s.id, 'div', { className: 'r' }, b, dots)
}
function grouped(l) {
  const out = [], by = new Map(), need = l.filter(s => s.asks), work = l.filter(s => !s.asks && (s.busy || s.jobs)), open = store.get('projOpen', {})
  // One block: the head, then its chats as slices of it.
  const block = (key, p, name, all, rows, on, tap, more) => {
    const top = key === 'need' || key === 'work', fresh = all.filter(s => s.unread).length, k = tint(p, all[0].look), grey = !p || k.h < 0, edit = p && all[0].look ? () => projectSheet(p) : null, drop = born === p || born === true
    const h = idOf(key, 'div', { className: 'ph' + (grey ? ' none' : '') + (top ? ' ' + key : '') + (on ? ' on' : '') + (born === true ? ' in' : '') }, tap ? el('button', { className: 'phit', onclick: () => { if (!pressed) tap() }, ariaLabel: `${name}, ${all.length} chat${all.length > 1 ? 's' : ''}`, ariaExpanded: String(on) }) : null,
      el('span', { className: 'pname' }, el('b', {}, ...name.split(/(?<=[-_.])/).flatMap((w, i) => i ? [el('wbr'), w] : [w])), el('small', { textContent: [`${all.length} chat${all.length > 1 ? 's' : ''}`, top ? '' : ago(Math.max(...all.map(s => s.at))).replace(/^(\d+) (m|h|d)(in)?$/, '$1$2')].filter(Boolean).join(' · ') })), fresh && !on ? shape('sunny', String(fresh), 'new') : null, on && edit ? el('button', { className: 'ic', onclick: edit, ariaLabel: `Name and colour of ${name}` }, icon('M5 12h.01M12 12h.01M19 12h.01')) : null, tap ? el('span', { className: 'pgo' }, icon('M7 10l5 5 5-5')) : null)
    wear(h, k); h.style.setProperty('--n', out.filter(n => n.classList.contains('ph')).length); h.edit = edit; out.push(h); if (!on) return
    const kids = [...rows, more].filter(Boolean); kids.forEach((n, i) => { n.classList.add('pj'); if (grey) n.classList.add('none'); else wear(n, k); if (top) n.classList.add(key); n.style.setProperty('--n', Math.max(0, i - bornAt)); if (drop && i >= bornAt) n.classList.add('in'); if (i === kids.length - 1) n.classList.add('end') }); out.push(...kids)
  }
  if (need.length) block('need', '', 'Needs you', need, need.map(s => row(s, called(s) || short(s.cwd), true)), true)
  // Chats at work stand on their own, above the projects, and are always in view.
  if (work.length) block('work', '', 'Working', work, work.map(s => row(s, called(s) || short(s.cwd), true)), true)
  // A chat that waits or works still keeps the place of its project.
  for (const s of l) { if (!by.has(s.project)) by.set(s.project, []); if (!s.asks && !s.busy && !s.jobs) by.get(s.project).push(s) }
  ;[...by].filter(x => x[1].length).sort((a, b) => !a[0] - !b[0]).forEach(([p, all]) => {
    // A project is a tile until you open it, or when this chat is in it.
    const on = open[p] ?? all.some(s => s.id === id)
    // Never a button for one hidden chat: it would take the same room as the chat.
    const n = allOf.has(p) || all.length < 5 ? all.length : 3, pick = n => all.filter((s, i) => i < n || s.id === id || s.unread), shown = on ? pick(n) : [], less = on && shown.length === all.length && all.length > 4 && pick(3).length < all.length, key = 'm:' + p
    block('p:' + p, p, called(all[0]) || 'Other chats', all, shown.map(s => row(s, ago(s.at))), on, () => { store.set('projOpen', { ...store.get('projOpen', {}), [p]: !on }); allOf.delete(p); if (!on) drops(p); moved(drawList) },
      on && shown.length < all.length ? idOf(key, 'button', { className: 'pmore', textContent: `Show ${all.length - shown.length} more`, onclick: () => { allOf.add(p); drops(p, shown.length); moved(drawList) } })
        : less ? idOf(key, 'button', { className: 'pmore', textContent: 'Show less', onclick: () => { allOf.delete(p); const l = $('list'); moved(() => hold(l, () => [...l.children].find(x => x.dataset.id === key), drawList)) } }) : null)
  })
  return out
}
// Hold a project to change its name and colour.
let pressed = false, pressT = 0
$('list').addEventListener('pointerdown', e => { pressed = false; clearTimeout(pressT); const h = e.target.closest?.('.ph'); if (!h?.edit || e.target.closest('.ic') || e.button) return; const x = e.clientX, y = e.clientY, edit = h.edit; pressT = setTimeout(() => { pressed = true; buzz(20); edit() }, 460); const off = m => { if (m.type === 'pointermove' && Math.hypot(m.clientX - x, m.clientY - y) < 9) return; clearTimeout(pressT); for (const t of ['pointermove', 'pointerup', 'pointercancel']) removeEventListener(t, off) }; for (const t of ['pointermove', 'pointerup', 'pointercancel']) addEventListener(t, off) })
$('list').addEventListener('contextmenu', e => { const h = e.target.closest?.('.ph'); if (!h?.edit) return; e.preventDefault(); if (e.pointerType !== 'touch' && !pressed) h.edit() })
function projectSheet(p) {
  const look = list.find(s => s.project === p)?.look || {}, auto = tint(p), inp = el('input', { value: look.name || p, maxLength: 60, placeholder: p }); let hue = look.hue ?? null; inp.setAttribute('aria-label', 'Project name')
  const one = (h, n) => { const b = el('button', { onclick: () => { hue = h; draw(); buzz(10) }, ariaLabel: n }, shape('cookie9', h === null ? 'A' : '')); b.h = h; wear(b, h === null ? auto : { h }); if (h === -1) b.className = 'grey'; return b }, box = el('div', { className: 'phues' }, one(null, 'Automatic'), ...['Red', 'Orange', 'Amber', 'Lime', 'Green', 'Teal', 'Cyan', 'Blue', 'Indigo', 'Violet', 'Purple', 'Pink'].map((n, i) => one((i * 30 + 20) % 360, n)), one(-1, 'Grey'))
  const draw = () => { for (const b of box.children) b.setAttribute('aria-pressed', b.h === hue) }; draw(); box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'Colour')
  const send = async (name, hue) => { if (name !== p && list.some(s => s.project && s.project !== p && [s.project, called(s)].includes(name))) return toast('Another project has that name'); close(); try { await req('projectLook', { project: p, name, hue }) } catch (e) { toast(e.message) } }
  sheet('Project', inp, box, btn('pri', 'Save', () => send(inp.value.trim() || p, hue)), look.name || look.hue != null ? btn('sec', 'Back to automatic', () => send(p, null)) : null)
}
function drawList() {
  const known = list.some(s => s.project); if (known && !listBy) { listBy = el('div', { id: 'listby' }, segment('Sort chats', [[true, 'Projects'], [false, 'Recent']], byProject, v => { store.set('byProject', v); $('list').scrollTop = 0; if (v) drops(true); drawList() })); $('list').before(listBy) }
  const f = $('search').value.trim().toLowerCase(), box = $('list'), top = box.scrollTop; let day = ''
  const out = el('div')
  const now = new Date().setHours(0, 0, 0, 0), tidy = known && !f && !shelf && byProject(); if (listBy) listBy.hidden = !!f || !!shelf; box.classList.toggle('tidy', tidy)
  if (tidy) out.append(...grouped(list.filter(s => !shelfOf(s)).sort((a, b) => b.at - a.at)))
  // The chats of agents stand under the chat that started them, the last used first.
  const last = new Map(), kin = !f && shelf === 'made'; if (kin) for (const s of list) if (shelfOf(s) === 'made') last.set(s.from, Math.max(last.get(s.from) || 0, s.at))
  for (const s of [...list].sort((a, b) => (kin ? (last.get(b.from) || 0) - (last.get(a.from) || 0) || String(a.from).localeCompare(String(b.from)) : (b.asks > 0) - (a.asks > 0)) || b.at - a.at)) {
    if (tidy) break
    if (f && !(s.title + ' ' + s.cwd + ' ' + (s.project || '') + ' ' + (called(s) || '')).toLowerCase().includes(f) && !inText?.has(s.id)) continue
    if (!f && shelfOf(s) !== shelf) continue
    const d = kin ? s.from ? `From ${list.find(x => x.id === s.from)?.title || 'an older chat'}` : 'Only a command' : s.asks ? 'Needs you' : s.at >= now ? 'Today' : s.at >= now - 864e5 ? 'Yesterday' : s.at >= now - 7 * 864e5 ? 'Past week' : 'Older'
    if (d !== day) out.append(el('h3', { textContent: day = d }))
    out.append(row(s, called(s) || short(s.cwd)))
  }
  if (!f) {
    const turn = (to, text) => out.append(el('button', { className: 'more', textContent: text, onclick: () => { shelf = to; box.scrollTop = 0; drawList() } })), n = k => list.filter(s => shelfOf(s) === k).length
    if (shelf) turn('', 'Back to current chats'); else { if (n('made')) turn('made', `Started by agents (${n('made')})`); if (n('old')) turn('old', `Archived (${n('old')})`) }
  }
  if (!out.children.length) out.append(el('h3', { textContent: f ? 'No chats match' : 'No chats yet' }))
  fill(box, [...out.childNodes])
  const wants = list.filter(s => s.asks).length; try { wants ? navigator.setAppBadge?.(wants)?.catch(() => {}) : navigator.clearAppBadge?.()?.catch(() => {}) } catch {}
  box.scrollTop = top; $('dot').hidden = !list.some(s => (s.asks || s.unread) && s.id !== id)
}
let findT; $('search').oninput = () => { inText = null; drawList(); clearTimeout(findT); const q = $('search').value.trim(); if (q.length > 2) findT = setTimeout(async () => { try { const r = await req('search', { q }); if ($('search').value.trim() === q) { inText = new Set(r); drawList() } } catch {} }, 350) }
const side = o => { document.body.classList.toggle('side', o); if (o) { tx({ t: 'list' }); document.activeElement?.blur() } }
// On a laptop the chat list can be folded away. The choice is kept in this browser.
const roomy = matchMedia('(min-width:1000px)')
// Modern: files must not squeeze the chat. When all three do not fit, the chat list steps aside until files close, unless you bring it back.
let keepList = false
function room() {
  if (!filesOn) keepList = false
  const root = document.documentElement, z = root.currentCSSZoom || parseFloat(root.style.zoom) || 1, size = store.get('chatWidth', 'm'), cw = parseFloat(LOOK.SIZES.width[size]) || 820
  window.tuck = filesOn && wide.matches && isModern() && filesPos() === 'right' && size !== 'f' && !keepList && innerWidth / z - 600 < cw
  root.classList.toggle('slim', store.get('slim', false) || window.tuck)
}
addEventListener('resize', () => room()); addEventListener('pocket-look', () => room())
function fold(o, focus = true) { if (!o && window.tuck) { keepList = true; window.tuck = false } store.set('slim', o); document.documentElement.classList.toggle('slim', o); if (o) document.body.classList.remove('side'); else tx({ t: 'list' }); if (focus) $(o ? 'menu' : 'fold').focus({ preventScroll: true }) }
$('fold').onclick = () => fold(true)
addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'b' && roomy.matches && !document.querySelector('dialog[open]')) { e.preventDefault(); fold(!document.documentElement.classList.contains('slim'), false) } })
$('menu').onclick = () => roomy.matches ? fold(false) : side(true); $('scrim').onclick = () => { const over = document.documentElement.classList.contains('mob') && document.body.classList.contains('side'); side(false); if (!wide.matches && !over) showFiles(false) }

function reset() { hand = null; drawHand(); jobs = []; drawJobs();  settle(); shownChat = null; picked = false; owed = null;  store.set('draft.' + (id || 'new'), $('text').value); asks = []; commands = []; tools.clear(); partial = null; st = {}; where = null; loaded = 0; stick = true; pics = []; files = []; marks = []; $('cards').replaceChildren(); $('live').replaceChildren(); drawPics() }
function openChat(to, push = true) {
  M?.chat()
  reset(); id = to; title = list.find(x => x.id === to)?.title || ''; agent = list.find(x => x.id === to)?.agent || 'claude'; picks(); clearNotes()
  $('log').replaceChildren(el('div', { className: 'note', textContent: 'Loading…' })); tail()
  if (push) history.pushState({ chat: 1 }, '', '#' + to)
  $('text').value = store.get('draft.' + to, ''); grow(); tx({ t: 'open', id: to }); loadMarks(); drawList(); paint()
}
function newChat(push = true) {
  M?.chat()
  reset(); id = null; title = ''; cwd = store.get('cwd', '~'); agent = newAgent(); picks(); matchVs(); tx({ t: 'leave' }); probe(); side(false)
  if (push && location.hash) history.pushState({}, '', location.pathname)
  $('text').value = store.get('draft.new', ''); grow(); hello(); drawList(); paint()
}
$('new').onclick = $('new2').onclick = $('home').onclick = () => newChat()
addEventListener('popstate', e => {
  // Settings on a phone have their own steps in the history, so going back goes one page back in them.
  if (skipPop) { skipPop = false; return }
  const n = e.state?.set || 0
  if (setDepth) { if (n && n < setDepth) { setDepth = n; return goPage('quick', -1) } setDepth = 0; return close() }
  if (n) return history.back()     // a step left behind by settings that are closed
  side(false); close(); const h = location.hash.slice(1); h ? openChat(h, false) : newChat(false) })

// ---------- bottom sheets ----------
// A panel opened from the message bar grows out of the bar itself. Others open over the page.
let panel = null, inBar = false, closing = false
const body = () => $(panel === 'bar' ? 'dockin' : 'sheetin'), scroller = () => $(panel === 'bar' ? 'dockin' : 'sheet')
let flowing = null
// The parts of the bar glide to their new places instead of jumping; parts that come or go fade. Places are counted from the bar's lower left corner.
const parts = b => { const q = b.getBoundingClientRect(), m = new Map(); if (still()) return m; for (const n of b.querySelectorAll(':scope>textarea,.row>:not(.sp)')) if (n.getClientRects().length) { const r = n.getBoundingClientRect(); m.set(n, { x: r.left - q.left, y: r.top - q.bottom, w: r.width, h: r.height }) } return m }
function glide(b, was) {
  if (!was.size) return; for (const g of b.querySelectorAll('.ghost')) g.remove()
  const now = parts(b), z = b.currentCSSZoom || 1, o = { duration: FLOW.duration, easing: GLIDE }
  for (const [n, r] of now) { const a = was.get(n); if (!a) n.animate([{ opacity: 0 }, { opacity: 0, offset: .25 }, { opacity: 1 }], { duration: 280 }); else if (Math.abs(a.x - r.x) + Math.abs(a.y - r.y) > 1) n.animate([{ transform: `translate(${(a.x - r.x) / z}px,${(a.y - r.y) / z}px)` }, { transform: 'none' }], o) }
  for (const [n, a] of was) if (!now.has(n) && n.isConnected && !n.hidden) { const g = n.cloneNode(true); g.removeAttribute('id'); g.classList.add('ghost'); g.inert = true; Object.assign(g.style, { left: a.x / z + 'px', bottom: -(a.y + a.h) / z + 'px', width: a.w / z + 'px', height: a.h / z + 'px' }); b.append(g); g.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards' }).onfinish = () => g.remove() }
}
// The box gets its new size at once, and only a cut edge moves over it. So nothing inside is laid out again on the way, and it stays smooth.
// The curve is logarithmic: every moment covers the same share of the way that is left, so it answers at once and comes in very softly. The second
// term is a ramp of about two frames, or the first picture would be a jump. All larger movements use it, in CSS as --glide and --soft.
const GLIDE = CSS.supports('transition-timing-function', 'linear(0,1)') ? (x => `linear(${Array.from({ length: 41 }, (_, i) => +(x(i / 40) / x(1)).toFixed(4)).join()})`)(t => 1 - (22 * Math.exp(-6 * t) - 6 * Math.exp(-22 * t)) / 16) : 'cubic-bezier(.16,.8,.2,1)'
for (const v of ['--glide', '--soft']) document.documentElement.style.setProperty(v, GLIDE)
const FLOW = { duration: 420, easing: GLIDE, fill: 'forwards' }
const settled = f => flowing ? setTimeout(() => settled(f), 60) : f()
// An open panel lies over the page: the shade behind the bar keeps the size of the bar.
const over = tall => { const b = $('box'), bare = panel === 'bar' || closingBar || [...b.parentElement.children].every(x => x === b || !x.offsetHeight), h = bare ? [$('dock'), $('cmds')].reduce((n, x) => n + (x.offsetHeight && x.offsetHeight + (parseFloat(getComputedStyle(x).marginBottom) || 0)), 0) : 0; b.style.marginTop = h || tall ? -(h + (tall || 0)) + 'px' : '' }
let closingBar = false
// Everything that moves the bar at the same moment is one movement: the panel, the tab bar that makes room, and the keyboard that leaves (`lead`).
let lead = null, wasAt = null
// What is still to be done when a movement ends (a closing panel is put away then). Another movement that comes in between does it first,
// or the panel would stay in the bar, unseen but at its full height.
let ending = null
function flow(change, end, shut) {
  const b = $('box'), f = b.parentElement, low = () => b.getBoundingClientRect().bottom, y0 = wasAt ?? low(), go = lead; lead = wasAt = null; f.classList.add('snap'); const cut = flowing && parseFloat(getComputedStyle(b).clipPath.slice(6)) || 0, h0 = b.offsetHeight - cut, was = parts(b), left = ending; ending = null; flowing?.cancel(); flowing = null; b.classList.remove('flow'); b.style.height = ''
  if (panel === 'bar') closingBar = false; else left?.()
  go?.(); change(); over(); const full = b.offsetHeight, h1 = shut ? shut() : full; if (!shut) glide(b, was)
  ending = end; const fin = () => { flowing?.cancel(); ending = flowing = null; b.classList.remove('flow'); b.style.height = ''; end?.(); over(); foot() }
  const dy = (y0 - low()) / (b.currentCSSZoom || 1); f.classList.remove('snap')
  if (still() || Math.abs(h0 - h1) < 1 && Math.abs(dy) < 1) return fin()
  const top = Math.max(h0, h1, full), r = getComputedStyle(b).borderTopLeftRadius, edge = h => `inset(${top - h}px 0px 0px round ${r})`
  over(top - full); b.classList.add('flow'); b.style.height = top + 'px'; flowing = b.animate([{ clipPath: edge(h0), translate: `0 ${dy}px` }, { clipPath: edge(h1), translate: '0 0' }], FLOW); flowing.onfinish = fin
}
let sheetNow = '', fading = null, swap = false
// The fade of a closing panel must never outlive it: another panel may open before it is over.
const unfade = () => { fading?.cancel(); fading = null }
function sheet(t, ...kids) {
  settle(); sheetNow = t
  menuDraw = null; kids = kids.filter(Boolean); closing = false
  if (inBar || panel === 'bar') {
    const same = panel === 'bar' && $('dockhead').dataset.t === t, x = el('button', { className: 'ic', onclick: close }, icon('M6 6l12 12M18 6L6 18')); x.setAttribute('aria-label', 'Close')
    const find = kids.filter(k => k.matches('.find')), top = kids.find(k => k.matches('.agrow,.dtop')), how = swap ? 'swap' : 'in'; swap = false; const rest = kids.filter(k => k !== top && !find.includes(k) && !k.shut)
    panel = 'bar'; unfade(); $('dock').classList.remove('out')
    flow(() => { document.body.classList.add('docked'); $('cmds').hidden = true; $('dock').hidden = false; $('dockhead').dataset.t = t; $('dockhead').replaceChildren(el('div', { className: 'dt' + (top ? ' ags' : '') }, el('h2', { textContent: t }), ...(top ? [top] : []), x), ...find); $('dockin').replaceChildren(...rest); if (!same) { $('dockin').scrollTop = 0; $('dock').classList.remove('in', 'swap'); void $('dock').offsetWidth; $('dock').classList.add(how) } })
  } else {
    panel = 'page'; $('sheetin').replaceChildren(el('h2', { textContent: t }), ...kids); if (!$('sheet').open) { $('sheet').showModal(); document.activeElement?.blur() } $('sheet').scrollTop = 0
  }
}
function close() {
  settle()
  if ($('set').open) $('set').close()
  if (panel === 'page') { panel = null; if ($('sheet').open) $('sheet').close() }
  // Another panel may follow in the same tap, so the bar only shrinks if none does.
  else if (panel === 'bar' && !closing) { closing = true; queueMicrotask(() => { if (closing) shrink() }) }
}
function shrink() {
  closing = false; panel = null; menuDraw = null
  if ($('dock').contains(document.activeElement)) document.activeElement.blur()
  const d = $('dock'); d.classList.remove('in', 'swap'); d.classList.add('out'); closingBar = true
  const fade = still() ? null : () => d.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 210, easing: 'ease-out', fill: 'forwards' }); unfade()
  flow(() => document.body.classList.remove('docked'), () => { closingBar = false; unfade(); d.hidden = true; d.classList.remove('out'); $('dockhead').replaceChildren(); $('dockin').replaceChildren(); delete $('dockhead').dataset.t }, () => { d.hidden = true; const h = $('box').offsetHeight; d.hidden = false; fading = fade?.(); return h })
}
const fromBar = (name, f) => { if (panel === 'bar' && $('dockhead').dataset.from === name) return close(); afterKeys(() => { inBar = true; try { f() } finally { inBar = false } $('dockhead').dataset.from = name }) }
$('sheet').onclick = e => { if (e.target === $('sheet')) close() }
$('sheet').addEventListener('close', () => { if ($('sheet').open) return; if (panel === 'page') panel = null; setTimeout(() => { if (!$('sheet').open) $('sheetin').replaceChildren() }, still() ? 0 : 320) })
document.addEventListener('pointerdown', e => { if (panel === 'bar' && !$('box').contains(e.target) && !$('sheet').open) close() })
addEventListener('keydown', e => { if (e.key === 'Escape' && panel === 'bar') { e.stopPropagation(); e.preventDefault(); close(); T.focus() } }, true)
const shut = () => Object.assign(btn('sec', 'Close', close), { shut: true })
const opt = (t, d, sel, f) => { const b = el('button', { className: 'opt', onclick: () => { close(); f() } }, t, d ? el('small', { textContent: d }) : null); b.setAttribute('aria-pressed', sel); return b }
const modeSheet = () => sheet('Permissions', ...Object.entries(modes()).map(([k, [t, d]]) => opt(t, d, k === mode, () => k === 'bypassPermissions' && mode !== k ? askBypass() : setMode(k))))
$('mode').onclick = () => fromBar('mode', modeSheet)
function setMode(k) { mode = k; if (A()) keepPick(); else if (k !== 'bypassPermissions') store.set('mode', k); if (st.live && !hand) owe({ t: 'mode', mode: k }); paint() }
function askBypass() { sheet('Turn on Bypass?', el('p', { textContent: who() + ' will run any command and change any file on this box without asking, including deleting things or pushing code. Text in a web page or file could also trick it into doing harm. It stays on for this chat until you change it.' }), btn('sec danger', 'Turn on for this chat', () => { close(); setMode('bypassPermissions') }), btn('pri', 'Cancel', close)) }
const EFFORT = { none: 'None', off: 'Off', minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max' }
const info = v => mods().find(m => (m.value === 'default' ? '' : m.value) === v) || (v ? mods().find(m => m.full === v && m.value !== 'default') : undefined)
// The list to choose from, and the row in it for the model in use. A model that the list does not have (any more) gets a row of its own:
// a picker that points at another model than the one in use would be wrong.
const rowOf = l => { const at = f => l.findIndex(f), i = at(x => (x.value === 'default' ? '' : x.value) === model); return i >= 0 ? i : at(x => x.full && x.value !== 'default' && x.full === (model || info('')?.full)) }
const withMine = l => !model || rowOf(l) >= 0 ? l : [...l, { value: model, name: nice(model), description: 'Not in the list now', efforts: effort ? [effort] : [] }]
const choices = () => { const l = A() ? mods() : models.filter(x => x.value !== 'default'); return model || rowOf(l) >= 0 ? withMine(l) : mods() }
const sigOf = l => l.map(x => x.value + ':' + x.name).join()
// A readable name for a model that is not in the list: claude-opus-5-5 is Opus 5.5.
const nice = m => { const x = String(m).match(/^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-|$)/); return x ? `${x[1][0].toUpperCase() + x[1].slice(1)} ${x[2]}${x[3] ? '.' + x[3] : ''}` : m }
const toggle = (t, d, on, f, off) => { const b = el('button', { className: 'tog', disabled: !!off, onclick: () => f(!on) }, el('span', {}, t, d ? el('small', { textContent: d }) : null), el('i')); b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', on); return b }
const keepOpen = (t, d, sel, f) => { const b = opt(t, d, sel, () => {}); b.onclick = f; return b }
let picked = false
// A wheel that still turns and a slider just let go have chosen already. Whoever goes on before they rest calls `settle`, so the choice is never lost.
const soon = new Set(), settle = () => { for (const f of [...soon]) { soon.delete(f); f() } }
function tune(ch) {
  if ('model' in ch) { model = ch.model; if (!('effort' in ch) && !A() && matching()) effort = vsEffort(model) || effort }
  if ('effort' in ch) effort = ch.effort
  if ('fast' in ch) fast = ch.fast
  const m = info(model)
  if (m && effort && !m.efforts.includes(effort)) effort = ''
  if (m && !m.fast) fast = false
  if ('think' in ch) think = ch.think
  if (m && !m.thinkOff) think = true
  picked = true
  if (A()) keepPick(); else if (!matching()) { store.set('model', model); store.set('effort', effort); store.set('fast', fast); store.set('think', think) }
  if (st.live && !hand) owe(tuned())
  paint()
}
const SAY = { get '' () { return A() ? 'The agent decides' : 'Claude Code decides' }, low: 'Quick and light', medium: 'Balanced', high: 'For hard problems', xhigh: 'Long and careful', max: 'Slowest, uses the most' }
// The sky in the effort slider. Ahead of the thumb the stars are quiet. Behind it they burn and stream, and strands of energy run into the thumb.
// `heat` is the step (0 to 1), `kick` the speed of the thumb. Time runs faster with both, so nothing jumps when they change.
// The big stars are the places where it stops, one for each of the `n` steps after the first. On a phone all of it is calmer.
function sky(bar, n) {
  const calm = desk() ? 1 : .5
  const cv = el('canvas'), g = cv.getContext('2d'), any = Math.random, lots = (n, f) => Array.from({ length: n }, f)
  const far = lots(26, (_, i) => ({ x: (i + any()) / 26, y: .14 + .72 * any(), r: 1.1 + 2 * any() ** 2, f: any() * 6.3 })), near = lots(34, () => ({ x: any(), y: .1 + .8 * any(), r: 1.3 + 2.4 * any() ** 2, v: .5 + any(), f: any() * 6.3 }))
  let bits = [], w = 0, h = 0, pos = 0, goal = 0, heat = 0, want = 0, kick = 0, raf = 0, last = 0, t = 0, held = false, ink = '#fff'
  const star = (x, y, r) => { g.beginPath(); g.moveTo(x, y - r); for (const [a, b] of [[r, 0], [0, r], [-r, 0], [0, -r]]) g.quadraticCurveTo(x, y, x + a, y + b); g.fill() }
  const draw = dt => {
    const was = pos; pos += (goal - pos) * (1 - Math.exp(-dt / (held ? .03 : .1))); if (Math.abs(goal - pos) < .0005) pos = goal; heat += (want - heat) * (1 - Math.exp(-dt / .25)); kick = dt ? Math.max(kick * Math.exp(-dt / .4), Math.min(1, Math.abs(pos - was) / dt * .3)) : 0
    t += dt * (.4 + heat * 1.3 + kick * 1.6) * (.4 + .6 * calm); bar.style.setProperty('--p', pos.toFixed(4)); if (!w) return
    const auto = bar.classList.contains('auto'), end = auto ? 0 : h / 2 + pos * (w - h), mid = h / 2; g.clearRect(0, 0, w, h); g.fillStyle = ink
    for (const s of far) { const x = s.x * w; if (x < end + (auto ? 0 : h / 2)) continue; g.globalAlpha = .16 + .34 * (.5 + .5 * Math.sin(t * 2.2 + s.f)) ** 2; star(x, s.y * h, s.r) }
    const stop = (i, r) => star(h / 2 + i / n * (w - h), mid, r)
    for (let i = 0; i <= n; i++) if (auto || h / 2 + i / n * (w - h) > end + 14) { g.globalAlpha = .62; stop(i, 6.5) }
    if (!auto) {
      g.save(); g.beginPath(); g.rect(0, 0, end, h); g.clip(); g.fillStyle = g.strokeStyle = '#fff'; g.lineCap = 'round'
      for (let k = 0, n = 2 + Math.round(heat * 2 * calm); k < n; k++) {
        g.beginPath(); for (let x = -4; x <= end + 4; x += 4) { const u = Math.max(0, x / end), y = mid + (1 - u ** 4) * Math.min(1, Math.max(0, x) / 70) ** 1.5 * h * (.15 + .2 * heat) * Math.sin(x * (.026 + k * .006) - t * (2.6 + k * .5) + k * 2.1); x < 0 ? g.moveTo(x, y) : g.lineTo(x, y) }
        g.setLineDash([]); g.lineWidth = 5; g.globalAlpha = (.07 + .07 * heat) * calm; g.stroke(); g.lineWidth = 1; g.globalAlpha = (.2 + .15 * heat) * (.3 + .7 * calm); g.stroke()
        g.setLineDash([22 + 20 * heat, 74]); g.lineDashOffset = -(t * (95 + k * 22) + k * 41); g.lineWidth = 1.8; g.globalAlpha = (.4 + .5 * heat) * (.3 + .7 * calm); g.stroke()
      }
      g.setLineDash([])
      const v = 16 + (130 * heat + 160 * kick) * calm, many = Math.round((7 + 27 * heat) * calm * Math.min(1, end / w + .2))
      for (const s of near.slice(0, many)) {
        s.x += s.v * v * dt / w; let x = s.x * w; if (x > end) { s.x = x > end + 30 ? any() * end / w : 0; s.y = .1 + .8 * any(); x = s.x * w }
        const u = x / end, y = mid + (s.y * h - mid) * (1 - u ** 5), a = Math.min(1, x / 24) * (.55 + .45 * Math.sin(t * 5 + s.f)), tail = s.v * v * .11
        if (tail > 4) { g.globalAlpha = a * .4; g.lineWidth = s.r * .45; g.beginPath(); g.moveTo(x - tail, y); g.lineTo(x, y); g.stroke() } g.globalAlpha = a; star(x, y, s.r * (1 + heat * .25))
      }
      g.globalAlpha = .95; for (let i = 0; i <= n; i++) if (h / 2 + i / n * (w - h) < end - 14) stop(i, 5.5)
      g.restore()
    }
    bits = bits.filter(b => (b.t += dt) < b.life); g.fillStyle = '#fff'; for (const b of bits) { const u = b.t / b.life; b.x += b.vx * dt * (1 - u); b.y += b.vy * dt * (1 - u); g.globalAlpha = 1 - u; star(b.x, b.y, b.r * (1 - u * .6)) } g.globalAlpha = 1
  }
  // It runs only while it is on the page. The battery saver halves its frames; with movement off, it is a picture.
  const step = now => { if (!cv.isConnected) { raf = 0; return } raf = requestAnimationFrame(step); if (document.body.classList.contains('calm') && now - last < 30) return; draw(Math.min(.05, (now - last) / 1000)); last = now }
  const wake = () => { if (still()) { pos = goal; heat = want; draw(0) } else if (!raf && cv.isConnected) { last = performance.now(); raf = requestAnimationFrame(step) } }
  new ResizeObserver(() => { w = bar.offsetWidth; h = bar.offsetHeight; if (!w) return; const d = Math.min(3, devicePixelRatio * (bar.currentCSSZoom || 1)); cv.width = Math.round(w * d); cv.height = Math.round(h * d); g.setTransform(d, 0, 0, d, 0, 0); ink = getComputedStyle(bar).color; draw(0); wake() }).observe(bar)
  return { cv, go(p, hold) { goal = p; held = !!hold; if (!w) pos = p; wake() }, lit(p) { want = p; if (!w) heat = p; wake() },
    burst(many) { if (!w || still()) return; for (let i = 0; i < many * calm; i++) { const a = any() * 6.3, v = 50 + 130 * any(); bits.push({ x: h / 2 + goal * (w - h), y: h / 2, vx: Math.cos(a) * v * 1.6, vy: Math.sin(a) * v * .5, r: 2 + 3 * any(), t: 0, life: .45 + .5 * any() }) } } }
}
// The effort slider. It follows the finger, then settles on the nearest step.
function effortBar(m) {
  const all = m.efforts, n = all.length - 1, name = el('b')
  const thumb = el('div', { className: 'thumb' }, icon('M12 1.5c.9 7 3.5 9.6 10.5 10.5-7 .9-9.6 3.5-10.5 10.5-.9-7-3.5-9.6-10.5-10.5 7-.9 9.6-3.5 10.5-10.5z')), rail = el('div', { className: 'rail' }, thumb), bar = el('div', { className: 'eff', tabIndex: 0 }), stars = sky(bar, n), reset = btn('mini', 'Use default', () => { set(''); save() })
  bar.append(el('div', { className: 'fill' }, el('i', { className: 'halo' })), stars.cv, rail)
  bar.setAttribute('role', 'slider'); bar.setAttribute('aria-label', 'Thinking effort'); bar.setAttribute('aria-valuemin', 0); bar.setAttribute('aria-valuemax', n)
  let cur = effort, t
  const shown = () => cur || all[0]
  const light = p => { bar.style.setProperty('--l', p); stars.lit(p) }
  const words = () => { const w = cur ? EFFORT[cur] || cur : 'Default'; if (name.k !== w) { name.k = w; if (name.textContent && !still()) thumb.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.18)' }, { transform: 'scale(1)' }], { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' }); name.textContent = /^(none|off)$/.test(cur) ? 'No thinking' : w; if (!still()) name.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' }) }
    const i = all.indexOf(shown()); bar.setAttribute('aria-valuenow', i); bar.setAttribute('aria-valuetext', w); bar.classList.toggle('auto', !cur); bar.classList.toggle('top', i === n && !!cur); reset.style.visibility = cur ? '' : 'hidden' }
  const set = v => { const v0 = cur; cur = v; words(); const p = Math.max(0, all.indexOf(shown())) / n; if (p === 1 && cur && v0 !== cur) stars.burst(18); stars.go(p); light(p) }
  const keep = () => { clearTimeout(t); soon.delete(keep); if (cur !== effort) tune({ effort: cur }) }, save = () => { clearTimeout(t); soon.add(keep); t = setTimeout(keep, 200) }
  const from = e => { const b = bar.down?.box || bar.getBoundingClientRect(), k = b.height / 2; return Math.min(1, Math.max(0, (e.clientX - b.left - k) / (b.width - 2 * k))) }
  // Each stop holds the thumb: near it the thumb hardly moves with the finger, then it lets go and jumps to the next one.
  const hold = p => { const i = Math.round(p * n), d = (p * n - i) * 2; return (i + Math.sign(d) * Math.abs(d) ** 3.2 / 2) / n }
  const notch = ratchet(28), drag = e => { bar.classList.remove('auto'); const p = from(e), v = all[Math.round(p * n)]; if (v !== cur) { cur = v; words(); light(all.indexOf(v) / n); stars.burst(v === all[n] ? 18 : 5); buzz(SNAP) } notch(p); stars.go(hold(p), true) }
  bar.onpointerdown = e => { if (e.button) return; bar.setPointerCapture(e.pointerId); notch(null); bar.down = { x: e.clientX, moved: false, box: bar.getBoundingClientRect() } }
  bar.onpointermove = e => { if (!bar.down) return; if (!bar.down.moved && Math.abs(e.clientX - bar.down.x) < 5) return; bar.down.moved = true; bar.classList.add('drag'); drag(e) }
  bar.onpointerup = e => { if (!bar.down) return; const p = from(e); if (!bar.down.moved) buzz(SNAP); bar.classList.remove('drag'); bar.down = null; set(all[Math.round(p * n)]); save() }
  bar.onpointercancel = () => { if (!bar.down) return; const moved = bar.down.moved; bar.down = null; bar.classList.remove('drag'); set(cur); if (moved) save() }
  bar.onkeydown = e => { const i = all.indexOf(shown()), to = !cur ? 0 : { ArrowRight: i + 1, ArrowUp: i + 1, ArrowLeft: i - 1, ArrowDown: i - 1, Home: 0, End: n }[e.key]; if (to == null || !/^(Arrow|Home|End)/.test(e.key)) return; e.preventDefault(); set(all[Math.min(n, Math.max(0, to))]); save() }
  set(cur)
  const box = el('div', { className: 'think-set' }, el('div', { className: 'eh' }, el('span', {}, name), reset), bar)
  box.steps = all.join(); box.sync = () => { if (!bar.down && !soon.has(keep) && cur !== effort) set(effort) }; return box
}
// The models as a wheel: turn it, and the one in the middle is used. It has no end: each row is moved to wherever it is needed next.
// The wheel has a movement of its own instead of the browser's scrolling. When you let go it is already known on which row it will stop,
// and it slows down right into that row, so there is no second movement to straighten it.
// `o` makes it a wheel of something else: then turning only shows, and a tap on the one in the middle chooses it.
function wheel(l, o) {
  const w = el('div', { className: 'wheel' + (o ? ' tall' : ''), tabIndex: 0 }), H = o ? 54 : 48, N = l.length, all = N * Math.ceil(10 / N), mod = (i, n = N) => (i % n + n) % n
  const at = () => o ? o.at : Math.max(0, rowOf(l)); let pos = at(), goal = pos, raf = 0, now = null
  // The models lie around a drum: `turn` is the angle from one to the next. A taller wheel has a larger drum, so it is always filled to its edges.
  let turn = 26, far = o ? 4 : 3.2; const rad = Math.PI / 180, drum = d => { const a = Math.max(-86, Math.min(86, d * turn)), R = H / Math.sin(turn * rad); return `translateY(${R * Math.sin(a * rad)}px) perspective(500px) translateZ(${R * (Math.cos(a * rad) - 1) * .6}px) rotateX(${-a}deg)` }
  const rows = Array.from({ length: all }, (_, i) => { const x = l[i % N], b = el('button', { tabIndex: -1, onclick: () => tap(b) }, ...(o ? o.row(x) : [x.name, x.ends ? el('small', { textContent: 'until ' + new Date(x.ends).toLocaleDateString([], { day: 'numeric', month: 'short' }) }) : null])); b.k = x.id; b.setAttribute('role', 'option'); if (i >= N) b.setAttribute('aria-hidden', true); return b }); w.append(...rows); w.setAttribute('role', 'listbox'); w.setAttribute('aria-label', o?.name || 'Model')
  const draw = () => {
    const c = Math.round(pos)
    rows.forEach((b, k) => { const i = pos + mod(k - pos + all / 2, all) - all / 2, d = i - pos, a = Math.min(1, Math.abs(d) / far), hide = Math.abs(d) >= far; if (hide && b.off) return; b.off = hide; b.i = Math.round(i); b.style.visibility = hide ? 'hidden' : ''; b.style.opacity = 1 - a * (o ? .85 : .8)
      b.style.transform = o ? `translateY(${d * H}px) perspective(1600px) rotateX(${Math.max(-70, Math.min(70, d * -18))}deg) scale(${1 - a * a * .5})` : drum(d); b.setAttribute('aria-selected', b.i === c) })
    if (c === now) return; if (now !== null) buzz(12); now = c
    o?.turn(l[mod(c)])
  }
  const stop = () => { cancelAnimationFrame(raf); raf = 0 }
  const early = () => { stop(); pos = goal; end() }
  const end = () => { soon.delete(early); pos = goal = mod(Math.round(pos), all); now = pos; draw(); const x = l[mod(pos)]; if (!o && x.value !== l[at()].value) tune({ model: x.value === 'default' ? '' : x.value }) }
  // To row `g` in `ms`. The curve starts with the speed 4 × way / ms, so a flick goes on exactly as fast as the finger left it.
  const run = (g, ms) => { stop(); goal = g; const from = pos, t0 = performance.now(); if (still() || Math.abs(g - from) < .002) { pos = g; draw(); return end() } if (!o) soon.add(early)
    const step = () => { if (!w.isConnected || !panel) { soon.delete(early); return stop() } const t = Math.min(1, (performance.now() - t0) / ms); pos = g - (g - from) * (1 - t) ** 4; draw(); if (t < 1) raf = requestAnimationFrame(step); else { raf = 0; end() } }; raf = requestAnimationFrame(step) }
  const to = g => run(g, 380), tap = b => { if (drag?.used) return; if (b.i !== Math.round(pos)) to(b.i); else if (o) o.tap(l[mod(b.i)]) }
  // The finger leads. The speed is that of its last 90 ms.
  let drag = null
  w.onpointerdown = e => { if (e.button) return; drag = { id: e.pointerId, y: e.clientY, pos, used: !!raf, on: true, z: w.currentCSSZoom || 1, log: [[e.timeStamp, e.clientY]] }; stop() }
  w.onpointermove = e => { const d = drag; if (!d?.on || e.pointerId !== d.id) return; const y = e.clientY - d.y; if (!d.go) { if (Math.abs(y) < 5) return; d.go = d.used = true; d.y = e.clientY; w.setPointerCapture(d.id); return }
    pos = d.pos - y / d.z / H; d.log.push([e.timeStamp, e.clientY]); while (d.log.length > 2 && e.timeStamp - d.log[0][0] > 90) d.log.shift(); raf ||= requestAnimationFrame(() => { raf = 0; draw() }) }
  w.onpointerup = w.onpointercancel = e => {
    const d = drag; if (!d?.on || e.pointerId !== d.id) return; d.on = false; if (!d.used) return; stop()
    const [t, y] = d.log[0], v = d.go && e.type === 'pointerup' && e.timeStamp - d.log.at(-1)[0] < 60 ? Math.max(-.09, Math.min(.09, (y - d.log.at(-1)[1]) / d.z / H / Math.max(8, d.log.at(-1)[0] - t))) : 0
    if (Math.abs(v) < .002) return run(Math.round(pos), 320)
    let g = Math.round(pos + v * 300); if ((g - pos) * v <= 0) g = v > 0 ? Math.ceil(pos + .01) : Math.floor(pos - .01); run(g, Math.max(320, Math.min(1500, 4 * (g - pos) / v)))
  }
  // A mouse wheel goes row by row, a touchpad follows the fingers.
  let rest = 0; w.addEventListener('wheel', e => { e.preventDefault(); const y = e.deltaMode ? e.deltaY * 34 : e.deltaY; if (Math.abs(y) >= 50) return to(Math.round(goal) + Math.sign(y)); stop(); pos += y / H; goal = pos; draw(); clearTimeout(rest); rest = setTimeout(() => run(Math.round(pos), 320), 90) }, { passive: false })
  w.onkeydown = e => { const d = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (d) { e.preventDefault(); to(Math.round(goal) + d) } else if (o && e.key === 'Enter') { e.preventDefault(); o.tap(l[mod(Math.round(goal))]) } }
  // The model was changed elsewhere: turn to it, the short way round. A wheel in your hand stays yours.
  if (!o) { w.sig = sigOf(l); w.sync = () => { const i = at(), d = mod(i - Math.round(pos) + Math.floor(N / 2)) - Math.floor(N / 2); if (!raf && !drag?.on && d) to(Math.round(pos) + d) } }
  if (!o) new ResizeObserver(() => { const t = w.clientHeight > 250 ? 17.5 : 26; if (t !== turn) { turn = t; far = t < 20 ? 3.9 : 3.2; draw() } }).observe(w)
  draw(); return el('div', { className: 'wbox' }, o?.cut, w)
}
// With the wheel both switches are always there, so the panel keeps its height from model to model.
const modelPair = m => [toggle('Fast', '', !!m?.fast && fast, v => tune({ fast: v }), !m?.fast), toggle('Thinking', '', think, v => tune({ think: v }), !m?.thinkOff)]
// For the other agents this place leads to their own page.
const optionsOf = k => { close(); AG.at(k); settings('agents') }
const agentOpts = (k = agent) => [...(k === 'opencode' ? [['Provider', 'M12 5v14M5 12h14', () => { AG.at('opencode', true); close(); settings('agents') }]] : []), ['Options', 'M4 8h9M17 8h3M4 16h3M11 16h9M13 8a2 2 0 1 0 4 0 2 2 0 0 0-4 0zM7 16a2 2 0 1 0 4 0 2 2 0 0 0-4 0z', () => optionsOf(k)]].map(([t, d, f]) => el('button', { className: 'tog mlead', onclick: f }, el('span', { textContent: t }), icon(d)))
const modelOpts = m => A() ? agentOpts() : M.isApp() || desk() ? modelPair(m) : [m?.fast ? toggle('Fast mode', fast && st.live && st.fastState === 'off' ? 'Requested, but Claude Code reports it is off for this chat' : 'Uses more', fast, v => tune({ fast: v })) : null, m?.thinkOff ? toggle('Thinking', '', think, v => tune({ think: v })) : null].filter(Boolean)
const thinkPart = m => m?.efforts.length > (A() ? 1 : 0) ? effortBar(m) : el('p', { className: 'hint think-none', textContent: 'This model has no effort setting.', hidden: !!A() })
// With the wheel, the open panel stays as it is: only what depends on the model changes. A slider in your hand is never replaced.
function modelPatch() {
  const b = panel && body(), w = b?.querySelector('.wheel,.mgrid'), old = b?.querySelector('.think-set,.think-none'), opts = b?.querySelector('.mopts'); if (!w || !old || !opts || w.sig !== sigOf(choices())) return false
  const m = info(model), same = (old.steps || '') === (m?.efforts.join() || ''), put = () => { if (!same) old.replaceWith(thinkPart(m)); fill(opts, modelOpts(m)) }
  w.sync?.(); old.sync?.(); if (same && opts.children.length === modelOpts(m).length || panel !== 'bar') put(); else flow(put); return true
}
// The open panel shows what the chip shows, also when the change came from the server, from VS Code or from another device.
let pickNow = '', following = false
function followPick() {
  const s = JSON.stringify([agent, model, fast, think, sigOf(mods())]), had = pickNow; pickNow = s; if (!panel || following || !body().querySelector('.models') || document.querySelector('.duo.other')) return
  if (s === had) return body().querySelector('.think-set')?.sync(); following = true; try { modelSheet() } finally { following = false }
}
function modelSheet(anew) {
  if (anew !== true && (M.isApp() || desk()) && modelPatch()) return
  if (!panel || !document.querySelector('.agrow,.duo')) settled(() => req('agents').catch(() => {}))          // one may have been installed or signed in to since
  const show = desk() ? duo.bind(null, A() || { id: 'claude', name: 'Claude' }) : null
  const codex = A()?.signedOut && agent === 'codex' ? [el('p', { textContent: 'Codex is on this machine, but not signed in.' }), cutBar('Sign in', 'Sign in', () => optionsOf('codex'))] : null
  if (show && A()?.signedOut) return show(...codex || signIn(A()))
  if (codex) return sheet('Model', agentRow(), ...codex)
  if (A()?.signedOut) return sheet('Model', agentRow(), el('p', { textContent: `${who()} is on this machine, but not signed in. Sign in once in the terminal, then come back and tap ${who()} again.` }), cutBar('Sign in', 'Sign in', () => inTerm(A(), 'login')))
  if (A() && !A().models.length) return (show || sheet.bind(null, 'Model', agentRow()))(el('p', { textContent: `${who()} tells its models once a chat with it has started. Until then it uses its own default.` }), el('div', { className: 'mopts' }, ...agentOpts()), shut())
  const models = withMine(mods()), mine = models[rowOf(models)], wheels = M.isApp() && (!A() || models.length > 2 && models.length <= 40)
  if (!models.length) { probe(); return (show || sheet.bind(null, 'Model', agentRow()))(el('p', { textContent: 'Loading models… Try again in a moment.' }), shut()) }
  if (show) { const m = info(model); return show(...modelGrid(choices()), el('div', { className: 'dhow' }, thinkPart(m), el('div', { className: 'mopts' }, ...modelOpts(m)))) }
  const open = panel && body().querySelector('.models'), top = open ? scroller().scrollTop : 0, was = open && body().querySelector('details')?.open, m = info(model)
  const row = x => { const v = x.value === 'default' ? '' : x.value, b = keepOpen(x.name, x.description, x === mine, () => tune({ model: v })); if (x.full) b.append(el('em', { textContent: x.full })); return b }
  const more = A() ? [] : models.filter(x => x.value.startsWith('claude-')), d = el('details', { open: was ?? true }, el('summary', {}, el('span', { textContent: `Older models (${more.length})` })), ...more.map(row))
  sheet('Model', agentRow(), thinkPart(m), wheels ? wheel(choices()) : null, el('div', { className: 'models' }, ...(wheels ? [] : [...models.filter(x => !more.includes(x)).map(row), more.length ? d : null])),
    el('div', { className: 'mopts' }, ...modelOpts(m)),
    matching() && !A() && !M.isApp() ? el('p', { className: 'hint', textContent: 'Changes here apply to this chat. New chats use the model set in VS Code.' }) : null, done())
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
  if (A() || !matching() || picked || st.live && !hand || !vs) return
  const l = st.last, useLast = id && !hand && l?.model && !(where === 'VS Code' && vsAt > l.at)
  model = known(useLast ? l.model : vs.model); effort = useLast ? l.effort : vsEffort(model); fast = vs.fast; think = vs.think
}

// ---------- stay awake: the screen stays on while Claude works in the open chat ----------
const canWake = 'wakeLock' in navigator
let lock = null, locking = false
async function wake() {
  if (!canWake || locking) return
  const want = () => store.get('awake', false) && !!st.busy && !document.hidden
  if (want() === !!lock) return
  locking = true
  try { if (lock) { const l = lock; lock = null; await l.release() } else { const l = await navigator.wakeLock.request('screen'); lock = l; l.addEventListener('release', () => { if (lock === l) lock = null }) } } catch {}
  locking = false; if (!want() && lock) wake()
}
document.addEventListener('visibilitychange', () => wake())

// ---------- notifications ----------
let pushKey = null, reg = null
const canPush = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
const prefs = () => ({ ask: true, done: true, other: false, ...store.get('push', {}) })
const pushOn = () => canPush && store.get('pushOn', false) && Notification.permission === 'granted'
const LEVELS = [['none', 'None'], ['ask', 'Important'], ['all', 'All']]
const level = () => !pushOn() ? 'none' : prefs().done ? 'all' : 'ask'
const setLevel = v => {
  if (!canPush) return settings('alerts')
  if (v === 'none') return setPush(false)
  store.set('push', { ...prefs(), ask: true, done: v === 'all' }); pushOn() ? (keepPush(), redraw()) : setPush(true)
}
const quiet = () => store.get('quiet', false)
const setQuiet = async v => { store.set('quiet', v); try { await LOOK.idb.set('quiet', v) } catch { toast('This browser could not save that') } if ($('set').open) redraw() }
const bellPic = () => level() === 'none' ? 'bell-slash' : quiet() ? 'bell' : 'bell-ringing'
const levelSeg = () => segment('Notifications', LEVELS, level, setLevel)
const bell = () => { $('bell').lastElementChild.textContent = { none: 'Off', ask: 'Important', all: 'All' }[level()] }
const swReady = canPush ? navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then(r => { reg = r; clearNotes(); return r }) : Promise.reject(new Error('No push'))
swReady.catch(() => {})
if (canPush) navigator.serviceWorker.addEventListener('message', e => { if (e.data?.note) return note(e.data.note); if (e.data?.open && e.data.open !== id) { close(); side(false); openChat(e.data.open) } })
// Takes away notifications that are dealt with: this chat, and chats read or answered on another device.
async function clearNotes() { if (reg && !document.hidden) for (const x of await reg.getNotifications()) { const s = list.find(s => s.id === x.tag); if (x.tag === id || s && !s.asks && !s.unread && !s.where) x.close() } }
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
  return [card(line('Notify me', level() === 'ask' ? 'Permissions, questions and plans' : '', levelSeg()),
      on ? line('Sound', '', segment('Notification sound', [[true, 'Silent'], [false, 'Sound']], quiet, setQuiet)) : null,
      on ? line('Test', '', btn('mini', 'Send a test', () => setPush(true, true))) : null),
    card(toggle('Chats outside Pocket too', 'VS Code and terminal', p.other, set('other'), !on))]
}
$('bell').onclick = () => settings('alerts'); $('devb').onclick = () => settings('devices')

// ---------- settings, in the layout of r1ytm and r1e9 ----------
const h3 = t => el('h3', { textContent: t })
const card = (...k) => el('div', { className: 'card' }, ...k.filter(Boolean))
const line = (t, d, ...c) => el('div', { className: 'line' }, el('span', { className: 'lbl' }, t, d ? el('small', { textContent: d }) : null), ...c.filter(Boolean))
// While a highlight slides, the page under it is not drawn anew: that would start the movement again. See redraw.
const SEGS = new Map(); let slideEnd = 0, redrawT = 0
function segment(name, options, get, set) {
  let slid = false, from = null
  const n = options.length, bs = options.map(([v, t]) => el('button', { textContent: t, onclick: () => { if (slid) { slid = false; return } slideEnd = performance.now() + 380; draw(v); set(v) } })), d = el('div', { className: 'segm' }, ...bs); d.style.setProperty('--n', n); d.setAttribute('role', 'group'); d.setAttribute('aria-label', name)
  const mark = i => bs.forEach((b, k) => b.setAttribute('aria-pressed', k === i))
  // --i is where the highlight stands, counted in choices; --x and --w are the same place in pixels, for a row whose choices are as wide as their words.
  let now = 0, first = true; const place = (p = now) => { now = p; d.style.setProperty('--i', p); const a = bs[Math.floor(p)], b = bs[Math.ceil(p)], f = p % 1; if (!a.offsetWidth) return; d.style.setProperty('--x', a.offsetLeft + (b.offsetLeft - a.offsetLeft) * f + 'px'); d.style.setProperty('--w', a.offsetWidth + (b.offsetWidth - a.offsetWidth) * f + 'px') }
  // A choice can draw the page anew. Then the highlight starts where the old one stood and slides from there.
  const old = SEGS.get(name), from1 = old?.d.isConnected ? old.at() : null
  // Where the highlight is on the screen at this moment, also halfway through a slide.
  SEGS.set(name, { d, at: () => { if (first) return from1 ?? now; const x = new DOMMatrix(getComputedStyle(d, '::before').transform).e, l = bs.map(b => b.offsetLeft - bs[0].offsetLeft); let i = 0; while (i < n - 2 && x > l[i + 1]) i++; return Math.max(0, Math.min(n - 1, i + (x - l[i]) / (l[i + 1] - l[i] || 1))) } })
  const sized = new ResizeObserver(() => {
    if (!first) return place(); first = false; const to = now, move = from1 != null && Math.abs(from1 - to) > .02; d.classList.add('drag'); place(move ? from1 : to); void d.offsetWidth
    requestAnimationFrame(() => { d.classList.add('placed'); d.classList.remove('drag'); void d.offsetWidth; if (move) place(to) })
  }); for (const b of bs) sized.observe(b)
  const draw = (v = get()) => { const i = Math.max(0, options.findIndex(o => o[0] === v)); place(i); mark(i) }
  // The highlight can also be dragged. It follows the finger, clicks at each choice, and counts when you let go.
  const notch = ratchet(18), at = () => Math.max(0, bs.findIndex(b => b.getAttribute('aria-pressed') === 'true'))
  d.addEventListener('pointerdown', e => { if (e.button) return; slid = false; from = { x: e.clientX, i: at(), k: at(), on: false }; notch(null) })
  d.addEventListener('pointermove', e => {
    if (!from) return; const w = d.getBoundingClientRect().width / n, dx = e.clientX - from.x
    if (!from.on) { if (Math.abs(dx) < 7) return; from.on = true; d.setPointerCapture(e.pointerId); d.classList.add('drag') }
    const p = Math.max(0, Math.min(n - 1, from.i + dx / w)), k = Math.round(p); place(p); if (k !== from.k) { from.k = k; mark(k); buzz(SNAP) } notch(p / (n - 1))
  })
  const end = ok => { if (!from) return; const f = from; from = null; if (!f.on) return; d.classList.remove('drag'); slid = true; setTimeout(() => { slid = false }, 60); const k = ok ? f.k : f.i; place(k); mark(k); slideEnd = performance.now() + 380; if (k !== f.i) set(options[k][0]) }
  d.addEventListener('pointerup', () => end(true)); d.addEventListener('pointercancel', () => end(false))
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
// A colour flows over the whole page: the page is recoloured once, and a picture of the old one fades out over it.
let tinting = null, tinted = 0
const look = (k, v, again) => { const tint = k === 'colour' || k === 'shade' && v !== true && v !== false, go = () => { store.set(k, v); applyTheme(); if (again) redraw() }; if (!document.startViewTransition || still() || !tint && $('set').open && inCc()) return go()
  const t = document.startViewTransition(go), root = document.documentElement; t.ready.catch(() => {}); if (!tint) return
  tinting = t; root.classList.add('flow'); t.finished.catch(() => {}).then(() => { tinted = performance.now(); if (tinting === t) { tinting = null; root.classList.remove('flow') } }) }
// While it flows the browser gives every tap to the page as a whole. Finish at once and pass the tap on to what lies under the finger.
addEventListener('click', e => {
  if (!tinting && performance.now() - tinted > 600 || !e.isTrusted || e.target !== document.documentElement) return     // the finger may lift just after the end
  const x = e.clientX, y = e.clientY, t = tinting; e.stopPropagation(); t?.skipTransition()
  Promise.resolve(t?.finished).catch(() => {}).then(() => requestAnimationFrame(() => document.elementFromPoint(x, y)?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: x, clientY: y }))))
}, true)
// A ready colour takes the place of a shade or accent of your own.
const colourIn = k => { const c = { ...store.get('colors', {}) }; delete c.accent; store.set('colors', c); store.set('shade', null); look('colour', k, true) }
const part = (k, d) => ({ ...d, ...store.get(k, {}) })
// Modern has glass too, when it is switched on.
const isModern = () => store.get('style', 'app') === 'app', frosted = () => 'glass' in document.documentElement.dataset, frost = () => flip('Glass', '', frosted, v => { look('mglass', v, true) })
const glassOnly = () => isGlass() ? null : isModern() ? card(frost()) : card(line('Not in the Classic design', '', btn('mini', 'Use r1ytm', () => { look('style', 'r1ytm', true) })))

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
    const t = el('button', { className: 'tile' + (k === cur ? ' on' : ''), onclick: () => { for (const x of tiles.children) x.classList.toggle('on', x === t); colourIn(k) } }, preview(k), el('span', { className: 'nm', textContent: n }))
    t.setAttribute('aria-pressed', k === cur); tiles.append(t)
  }
  const p = LOOK.palette(), mine = store.get('colors', {})
  const colour = (k, n, d) => {
    const undo = btn('mini plain', 'Reset', () => { const c = { ...store.get('colors', {}) }; delete c[k]; look('colors', c, true) }), inp = el('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(p[k]) ? p[k] : '#808080' })
    undo.style.visibility = mine[k] ? '' : 'hidden'; inp.setAttribute('aria-label', n)
    inp.oninput = () => { store.set('colors', { ...store.get('colors', {}), [k]: inp.value }); applyTheme(); undo.style.visibility = '' }
    return line(n, d, el('div', { className: 'cols' }, undo, inp))
  }
  return [card(line('Design', '', designSeg()),
      glass ? null : line('Brightness', '', segment('Brightness', [['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']], () => store.get('theme', 'auto'), v => look('theme', v, true))),
      flip('Pure black', '', () => store.get('oled', false), v => look('oled', v, true))),
    h3('Colour themes'), card(tiles),
    h3('Your colours'), card(colour('accent', 'Accent', ''), colour('text', 'Text', ''), colour('tint', glass ? 'Glass tint' : 'Surfaces', ''), colour('base', 'Page', ''))]
}
function glassPart() {
  const g = (k, v) => { store.set('glass', { ...part('glass', LOOK.GLASS), [k]: v }); applyTheme() }, G = part('glass', LOOK.GLASS)
  const c = card(range('Opacity', () => G.alpha, v => g('alpha', v), 10, 95, 1, '%'), range('Blur', () => G.blur, v => g('blur', v), 0, 60, 1, 'px'), range('Colour boost', () => G.sat, v => g('sat', v), 100, 240, 5, '%'),
    range('Edge light', () => G.rim, v => g('rim', v), 0, 40, 1, '%'), isModern() ? null : range('Corner radius', () => G.radius, v => g('radius', v), 6, 30, 1, 'px'), line('Default glass', '', btn('mini', 'Reset', () => look('glass', {}, true))))
  if (!isGlass() && !frosted()) c.classList.add('dim')
  return [h3('Glass'), glassOnly(), c]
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
  return [...sizes(), ...slot('Interface font', 'ui', LOOK.GOOGLE, 'Menus, buttons and your messages'), ...slot('Reply font', 'read', LOOK.GOOGLE, 'Claude’s answers read in this font'), ...slot('Code font', 'code', LOOK.GOOGLE_CODE, 'const answer = 42 // code blocks'),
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
  return [no ? card(line('Not in the Classic design', '', btn('mini', 'Use Modern', () => look('style', 'app', true)))) : null, c, ...(no ? [] : glassPart())]
}
const SZ = [['s', 'Small'], ['m', 'Normal'], ['l', 'Large'], ['x', 'Huge']], put1 = (k, v) => { store.set(k, v); applyTheme() }
const setUi = v => { put1('uiSize', v); vh = 0; fit() }
const textSize = () => line('Text', '', segment('Text size', SZ, () => store.get('textSize', 'm'), v => put1('textSize', v)))
const sizes = () => [h3('Sizes'), card(textSize(), line('Code', '', segment('Code size', SZ, () => store.get('codeSize', 'm'), v => put1('codeSize', v))), line('Interface', '', segment('Interface size', SZ, () => store.get('uiSize', 'm'), setUi)))]
const designSeg = () => segment('Design', [['app', 'Modern'], ['claude', 'Classic'], ['r1ytm', 'r1ytm']], () => store.get('style', 'app'), v => { look('style', v, true) })
const bright = () => isGlass() ? null : line('Brightness', '', segment('Brightness', [['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']], () => store.get('theme', 'auto'), v => look('theme', v, true)))
const detailSeg = () => line('Detail', '', segment('Detail', DEPTH, depth, setDepthOf))
const saverNow = () => { const v = store.get('saver', 'auto'); return v === 'auto' && !M.canTell ? 'off' : v }, setSaver = v => { store.set('saver', v); M.setSaver(true) }
const chatWidth = () => line('Chat width', '', segment('Chat width', [['n', 'Narrow'], ['m', 'Normal'], ['w', 'Wide'], ['f', 'Full']], () => store.get('chatWidth', 'm'), v => put1('chatWidth', v)))
const narrow = matchMedia('(max-width:999px)')
// Colour themes as dots, for a quick change. The one in use comes first when there is no room for all.
function dots(n) {
  const cur = LOOK.palette().key, all = Object.keys(LOOK.COLOURS), some = all.indexOf(cur) < n ? all.slice(0, n) : [cur, ...all.slice(0, n - 1)]
  return el('div', { className: 'dots' }, ...some.map(k => { const [name, light, dark] = LOOK.COLOURS[k], b = el('button', { className: 'cdotb', title: name, onclick: () => colourIn(k) }), i = el('i'); i.style.background = document.documentElement.dataset.theme === 'light' ? light : dark; b.append(i); b.setAttribute('aria-label', name); b.setAttribute('aria-pressed', k === cur); return b }))
}
// The settings people change most, in one place.
function quickPage() {
  return [card(line('Design', '', designSeg()), bright(), line('Colour', LOOK.palette().name, dots(11))), card(textSize(), narrow.matches ? null : chatWidth()),
    card(detailSeg(), canPush ? line('Notifications', '', levelSeg()) : null, isModern() ? frost() : null)]
}
// The Agents map is something you ask for: its button is in the chat list only when it is switched on, and only on a wide screen.
const mapRow = () => { const on = store.get('agentMap', false); $('mapb').hidden = !on; if (!on && M?.view() === 'map') M.show('chat') }
mapRow()
function layoutPage() {
  const wide = [h3('Chat'), card(chatWidth(), flip('Hide the chat list', 'Ctrl+B', () => store.get('slim', false), v => put1('slim', v)), flip('Always centre the message bar', '', () => store.get('centre', false), v => put1('centre', v)), flip('Agents map', '', () => store.get('agentMap', false), v => { store.set('agentMap', v); mapRow() }))]
  const phone = [h3('Phone'), card(flip('Tab bar', '', () => store.get('tabBar', true), v => { put1('tabBar', v); foot() }), line('Status bar', '', segment('Status bar', [['shadow', 'Shadow'], ['glass', 'Glass'], ['clear', 'Clear']], () => store.get('sbar', 'shadow'), v => put1('sbar', v))))]
  return [...(narrow.matches ? phone : wide), h3('Files'), card(inCc() ? null : line('Position', '', segment('Where files open', [['left', 'Left'], ['right', 'Right'], ['popup', 'Popup']], filesPos, v => { const was = filesOn; if (was) showFiles(false); store.set('filesPos', v); document.body.dataset.files = v; room(); if (was && v !== 'popup') openFiles() })), flip('Hidden files', '', () => store.get('hidden', false), v => { store.set('hidden', v); if (filesOn) filesSheet(filesAt) }))]
}
function chatPage() {
  return [h3('Reading'), card(detailSeg(), flip('Keep the prompt in view', '', () => store.get('pinPrompt', true), v => { put1('pinPrompt', v); pin() }), flip('Shade behind the header', '', () => store.get('shade', true), v => { put1('shade', v); pin() })),
    h3('New chats'), card(flip('Match VS Code', 'Model and effort', matching, v => { store.set('follow', v); if (v) { picked = false; matchVs() } else if (!st.live) { store.set('model', model); store.set('effort', effort); store.set('fast', fast); store.set('think', think) } paint() })), ...(inCc() ? layoutPage() : [])]
}
const motionPage = () => [canBuzz ? card(flip('Haptic feedback', '', () => store.get('haptics', false), setBuzz),
  line('Strength', '', segment('Haptic strength', [['l', 'Light'], ['m', 'Medium'], ['s', 'Strong']], () => store.get('force', 'm'), v => { store.set('force', v); buzz([18, 60, 18]) })),
  line('Test', 'Nothing? Check silent mode and touch feedback on the phone', btn('mini', 'Buzz', () => setTimeout(() => { if (!navigator.vibrate(1500)) toast('The browser refused to vibrate') }, 60)))) : null, card(line('Animations', '', segment('Animations', [['auto', 'System'], ['on', 'On'], ['off', 'Off']], () => store.get('motion', 'auto'), v => put1('motion', v))),
  line('Frame rate', '', segment('Frame rate', [['auto', 'Auto'], ['high', 'High'], ['60', '60 Hz']], () => store.get('rate', 'auto'), v => { store.set('rate', v); M.setRate() })),
  line('Battery saver', '', segment('Battery saver', [['off', 'Off'], ...(M.canTell ? [['auto', 'Auto']] : []), ['on', 'On']], saverNow, setSaver)))]
// key, name, page
const PAGES = [['quick', 'Quick settings', quickPage],
  ['look', 'Look', themesPage],
  ['background', 'Background', bgPage],
  ['text', 'Text', fontsPage],
  ['layout', 'Layout', layoutPage],
  ['chat', 'Chat', chatPage],
  ['alerts', 'Notifications', alerts],
  ['motion', 'Motion and battery', motionPage],
  ['connectors', 'Connectors', () => M.connectors()],
  ['agents', 'Agents', () => AG.agents()],
  ['devices', 'Devices', () => AG.devices()],
  ['action', 'Custom button', () => actionPage(), true]]   // true: not in the side list

// ---------- settings on a phone, in the Modern design: a sheet ----------
const inCc = () => isModern() && narrow.matches
// Icons of the sheet: Phosphor (MIT licence, phosphoricons.com). ~ marks the soft layer of a two-tone icon.
const PH = { 'bell-ringing': ['~M208,192H48a8,8,0,0,1-6.88-12C47.71,168.6,56,147.81,56,112a72,72,0,0,1,144,0c0,35.82,8.3,56.6,14.9,68A8,8,0,0,1,208,192Z', 'M224,71.1a8,8,0,0,1-10.78-3.42,94.13,94.13,0,0,0-33.46-36.91,8,8,0,1,1,8.54-13.54,111.46,111.46,0,0,1,39.12,43.09A8,8,0,0,1,224,71.1ZM35.71,72a8,8,0,0,0,7.1-4.32A94.13,94.13,0,0,1,76.27,30.77a8,8,0,1,0-8.54-13.54A111.46,111.46,0,0,0,28.61,60.32,8,8,0,0,0,35.71,72Zm186.1,103.94A16,16,0,0,1,208,200H167.2a40,40,0,0,1-78.4,0H48a16,16,0,0,1-13.79-24.06C43.22,160.39,48,138.28,48,112a80,80,0,0,1,160,0C208,138.27,212.78,160.38,221.81,175.94ZM150.62,200H105.38a24,24,0,0,0,45.24,0ZM208,184c-10.64-18.27-16-42.49-16-72a64,64,0,0,0-128,0c0,29.52-5.38,53.74-16,72Z'],
  'bell-slash': ['~M208,192H48a8,8,0,0,1-6.88-12C47.71,168.6,56,139.81,56,104a72,72,0,0,1,144,0c0,35.82,8.3,64.6,14.9,76A8,8,0,0,1,208,192Z', 'M53.92,34.62A8,8,0,1,0,42.08,45.38L58.82,63.8A79.59,79.59,0,0,0,48,104c0,35.34-8.26,62.38-13.81,71.94A16,16,0,0,0,48,200H88.8a40,40,0,0,0,78.4,0h15.44l19.44,21.38a8,8,0,1,0,11.84-10.76ZM128,216a24,24,0,0,1-22.62-16h45.24A24,24,0,0,1,128,216ZM48,184c7.7-13.24,16-43.92,16-80a63.65,63.65,0,0,1,6.26-27.62L168.09,184Zm166-4.73a8.13,8.13,0,0,1-2.93.55,8,8,0,0,1-7.44-5.08C196.35,156.19,192,129.75,192,104A64,64,0,0,0,96.43,48.31a8,8,0,0,1-7.9-13.91A80,80,0,0,1,208,104c0,35.35,8.05,58.59,10.52,64.88A8,8,0,0,1,214,179.25Z'],
 'paperclip': ['~M180.75,104.75,204,128l-82.06,81.94a48,48,0,0,1-67.88-67.88L153.37,41.37a32,32,0,0,1,45.26,45.26Z', 'M209.66,122.34a8,8,0,0,1,0,11.32l-82.05,82a56,56,0,0,1-79.2-79.21L147.67,35.73a40,40,0,1,1,56.61,56.55L105,193A24,24,0,1,1,71,159L154.3,74.38A8,8,0,1,1,165.7,85.6L82.39,170.31a8,8,0,1,0,11.27,11.36L192.93,81A24,24,0,1,0,159,47L59.76,147.68a40,40,0,1,0,56.53,56.62l82.06-82A8,8,0,0,1,209.66,122.34Z'],
  'at': ['~M224,128a96,96,0,1,1-96-96A96,96,0,0,1,224,128Z', 'M128,24a104,104,0,0,0,0,208c21.51,0,44.1-6.48,60.43-17.33a8,8,0,0,0-8.86-13.33C166,210.38,146.21,216,128,216a88,88,0,1,1,88-88c0,26.45-10.88,32-20,32s-20-5.55-20-32V88a8,8,0,0,0-16,0v4.26a48,48,0,1,0,5.93,65.1c6,12,16.35,18.64,30.07,18.64,22.54,0,36-17.94,36-48A104.11,104.11,0,0,0,128,24Zm0,136a32,32,0,1,1,32-32A32,32,0,0,1,128,160Z'],
  'folder': ['~M128,80H32V56a8,8,0,0,1,8-8H92.69a8,8,0,0,1,5.65,2.34Z', 'M216,72H131.31L104,44.69A15.86,15.86,0,0,0,92.69,40H40A16,16,0,0,0,24,56V200.62A15.4,15.4,0,0,0,39.38,216H216.89A15.13,15.13,0,0,0,232,200.89V88A16,16,0,0,0,216,72ZM92.69,56l16,16H40V56ZM216,200H40V88H216Z'],
  'terminal-window': ['~M224,56V200a8,8,0,0,1-8,8H40a8,8,0,0,1-8-8V56a8,8,0,0,1,8-8H216A8,8,0,0,1,224,56Z', 'M128,128a8,8,0,0,1-3,6.25l-40,32a8,8,0,1,1-10-12.5L107.19,128,75,102.25a8,8,0,1,1,10-12.5l40,32A8,8,0,0,1,128,128Zm48,24H136a8,8,0,0,0,0,16h40a8,8,0,0,0,0-16Zm56-96V200a16,16,0,0,1-16,16H40a16,16,0,0,1-16-16V56A16,16,0,0,1,40,40H216A16,16,0,0,1,232,56ZM216,200V56H40V200H216Z'],
  'terminal': ['~M216,80V192H40V64H200A16,16,0,0,1,216,80Z', 'M117.31,134l-72,64a8,8,0,1,1-10.63-12L100,128,34.69,70A8,8,0,1,1,45.32,58l72,64a8,8,0,0,1,0,12ZM216,184H120a8,8,0,0,0,0,16h96a8,8,0,0,0,0-16Z'],
  'note-pencil': ['~M200,88l-72,72H96V128l72-72Z', 'M229.66,58.34l-32-32a8,8,0,0,0-11.32,0l-96,96A8,8,0,0,0,88,128v32a8,8,0,0,0,8,8h32a8,8,0,0,0,5.66-2.34l96-96A8,8,0,0,0,229.66,58.34ZM124.69,152H104V131.31l64-64L188.69,88ZM200,76.69,179.31,56,192,43.31,212.69,64ZM224,128v80a16,16,0,0,1-16,16H48a16,16,0,0,1-16-16V48A16,16,0,0,1,48,32h80a8,8,0,0,1,0,16H48V208H208V128a8,8,0,0,1,16,0Z'],
  'clock-counter-clockwise': ['~M216,128a88,88,0,1,1-88-88A88,88,0,0,1,216,128Z', 'M136,80v43.47l36.12,21.67a8,8,0,0,1-8.24,13.72l-40-24A8,8,0,0,1,120,128V80a8,8,0,0,1,16,0Zm-8-48A95.44,95.44,0,0,0,60.08,60.15C52.81,67.51,46.35,74.59,40,82V64a8,8,0,0,0-16,0v40a8,8,0,0,0,8,8H72a8,8,0,0,0,0-16H49c7.15-8.42,14.27-16.35,22.39-24.57a80,80,0,1,1,1.66,114.75,8,8,0,1,0-11,11.64A96,96,0,1,0,128,32Z'],
  'copy': ['~M216,40V168H168V88H88V40Z', 'M216,32H88a8,8,0,0,0-8,8V80H40a8,8,0,0,0-8,8V216a8,8,0,0,0,8,8H168a8,8,0,0,0,8-8V176h40a8,8,0,0,0,8-8V40A8,8,0,0,0,216,32ZM160,208H48V96H160Zm48-48H176V88a8,8,0,0,0-8-8H96V48H208Z'],
  'question': ['~M224,128a96,96,0,1,1-96-96A96,96,0,0,1,224,128Z', 'M140,180a12,12,0,1,1-12-12A12,12,0,0,1,140,180ZM128,72c-22.06,0-40,16.15-40,36v4a8,8,0,0,0,16,0v-4c0-11,10.77-20,24-20s24,9,24,20-10.77,20-24,20a8,8,0,0,0-8,8v8a8,8,0,0,0,16,0v-.72c18.24-3.35,32-17.9,32-35.28C168,88.15,150.06,72,128,72Zm104,56A104,104,0,1,1,128,24,104.11,104.11,0,0,1,232,128Zm-16,0a88,88,0,1,0-88,88A88.1,88.1,0,0,0,216,128Z'],
  'magnifying-glass': ['~M192,112a80,80,0,1,1-80-80A80,80,0,0,1,192,112Z', 'M229.66,218.34,179.6,168.28a88.21,88.21,0,1,0-11.32,11.31l50.06,50.07a8,8,0,0,0,11.32-11.32ZM40,112a72,72,0,1,1,72,72A72.08,72.08,0,0,1,40,112Z'],
  'git-diff': ['~M80,64A24,24,0,1,1,56,40,24,24,0,0,1,80,64ZM200,168a24,24,0,1,0,24,24A24,24,0,0,0,200,168Z', 'M112,152a8,8,0,0,0-8,8v28.69L66.34,151A8,8,0,0,1,64,145.37V95a32,32,0,1,0-16,0v50.38a23.85,23.85,0,0,0,7,17L92.69,200H64a8,8,0,0,0,0,16h48a8,8,0,0,0,8-8V160A8,8,0,0,0,112,152ZM40,64A16,16,0,1,1,56,80,16,16,0,0,1,40,64Zm168,97V110.63a23.85,23.85,0,0,0-7-17L163.31,56H192a8,8,0,0,0,0-16H144a8,8,0,0,0-8,8V96a8,8,0,0,0,16,0V67.31L189.66,105a8,8,0,0,1,2.34,5.66V161a32,32,0,1,0,16,0Zm-8,47a16,16,0,1,1,16-16A16,16,0,0,1,200,208Z'],
  'bookmark-simple': ['~M192,48V224l-64-40L64,224V48a8,8,0,0,1,8-8H184A8,8,0,0,1,192,48Z', 'M184,32H72A16,16,0,0,0,56,48V224a8,8,0,0,0,12.24,6.78L128,193.43l59.77,37.35A8,8,0,0,0,200,224V48A16,16,0,0,0,184,32Zm0,177.57-51.77-32.35a8,8,0,0,0-8.48,0L72,209.57V48H184Z'],
  'list-checks': ['~M216,64V192H128V64Z', 'M224,128a8,8,0,0,1-8,8H128a8,8,0,0,1,0-16h88A8,8,0,0,1,224,128ZM128,72h88a8,8,0,0,0,0-16H128a8,8,0,0,0,0,16Zm88,112H128a8,8,0,0,0,0,16h88a8,8,0,0,0,0-16ZM82.34,42.34,56,68.69,45.66,58.34A8,8,0,0,0,34.34,69.66l16,16a8,8,0,0,0,11.32,0l32-32A8,8,0,0,0,82.34,42.34Zm0,64L56,132.69,45.66,122.34a8,8,0,0,0-11.32,11.32l16,16a8,8,0,0,0,11.32,0l32-32a8,8,0,0,0-11.32-11.32Zm0,64L56,196.69,45.66,186.34a8,8,0,0,0-11.32,11.32l16,16a8,8,0,0,0,11.32,0l32-32a8,8,0,0,0-11.32-11.32Z'],
  'clipboard-text': ['~M208,48V216a8,8,0,0,1-8,8H56a8,8,0,0,1-8-8V48a8,8,0,0,1,8-8H96a39.83,39.83,0,0,0-8,24v8h80V64a39.83,39.83,0,0,0-8-24h40A8,8,0,0,1,208,48Z', 'M168,152a8,8,0,0,1-8,8H96a8,8,0,0,1,0-16h64A8,8,0,0,1,168,152Zm-8-40H96a8,8,0,0,0,0,16h64a8,8,0,0,0,0-16Zm56-64V216a16,16,0,0,1-16,16H56a16,16,0,0,1-16-16V48A16,16,0,0,1,56,32H92.26a47.92,47.92,0,0,1,71.48,0H200A16,16,0,0,1,216,48ZM96,64h64a32,32,0,0,0-64,0ZM200,48H173.25A47.93,47.93,0,0,1,176,64v8a8,8,0,0,1-8,8H88a8,8,0,0,1-8-8V64a47.93,47.93,0,0,1,2.75-16H56V216H200Z'],
  'share-network': ['~M208,56a32,32,0,1,1-32-32A32,32,0,0,1,208,56ZM64,96a32,32,0,1,0,32,32A32,32,0,0,0,64,96Zm112,72a32,32,0,1,0,32,32A32,32,0,0,0,176,168Z', 'M176,160a39.89,39.89,0,0,0-28.62,12.09l-46.1-29.63a39.8,39.8,0,0,0,0-28.92l46.1-29.63a40,40,0,1,0-8.66-13.45l-46.1,29.63a40,40,0,1,0,0,55.82l46.1,29.63A40,40,0,1,0,176,160Zm0-128a24,24,0,1,1-24,24A24,24,0,0,1,176,32ZM64,152a24,24,0,1,1,24-24A24,24,0,0,1,64,152Zm112,72a24,24,0,1,1,24-24A24,24,0,0,1,176,224Z'],
  'export': ['~M208,104V216H48V104Z', 'M216,112v96a16,16,0,0,1-16,16H56a16,16,0,0,1-16-16V112A16,16,0,0,1,56,96H80a8,8,0,0,1,0,16H56v96H200V112H176a8,8,0,0,1,0-16h24A16,16,0,0,1,216,112ZM93.66,69.66,120,43.31V136a8,8,0,0,0,16,0V43.31l26.34,26.35a8,8,0,0,0,11.32-11.32l-40-40a8,8,0,0,0-11.32,0l-40,40A8,8,0,0,0,93.66,69.66Z'],
  'cpu': ['~M200,48H56a8,8,0,0,0-8,8V200a8,8,0,0,0,8,8H200a8,8,0,0,0,8-8V56A8,8,0,0,0,200,48ZM152,152H104V104h48Z', 'M152,96H104a8,8,0,0,0-8,8v48a8,8,0,0,0,8,8h48a8,8,0,0,0,8-8V104A8,8,0,0,0,152,96Zm-8,48H112V112h32Zm88,0H216V112h16a8,8,0,0,0,0-16H216V56a16,16,0,0,0-16-16H160V24a8,8,0,0,0-16,0V40H112V24a8,8,0,0,0-16,0V40H56A16,16,0,0,0,40,56V96H24a8,8,0,0,0,0,16H40v32H24a8,8,0,0,0,0,16H40v40a16,16,0,0,0,16,16H96v16a8,8,0,0,0,16,0V216h32v16a8,8,0,0,0,16,0V216h40a16,16,0,0,0,16-16V160h16a8,8,0,0,0,0-16Zm-32,56H56V56H200v95.87s0,.09,0,.13,0,.09,0,.13V200Z'],
  'shield-check': ['~M216,56v56c0,96-88,120-88,120S40,208,40,112V56a8,8,0,0,1,8-8H208A8,8,0,0,1,216,56Z', 'M208,40H48A16,16,0,0,0,32,56v56c0,52.72,25.52,84.67,46.93,102.19,23.06,18.86,46,25.26,47,25.53a8,8,0,0,0,4.2,0c1-.27,23.91-6.67,47-25.53C198.48,196.67,224,164.72,224,112V56A16,16,0,0,0,208,40Zm0,72c0,37.07-13.66,67.16-40.6,89.42A129.3,129.3,0,0,1,128,223.62a128.25,128.25,0,0,1-38.92-21.81C61.82,179.51,48,149.3,48,112l0-56,160,0ZM82.34,141.66a8,8,0,0,1,11.32-11.32L112,148.69l50.34-50.35a8,8,0,0,1,11.32,11.32l-56,56a8,8,0,0,1-11.32,0Z'],
  'pen-nib': ['~M128,48,68.32,70.38a8,8,0,0,0-5.08,6.17L40,216l139.45-23.24a8,8,0,0,0,6.17-5.08L208,128Zm-4,104a20,20,0,1,1,20-20A20,20,0,0,1,124,152Z', 'M248,92.68a15.86,15.86,0,0,0-4.69-11.31L174.63,12.68a16,16,0,0,0-22.63,0L123.57,41.11l-58,21.77A16.06,16.06,0,0,0,55.35,75.23L32.11,214.68A8,8,0,0,0,40,224a8.4,8.4,0,0,0,1.32-.11l139.44-23.24a16,16,0,0,0,12.35-10.17l21.77-58L243.31,104A15.87,15.87,0,0,0,248,92.68Zm-69.87,92.19L63.32,204l47.37-47.37a28,28,0,1,0-11.32-11.32L52,192.7,71.13,77.86,126,57.29,198.7,130ZM112,132a12,12,0,1,1,12,12A12,12,0,0,1,112,132Zm96-15.32L139.31,48l24-24L232,92.68Z'],
  'gauge': ['~M232,152v24a8,8,0,0,1-8,8H32a8,8,0,0,1-8-8V153.13C24,95.65,70.15,48.2,127.63,48A104,104,0,0,1,232,152Z', 'M207.06,72.67A111.24,111.24,0,0,0,128,40h-.4C66.07,40.21,16,91,16,153.13V176a16,16,0,0,0,16,16H224a16,16,0,0,0,16-16V152A111.25,111.25,0,0,0,207.06,72.67ZM224,176H119.71l54.76-75.3a8,8,0,0,0-12.94-9.42L99.92,176H32V153.13c0-3.08.15-6.12.43-9.13H56a8,8,0,0,0,0-16H35.27c10.32-38.86,44-68.24,84.73-71.66V80a8,8,0,0,0,16,0V56.33A96.14,96.14,0,0,1,221,128H200a8,8,0,0,0,0,16h23.67c.21,2.65.33,5.31.33,8Z'],
  'arrows-in': ['~M224,48V208a16,16,0,0,1-16,16H48a16,16,0,0,1-16-16V48A16,16,0,0,1,48,32H208A16,16,0,0,1,224,48Z', 'M144,104V64a8,8,0,0,1,16,0V84.69l42.34-42.35a8,8,0,0,1,11.32,11.32L171.31,96H192a8,8,0,0,1,0,16H152A8,8,0,0,1,144,104Zm-40,40H64a8,8,0,0,0,0,16H84.69L42.34,202.34a8,8,0,0,0,11.32,11.32L96,171.31V192a8,8,0,0,0,16,0V152A8,8,0,0,0,104,144Zm67.31,16H192a8,8,0,0,0,0-16H152a8,8,0,0,0-8,8v40a8,8,0,0,0,16,0V171.31l42.34,42.35a8,8,0,0,0,11.32-11.32ZM104,56a8,8,0,0,0-8,8V84.69L53.66,42.34A8,8,0,0,0,42.34,53.66L84.69,96H64a8,8,0,0,0,0,16h40a8,8,0,0,0,8-8V64A8,8,0,0,0,104,56Z'],
  'chart-bar': ['~M208,40V208H152V40Z', 'M224,200h-8V40a8,8,0,0,0-8-8H152a8,8,0,0,0-8,8V80H96a8,8,0,0,0-8,8v40H48a8,8,0,0,0-8,8v64H32a8,8,0,0,0,0,16H224a8,8,0,0,0,0-16ZM160,48h40V200H160ZM104,96h40V200H104ZM56,144H88v56H56Z'],
  'user-circle': ['~M224,128a95.76,95.76,0,0,1-31.8,71.37A72,72,0,0,0,128,160a40,40,0,1,0-40-40,40,40,0,0,0,40,40,72,72,0,0,0-64.2,39.37h0A96,96,0,1,1,224,128Z', 'M128,24A104,104,0,1,0,232,128,104.11,104.11,0,0,0,128,24ZM74.08,197.5a64,64,0,0,1,107.84,0,87.83,87.83,0,0,1-107.84,0ZM96,120a32,32,0,1,1,32,32A32,32,0,0,1,96,120Zm97.76,66.41a79.66,79.66,0,0,0-36.06-28.75,48,48,0,1,0-59.4,0,79.66,79.66,0,0,0-36.06,28.75,88,88,0,1,1,131.52,0Z'],
  'notebook': ['~M80,40V216H48a8,8,0,0,1-8-8V48a8,8,0,0,1,8-8Z', 'M184,112a8,8,0,0,1-8,8H112a8,8,0,0,1,0-16h64A8,8,0,0,1,184,112Zm-8,24H112a8,8,0,0,0,0,16h64a8,8,0,0,0,0-16Zm48-88V208a16,16,0,0,1-16,16H48a16,16,0,0,1-16-16V48A16,16,0,0,1,48,32H208A16,16,0,0,1,224,48ZM48,208H72V48H48Zm160,0V48H88V208H208Z'],
  'lock-key': ['~M208,88H48a8,8,0,0,0-8,8V208a8,8,0,0,0,8,8H208a8,8,0,0,0,8-8V96A8,8,0,0,0,208,88Zm-80,72a20,20,0,1,1,20-20A20,20,0,0,1,128,160Z', 'M208,80H176V56a48,48,0,0,0-96,0V80H48A16,16,0,0,0,32,96V208a16,16,0,0,0,16,16H208a16,16,0,0,0,16-16V96A16,16,0,0,0,208,80ZM96,56a32,32,0,0,1,64,0V80H96ZM208,208H48V96H208V208Zm-80-96a28,28,0,0,0-8,54.83V184a8,8,0,0,0,16,0V166.83A28,28,0,0,0,128,112Zm0,40a12,12,0,1,1,12-12A12,12,0,0,1,128,152Z'],
  'gear-six': ['~M230.1,108.76,198.25,90.62c-.64-1.16-1.31-2.29-2-3.41l-.12-36A104.61,104.61,0,0,0,162,32L130,49.89c-1.34,0-2.69,0-4,0L94,32A104.58,104.58,0,0,0,59.89,51.25l-.16,36c-.7,1.12-1.37,2.26-2,3.41l-31.84,18.1a99.15,99.15,0,0,0,0,38.46l31.85,18.14c.64,1.16,1.31,2.29,2,3.41l.12,36A104.61,104.61,0,0,0,94,224l32-17.87c1.34,0,2.69,0,4,0L162,224a104.58,104.58,0,0,0,34.08-19.25l.16-36c.7-1.12,1.37-2.26,2-3.41l31.84-18.1A99.15,99.15,0,0,0,230.1,108.76ZM128,168a40,40,0,1,1,40-40A40,40,0,0,1,128,168Z', 'M128,80a48,48,0,1,0,48,48A48.05,48.05,0,0,0,128,80Zm0,80a32,32,0,1,1,32-32A32,32,0,0,1,128,160Zm109.94-52.79a8,8,0,0,0-3.89-5.4l-29.83-17-.12-33.62a8,8,0,0,0-2.83-6.08,111.91,111.91,0,0,0-36.72-20.67,8,8,0,0,0-6.46.59L128,41.85,97.88,25a8,8,0,0,0-6.47-.6A111.92,111.92,0,0,0,54.73,45.15a8,8,0,0,0-2.83,6.07l-.15,33.65-29.83,17a8,8,0,0,0-3.89,5.4,106.47,106.47,0,0,0,0,41.56,8,8,0,0,0,3.89,5.4l29.83,17,.12,33.63a8,8,0,0,0,2.83,6.08,111.91,111.91,0,0,0,36.72,20.67,8,8,0,0,0,6.46-.59L128,214.15,158.12,231a7.91,7.91,0,0,0,3.9,1,8.09,8.09,0,0,0,2.57-.42,112.1,112.1,0,0,0,36.68-20.73,8,8,0,0,0,2.83-6.07l.15-33.65,29.83-17a8,8,0,0,0,3.89-5.4A106.47,106.47,0,0,0,237.94,107.21Zm-15,34.91-28.57,16.25a8,8,0,0,0-3,3c-.58,1-1.19,2.06-1.81,3.06a7.94,7.94,0,0,0-1.22,4.21l-.15,32.25a95.89,95.89,0,0,1-25.37,14.3L134,199.13a8,8,0,0,0-3.91-1h-.19c-1.21,0-2.43,0-3.64,0a8.1,8.1,0,0,0-4.1,1l-28.84,16.1A96,96,0,0,1,67.88,201l-.11-32.2a8,8,0,0,0-1.22-4.22c-.62-1-1.23-2-1.8-3.06a8.09,8.09,0,0,0-3-3.06l-28.6-16.29a90.49,90.49,0,0,1,0-28.26L61.67,97.63a8,8,0,0,0,3-3c.58-1,1.19-2.06,1.81-3.06a7.94,7.94,0,0,0,1.22-4.21l.15-32.25a95.89,95.89,0,0,1,25.37-14.3L122,56.87a8,8,0,0,0,4.1,1c1.21,0,2.43,0,3.64,0a8,8,0,0,0,4.1-1l28.84-16.1A96,96,0,0,1,188.12,55l.11,32.2a8,8,0,0,0,1.22,4.22c.62,1,1.23,2,1.8,3.06a8.09,8.09,0,0,0,3,3.06l28.6,16.29A90.49,90.49,0,0,1,222.9,142.12Z'],
  'plus': ['~M216,56V200a16,16,0,0,1-16,16H56a16,16,0,0,1-16-16V56A16,16,0,0,1,56,40H200A16,16,0,0,1,216,56Z', 'M224,128a8,8,0,0,1-8,8H136v80a8,8,0,0,1-16,0V136H40a8,8,0,0,1,0-16h80V40a8,8,0,0,1,16,0v80h80A8,8,0,0,1,224,128Z'],
  'vibrate': ['~M176,56V200a16,16,0,0,1-16,16H96a16,16,0,0,1-16-16V56A16,16,0,0,1,96,40h64A16,16,0,0,1,176,56Z', 'M160,32H96A24,24,0,0,0,72,56V200a24,24,0,0,0,24,24h64a24,24,0,0,0,24-24V56A24,24,0,0,0,160,32Zm8,168a8,8,0,0,1-8,8H96a8,8,0,0,1-8-8V56a8,8,0,0,1,8-8h64a8,8,0,0,1,8,8ZM216,88v80a8,8,0,0,1-16,0V88a8,8,0,0,1,16,0Zm32,16v48a8,8,0,0,1-16,0V104a8,8,0,0,1,16,0ZM56,88v80a8,8,0,0,1-16,0V88a8,8,0,0,1,16,0ZM24,104v48a8,8,0,0,1-16,0V104a8,8,0,0,1,16,0Z'],
  'code': ['~M240,128l-48,40H64L16,128,64,88H192Z', 'M69.12,94.15,28.5,128l40.62,33.85a8,8,0,1,1-10.24,12.29l-48-40a8,8,0,0,1,0-12.29l48-40a8,8,0,0,1,10.24,12.3Zm176,27.7-48-40a8,8,0,1,0-10.24,12.3L227.5,128l-40.62,33.85a8,8,0,1,0,10.24,12.29l48-40a8,8,0,0,0,0-12.29ZM162.73,32.48a8,8,0,0,0-10.25,4.79l-64,176a8,8,0,0,0,4.79,10.26A8.14,8.14,0,0,0,96,224a8,8,0,0,0,7.52-5.27l64-176A8,8,0,0,0,162.73,32.48Z'],
  'moon-stars': ['~M210.69,158.18A88,88,0,1,1,97.82,45.31,96.08,96.08,0,0,0,192,160,96.78,96.78,0,0,0,210.69,158.18Z', 'M240,96a8,8,0,0,1-8,8H216v16a8,8,0,0,1-16,0V104H184a8,8,0,0,1,0-16h16V72a8,8,0,0,1,16,0V88h16A8,8,0,0,1,240,96ZM144,56h8v8a8,8,0,0,0,16,0V56h8a8,8,0,0,0,0-16h-8V32a8,8,0,0,0-16,0v8h-8a8,8,0,0,0,0,16Zm72.77,97a8,8,0,0,1,1.43,8A96,96,0,1,1,95.07,37.8a8,8,0,0,1,10.6,9.06A88.07,88.07,0,0,0,209.14,150.33,8,8,0,0,1,216.77,153Zm-19.39,14.88c-1.79.09-3.59.14-5.38.14A104.11,104.11,0,0,1,88,64c0-1.79,0-3.59.14-5.38A80,80,0,1,0,197.38,167.86Z'],
 'battery-charging': ['~M216,80v96a16,16,0,0,1-16,16H32a16,16,0,0,1-16-16V80A16,16,0,0,1,32,64H200A16,16,0,0,1,216,80Z', 'M200,56H32A24,24,0,0,0,8,80v96a24,24,0,0,0,24,24H200a24,24,0,0,0,24-24V80A24,24,0,0,0,200,56Zm8,120a8,8,0,0,1-8,8H32a8,8,0,0,1-8-8V80a8,8,0,0,1,8-8H200a8,8,0,0,1,8,8Zm48-80v64a8,8,0,0,1-16,0V96a8,8,0,0,1,16,0ZM138.81,123.79a8,8,0,0,1,.35,7.79l-16,32a8,8,0,0,1-14.32-7.16L119.06,136H100a8,8,0,0,1-7.16-11.58l16-32a8,8,0,1,1,14.32,7.16L112.94,120H132A8,8,0,0,1,138.81,123.79Z'],
  'coffee': ['~M208,88v48a88,88,0,0,1-51.3,80H83.3A88,88,0,0,1,32,136V88Z', 'M80,56V24a8,8,0,0,1,16,0V56a8,8,0,0,1-16,0Zm40,8a8,8,0,0,0,8-8V24a8,8,0,0,0-16,0V56A8,8,0,0,0,120,64Zm32,0a8,8,0,0,0,8-8V24a8,8,0,0,0-16,0V56A8,8,0,0,0,152,64Zm96,56v8a40,40,0,0,1-37.51,39.91,96.59,96.59,0,0,1-27,40.09H208a8,8,0,0,1,0,16H32a8,8,0,0,1,0-16H56.54A96.3,96.3,0,0,1,24,136V88a8,8,0,0,1,8-8H208A40,40,0,0,1,248,120ZM200,96H40v40a80.27,80.27,0,0,0,45.12,72h69.76A80.27,80.27,0,0,0,200,136Zm32,24a24,24,0,0,0-16-22.62V136a95.78,95.78,0,0,1-1.2,15A24,24,0,0,0,232,128Z'],
  'text-aa': ['~M232,164c0,15.46-14.33,28-32,28s-32-12.54-32-28,14.33-28,32-28S232,148.54,232,164ZM34.82,152h90.36L80,56Z', 'M87.24,52.59a8,8,0,0,0-14.48,0l-64,136a8,8,0,1,0,14.48,6.81L39.9,160h80.2l16.66,35.4a8,8,0,1,0,14.48-6.81ZM47.43,144,80,74.79,112.57,144ZM200,96c-12.76,0-22.73,3.47-29.63,10.32a8,8,0,0,0,11.26,11.36c3.8-3.77,10-5.68,18.37-5.68,13.23,0,24,9,24,20v3.22A42.76,42.76,0,0,0,200,128c-22.06,0-40,16.15-40,36s17.94,36,40,36a42.73,42.73,0,0,0,24-7.25,8,8,0,0,0,16-.75V132C240,112.15,222.06,96,200,96Zm0,88c-13.23,0-24-9-24-20s10.77-20,24-20,24,9,24,20S213.23,184,200,184Z'],
 'moon': ['~M227.89,147.89A96,96,0,1,1,108.11,28.11,96.09,96.09,0,0,0,227.89,147.89Z', 'M233.54,142.23a8,8,0,0,0-8-2,88.08,88.08,0,0,1-109.8-109.8,8,8,0,0,0-10-10,104.84,104.84,0,0,0-52.91,37A104,104,0,0,0,136,224a103.09,103.09,0,0,0,62.52-20.88,104.84,104.84,0,0,0,37-52.91A8,8,0,0,0,233.54,142.23ZM188.9,190.34A88,88,0,0,1,65.66,67.11a89,89,0,0,1,31.4-26A106,106,0,0,0,96,56,104.11,104.11,0,0,0,200,160a106,106,0,0,0,14.92-1.06A89,89,0,0,1,188.9,190.34Z'],
  'drop': ['~M208,144a80,80,0,0,1-160,0c0-72,80-128,80-128S208,72,208,144Z', 'M174,47.75a254.19,254.19,0,0,0-41.45-38.3,8,8,0,0,0-9.18,0A254.19,254.19,0,0,0,82,47.75C54.51,79.32,40,112.6,40,144a88,88,0,0,0,176,0C216,112.6,201.49,79.32,174,47.75ZM128,216a72.08,72.08,0,0,1-72-72c0-57.23,55.47-105,72-118,16.53,13,72,60.75,72,118A72.08,72.08,0,0,1,128,216Zm55.89-62.66a57.6,57.6,0,0,1-46.56,46.55A8.75,8.75,0,0,1,136,200a8,8,0,0,1-1.32-15.89c16.57-2.79,30.63-16.85,33.44-33.45a8,8,0,0,1,15.78,2.68Z'],
  'palette': ['~M224,127.17a96.48,96.48,0,0,1-2.39,22.18A24,24,0,0,1,198.21,168H152a24,24,0,0,0-24,24,24,24,0,0,1-32,22.61C58.73,201.44,32,169.81,32,128a96,96,0,0,1,95-96C179.84,31.47,223.55,74.35,224,127.17Z', 'M200.77,53.89A103.27,103.27,0,0,0,128,24h-1.07A104,104,0,0,0,24,128c0,43,26.58,79.06,69.36,94.17A32,32,0,0,0,136,192a16,16,0,0,1,16-16h46.21a31.81,31.81,0,0,0,31.2-24.88,104.43,104.43,0,0,0,2.59-24A103.28,103.28,0,0,0,200.77,53.89Zm13,93.71A15.89,15.89,0,0,1,198.21,160H152a32,32,0,0,0-32,32,16,16,0,0,1-21.31,15.07C62.49,194.3,40,164,40,128a88,88,0,0,1,87.09-88h.9a88.35,88.35,0,0,1,88,87.25A88.86,88.86,0,0,1,213.81,147.6ZM140,76a12,12,0,1,1-12-12A12,12,0,0,1,140,76ZM96,100A12,12,0,1,1,84,88,12,12,0,0,1,96,100Zm0,56a12,12,0,1,1-12-12A12,12,0,0,1,96,156Zm88-56a12,12,0,1,1-12-12A12,12,0,0,1,184,100Z'],
  'image': ['~M224,56V178.06l-39.72-39.72a8,8,0,0,0-11.31,0L147.31,164,97.66,114.34a8,8,0,0,0-11.32,0L32,168.69V56a8,8,0,0,1,8-8H216A8,8,0,0,1,224,56Z', 'M216,40H40A16,16,0,0,0,24,56V200a16,16,0,0,0,16,16H216a16,16,0,0,0,16-16V56A16,16,0,0,0,216,40Zm0,16V158.75l-26.07-26.06a16,16,0,0,0-22.63,0l-20,20-44-44a16,16,0,0,0-22.62,0L40,149.37V56ZM40,172l52-52,80,80H40Zm176,28H194.63l-36-36,20-20L216,181.38V200ZM144,100a12,12,0,1,1,12,12A12,12,0,0,1,144,100Z'],
  'bell': ['~M208,192H48a8,8,0,0,1-6.88-12C47.71,168.6,56,139.81,56,104a72,72,0,0,1,144,0c0,35.82,8.3,64.6,14.9,76A8,8,0,0,1,208,192Z', 'M221.8,175.94C216.25,166.38,208,139.33,208,104a80,80,0,1,0-160,0c0,35.34-8.26,62.38-13.81,71.94A16,16,0,0,0,48,200H88.81a40,40,0,0,0,78.38,0H208a16,16,0,0,0,13.8-24.06ZM128,216a24,24,0,0,1-22.62-16h45.24A24,24,0,0,1,128,216ZM48,184c7.7-13.24,16-43.92,16-80a64,64,0,1,1,128,0c0,36.05,8.28,66.73,16,80Z'],
  'lightning': ['~M96,240l16-80L48,136,160,16,144,96l64,24Z', 'M215.79,118.17a8,8,0,0,0-5-5.66L153.18,90.9l14.66-73.33a8,8,0,0,0-13.69-7l-112,120a8,8,0,0,0,3,13l57.63,21.61L88.16,238.43a8,8,0,0,0,13.69,7l112-120A8,8,0,0,0,215.79,118.17ZM109.37,214l10.47-52.38a8,8,0,0,0-5-9.06L62,132.71l84.62-90.66L136.16,94.43a8,8,0,0,0,5,9.06l52.8,19.8Z'],
  'stack': ['~M224,80l-96,56L32,80l96-56Z', 'M230.91,172A8,8,0,0,1,228,182.91l-96,56a8,8,0,0,1-8.06,0l-96-56A8,8,0,0,1,36,169.09l92,53.65,92-53.65A8,8,0,0,1,230.91,172ZM220,121.09l-92,53.65L36,121.09A8,8,0,0,0,28,134.91l96,56a8,8,0,0,0,8.06,0l96-56A8,8,0,1,0,220,121.09ZM24,80a8,8,0,0,1,4-6.91l96-56a8,8,0,0,1,8.06,0l96,56a8,8,0,0,1,0,13.82l-96,56a8,8,0,0,1-8.06,0l-96-56A8,8,0,0,1,24,80Zm23.88,0L128,126.74,208.12,80,128,33.26Z'],
  'chat-circle-dots': ['~M224,128A96,96,0,0,1,79.93,211.11h0L42.54,223.58a8,8,0,0,1-10.12-10.12l12.47-37.39h0A96,96,0,1,1,224,128Z', 'M128,24A104,104,0,0,0,36.18,176.88L24.83,210.93a16,16,0,0,0,20.24,20.24l34.05-11.35A104,104,0,1,0,128,24Zm0,192a87.87,87.87,0,0,1-44.06-11.81,8,8,0,0,0-4-1.08,7.85,7.85,0,0,0-2.53.42L40,216,52.47,178.6a8,8,0,0,0-.66-6.54A88,88,0,1,1,128,216Zm12-88a12,12,0,1,1-12-12A12,12,0,0,1,140,128Zm-44,0a12,12,0,1,1-12-12A12,12,0,0,1,96,128Zm88,0a12,12,0,1,1-12-12A12,12,0,0,1,184,128Z'],
  'plugs-connected': ['~M185,127,127,185a24,24,0,0,1-33.94,0L71,162.91A24,24,0,0,1,71,129L129,71a24,24,0,0,1,33.94,0L185,93.09A24,24,0,0,1,185,127Z', 'M237.66,18.34a8,8,0,0,0-11.32,0l-52.4,52.41-5.37-5.38a32.05,32.05,0,0,0-45.26,0L100,88.69l-6.34-6.35A8,8,0,0,0,82.34,93.66L88.69,100,65.37,123.31a32,32,0,0,0,0,45.26l5.38,5.37-52.41,52.4a8,8,0,0,0,11.32,11.32l52.4-52.41,5.37,5.38a32.06,32.06,0,0,0,45.26,0L156,167.31l6.34,6.35a8,8,0,0,0,11.32-11.32L167.31,156l23.32-23.31a32,32,0,0,0,0-45.26l-5.38-5.37,52.41-52.4A8,8,0,0,0,237.66,18.34Zm-116.29,161a16,16,0,0,1-22.62,0L76.69,157.25a16,16,0,0,1,0-22.62L100,111.31,144.69,156Zm57.94-57.94h0L156,144.69,111.31,100l23.32-23.31a16,16,0,0,1,22.62,0l22.06,22a16,16,0,0,1,0,22.63ZM88.57,35A8,8,0,0,1,103.43,29l8,20A8,8,0,0,1,96.57,55ZM24.57,93A8,8,0,0,1,35,88.57l20,8A8,8,0,0,1,49,111.43l-20-8A8,8,0,0,1,24.57,93ZM231.43,163a8,8,0,0,1-10.4,4.46l-20-8A8,8,0,1,1,207,144.57l20,8A8,8,0,0,1,231.43,163Zm-64,58.06A8,8,0,0,1,152.57,227l-8-20A8,8,0,0,1,159.43,201Z'],
  'arrow-clockwise': ['M244,56v48a12,12,0,0,1-12,12H184a12,12,0,1,1,0-24H201.1l-19-17.38c-.13-.12-.26-.24-.38-.37A76,76,0,1,0,127,204h1a75.53,75.53,0,0,0,52.15-20.72,12,12,0,0,1,16.49,17.45A99.45,99.45,0,0,1,128,228h-1.37A100,100,0,1,1,198.51,57.06L220,76.72V56a12,12,0,0,1,24,0Z'],
  'caret-left': ['M168.49,199.51a12,12,0,0,1-17,17l-80-80a12,12,0,0,1,0-17l80-80a12,12,0,0,1,17,17L97,128Z'],
  'caret-right': ['M184.49,136.49l-80,80a12,12,0,0,1-17-17L159,128,87.51,56.49a12,12,0,1,1,17-17l80,80A12,12,0,0,1,184.49,136.49Z'],
  'x': ['M208.49,191.51a12,12,0,0,1-17,17L128,145,64.49,208.49a12,12,0,0,1-17-17L111,128,47.51,64.49a12,12,0,0,1,17-17L128,111l63.51-63.52a12,12,0,0,1,17,17L145,128Z'] }
function ph(name) {
  const ns = 'http://www.w3.org/2000/svg', s = document.createElementNS(ns, 'svg'); s.setAttribute('viewBox', '0 0 256 256'); s.setAttribute('class', 'ph'); s.setAttribute('aria-hidden', 'true')
  for (const d of PH[name]) { const p = document.createElementNS(ns, 'path'); p.setAttribute('d', d.replace('~', '')); if (d[0] === '~') p.setAttribute('class', 'soft'); s.append(p) }
  return s
}
// A thick slider with a few steps: it follows the finger and settles on the nearest step.
function thick(t, steps, get, set, cls = '', pic) {
  const n = steps.length, fill = el('i'), word = el('b'), b = el('div', { className: 'hs ' + cls, tabIndex: 0 }, fill, pic ? ph(pic) : null, el('span', { textContent: t }), word); let i = steps.findIndex(s => s[0] === get()), from = null
  const say = k => { const w = steps[k]?.[1] || 'Default'; word.textContent = w; b.setAttribute('aria-valuenow', k + 1); b.setAttribute('aria-valuetext', w) }, at = p => { fill.style.setProperty('--p', p); b.classList.toggle('end', p > .995) }, draw = () => { at(i / (n - 1)); say(i) }
  for (const [k, v] of [['role', 'slider'], ['aria-label', t], ['aria-valuemin', 0], ['aria-valuemax', n]]) b.setAttribute(k, v)
  const notch = ratchet(), near = p => Math.max(0, Math.min(n - 1, Math.round(p * (n - 1)))), pos = e => { const q = b.getBoundingClientRect(); return (e.clientX - q.left) / q.width }
  b.onpointerdown = e => { b.setPointerCapture(e.pointerId); from = { x: e.clientX, p: i / (n - 1), k: i }; notch(null); b.classList.add('drag') }
  b.onpointermove = e => { if (!from) return; if (Math.abs(e.clientX - from.x) > 6) from.moved = true; if (!from.moved) return; const p = Math.max(0, Math.min(1, from.p + (e.clientX - from.x) / b.getBoundingClientRect().width)), k = near(p); at(p); if (k !== from.k) { from.k = k; buzz(SNAP); say(k) } notch(p) }
  b.onpointerup = e => { if (!from) return; const moved = from.moved, k = from.moved ? from.k : near(pos(e)), was = i; from = null; b.classList.remove('drag'); i = k; draw(); if (i !== was) { if (!moved) buzz(SNAP); set(steps[i][0]) } }
  b.onpointercancel = () => { from = null; b.classList.remove('drag'); draw() }
  b.onkeydown = e => { const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key]; if (!d) return; e.preventDefault(); const k = Math.max(0, Math.min(n - 1, i + d)); if (k !== i) { i = k; draw(); set(steps[i][0]) } }
  draw(); return b
}
const nameOf = (table, k) => table.find(x => x[0] === k)?.[1] || ''
// What a tile says about its page: name and what is set there now.
const NOW = {
  look: ['Look', () => LOOK.palette().name],
  background: ['Background', () => [{ color: 'Colour', glows: 'Glows', image: 'Picture' }[part('bg', LOOK.BG).kind] || 'Plain', frosted() ? 'glass' : ''].filter(Boolean).join(', ')],
  text: ['Text and fonts', () => [store.get('fonts', {}).read?.name, nameOf(SZ, store.get('textSize', 'm'))].filter(Boolean).join(', ')],
  chat: ['Chat and layout', () => ''], alerts: ['Notifications', () => nameOf(LEVELS, level())], motion: ['Motion and battery', () => ''], connectors: ['Connectors', () => ''], agents: ['Agents', () => ''], devices: ['Devices', () => ''],
}
// A tile that opens a page. mark: what stands for it, an icon or something of its own.
function tile(k, cls, mark, name = NOW[k][0]) {
  const now = NOW[k][1]()
  return el('button', { className: 'bt go1 ' + cls, onclick: () => goPage(k, 1) }, mark, el('span', { className: 'bw' }, el('b', { textContent: name }), now ? el('small', { textContent: now }) : null))
}
function flipTile(t, pic, cls, on, f) { const b = el('button', { className: 'bt sw1 ' + cls, onclick: () => { f(b.getAttribute('aria-checked') !== 'true') } }, ph(pic), el('b', { textContent: t })); b.title = { Saver: 'Battery saver', Awake: 'Stay awake', Black: 'Pure black' }[t] || t; b.setAttribute('aria-label', b.title); b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', on); return b }
// The corner tile: it shows your background, bends around the round Dark button, and the colours lie in two arcs around that. Worked out from its size.
function cornerTile(dark) {
  const cur = LOOK.palette().key, light = !dark, shape = el('i', { className: 'shape' }), bg = part('bg', LOOK.BG), shot = ['image', 'color', 'glows'].includes(bg.kind)
  if (bg.kind === 'image') shape.style.backgroundImage = document.querySelector('#bg .img')?.style.backgroundImage || ''
  else if (bg.kind === 'color') shape.style.background = bg.color
  else if (bg.kind === 'glows') shape.style.background = bg.glows.map((g, i) => `radial-gradient(circle at ${[10, 95, 55][i % 3]}% ${[5, 35, 105][i % 3]}%,${g},transparent 65%)`).join(',') + ',#101014'
  const cols = Object.entries(LOOK.COLOURS).map(([k, [n, l, d]]) => { const b = el('button', { className: 'orb', title: n, onclick: () => colourIn(k) }), i = el('i'); i.style.background = k === 'graphite' && light ? l : d; b.hex = { clay: '#ff9db0', graphite: '#ffa6bf' }[k] || d; if (k === 'clay' || k === 'graphite') b.classList.add('plain'); b.append(i); b.setAttribute('aria-label', n); b.setAttribute('aria-pressed', k === cur); return b })
  const styles = el('div', { className: 'styles' }, ...[['app', 'Modern'], ['claude', 'Classic'], ['r1ytm', 'r1ytm']].map(([v, n]) => { const on = store.get('style', 'app') === v, b = el('button', { textContent: n, onclick: () => { if (!on) { look('style', v, true) } } }); b.setAttribute('aria-pressed', on); return b })); styles.setAttribute('role', 'group'); styles.setAttribute('aria-label', 'Design')
  const moon = el('button', { className: 'moon', onclick: () => { look('theme', dark ? 'light' : 'dark', true) } }, ph('moon'), el('b', { textContent: 'Dark' })); moon.setAttribute('role', 'switch'); moon.setAttribute('aria-checked', dark); holds(moon, 'look')
  const box = el('div', { className: 'corner' + (shot ? ' shot' : '') }, shape, el('button', { className: 'bgb', title: 'Background', ariaLabel: 'Background', onclick: () => goPage('background', 1) }, ph('image'), el('span', { textContent: 'Background' })), el('button', { className: 'ch', onclick: () => goPage('look', 1) }, el('b', {}, 'Look', ph('caret-right')), el('small', { className: LOOK.palette().shade ? 'mine' : '', textContent: LOOK.palette().name })), styles, ...cols, moon)
  let geo; const lay = () => {
    const W = box.offsetWidth, H = box.offsetHeight; if (!W || !H) return
    const k = Math.min(H / 296, W / 350), rad = 72 * k, x = W - rad, y = H - rad, R = rad + 10, c = 28, e = 20 * k
    shape.style.clipPath = `path("M${c} 0H${W - c}A${c} ${c} 0 0 1 ${W} ${c}V${y - R - e}A${e} ${e} 0 0 1 ${W - e} ${y - R}H${x}A${R} ${R} 0 0 0 ${x - R} ${y}V${H - e}A${e} ${e} 0 0 1 ${x - R - e} ${H}H${c}A${c} ${c} 0 0 1 0 ${H - c}V${c}A${c} ${c} 0 0 1 ${c} 0Z")`
    geo = { x, y, k, r0: R + 2 * k, r1: R + 94 * k, z: () => box.getBoundingClientRect().width / W }
    moon.style.width = moon.style.height = rad * 2 + 'px'; box.style.setProperty('--k', k)
    // Two arcs around the round button. The outer dots stand between the inner ones, all the same step apart.
    const step = 128 / 5; cols.forEach((b, i) => { const inner = i % 2, t = (161 + step * i / 2) * Math.PI / 180, d = R + (inner ? 27 : 67) * k; b.style.left = x + d * Math.cos(t) + 'px'; b.style.top = y + d * Math.sin(t) + 'px' })
  }
  new ResizeObserver(lay).observe(box); shadeBand(box, cols, () => geo, lay); return box
}
// Mixing in OKLab, where halfway between two colours looks halfway. The mix keeps most of their strength, so it does not turn grey.
const toLab = c => { const [r, g, b] = [1, 3, 5].map(i => { const v = parseInt(c.slice(i, i + 2), 16) / 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4 }), l = Math.cbrt(.4122 * r + .5363 * g + .0515 * b), m = Math.cbrt(.2119 * r + .6807 * g + .1074 * b), s = Math.cbrt(.0883 * r + .2817 * g + .6300 * b); return [.2105 * l + .7936 * m - .0041 * s, 1.9780 * l - 2.4286 * m + .4506 * s, .0259 * l + .7828 * m - .8087 * s] }
const toRgb = ([L, a, b]) => { const l = (L + .3963 * a + .2158 * b) ** 3, m = (L - .1056 * a - .0639 * b) ** 3, s = (L - .0895 * a - 1.2915 * b) ** 3; return [4.0767 * l - 3.3077 * m + .2310 * s, -1.2684 * l + 2.6098 * m - .3413 * s, -.0042 * l - .7034 * m + 1.7076 * s].map(v => { v = Math.max(0, Math.min(1, v)); return Math.round(255 * (v <= .0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - .055)) }) }
// The colours of the band. The dots lie along it at equal steps; lightness, strength and hue run through them as soft curves, so there is no seam and never a grey.
// The result gives the colour at u (0 to 1 along the band) and v (-1 at the button, 1 at the outer edge): deeper inwards, paler outwards.
function bandTones(hexes) {
  let h = 0; const P = hexes.map((x, i) => { const [L, p, q] = toLab(x), g = Math.atan2(q, p) * 180 / Math.PI; h = i ? h + ((g - h) % 360 + 540) % 360 - 180 : g; return [L, Math.hypot(p, q), h] }), N = P.length - 1
  const line = Array.from({ length: 129 }, (_, k) => { const x = k / 128 * N, o = [0, 0, 0]; let W = 0
    for (let j = -12; j <= 12; j++) { const y = Math.max(0, Math.min(N, x + j / 10)), i = Math.min(N - 1, Math.floor(y)), f = y - i, w = Math.exp(-((j / 10 / .5) ** 2) / 2); W += w; for (let c = 0; c < 3; c++) o[c] += w * (P[i][c] + (P[i + 1][c] - P[i][c]) * f) }
    return o.map(n => n / W) })
  return (u, v) => { const x = u * 128, i = Math.min(127, Math.floor(x)), f = x - i; let [L, C, H] = line[i].map((n, c) => n + (line[i + 1][c] - n) * f); const q = v * v
    if (v < 0) { L -= .17 * q; C *= 1 + .15 * q } else { L += (.965 - L) * .6 * q; C *= 1 - .45 * q }
    H *= Math.PI / 180; return toRgb([L, C * Math.cos(H), C * Math.sin(H)]) }
}
// The dots as drops of liquid. m = 0: the dots as they are. As m grows they swell, reach for each other and run together, until at 1 they fill the band.
// What does not change from frame to frame is worked out once, before the first one.
let poured = null       // the last one: the tile is made anew with every redraw, mostly at the same size and in the same colours
function liquid(W, H, g, dots, own, tone, along) {
  const S = 1.5, w = Math.ceil(W / S), h = Math.ceil(H / S), im = new ImageData(w, h), out = im.data, n = dots.length, K = 5, mid = (g.r0 + g.r1) / 2, half = (g.r1 - g.r0) / 2
  const flat = new Float32Array(257 * 3); for (let i = 0; i < 257; i++) flat.set(tone(i / 256, 0), i * 3)
  const U = 97, V = 17, grid = new Float32Array(U * V * 3); for (let v = 0; v < V; v++) for (let u = 0; u < U; u++) grid.set(tone(u / (U - 1), v / (V - 1) * 2 - 1), (v * U + u) * 3)
  const at = dots.map(([x, y]) => along(x - g.x, y - g.y)), rest = own.map((c, i) => { const k = Math.round(at[i] * 256) * 3; return [c[0] - flat[k], c[1] - flat[k + 1], c[2] - flat[k + 2]] })
  const px = [], ring = [], ang = [], full = [], near = [], dist = []; const bi = new Int32Array(K), bd = new Float64Array(K); let reach = 0; const kEnd = 20 * g.k
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = (i + .5) * S, y = (j + .5) * S, dx = x - g.x, dy = y - g.y, d = Math.hypot(dx, dy), e = Math.abs(d - mid) - half; if (e > S) continue
    const a = along(dx, dy), v = Math.max(-1, Math.min(1, (d - mid) / half)), gx = a * (U - 1), gy = (v + 1) / 2 * (V - 1), ix = Math.min(U - 2, gx | 0), iy = Math.min(V - 2, gy | 0), fx = gx - ix, fy = gy - iy, o = (iy * U + ix) * 3
    px.push((j * w + i) * 4); ring.push(e); ang.push(a); for (let c = 0; c < 3; c++) full.push((grid[o + c] * (1 - fx) + grid[o + 3 + c] * fx) * (1 - fy) + (grid[o + U * 3 + c] * (1 - fx) + grid[o + U * 3 + 3 + c] * fx) * fy)
    bd.fill(1e9); for (let z = 0; z < n; z++) { const p = x - dots[z][0], q = y - dots[z][1], s = p * p + q * q; let c = K; while (c && bd[c - 1] > s) { c--; if (c < K - 1) { bd[c + 1] = bd[c]; bi[c + 1] = bi[c] } } if (c < K) { bd[c] = s; bi[c] = z } }
    let sum = 0; for (let z = 0; z < K; z++) { const s = Math.sqrt(bd[z]); near.push(bi[z]); dist.push(s); sum += Math.exp(-s / kEnd) } reach = Math.max(reach, -kEnd * Math.log(sum))
  }
  const N = px.length, Px = Int32Array.from(px), Ring = Float32Array.from(ring), Ang = Float32Array.from(ang), Full = Float32Array.from(full), Near = Uint8Array.from(near), Dist = Float32Array.from(dist), r0 = 14 * g.k, big = new Float32Array(n)
  return (band, m, held = -1) => {
    if (band.width !== w || band.height !== h) { band.width = w; band.height = h }
    const soft = (a, b) => { const x = Math.max(0, Math.min(1, (m - a) / (b - a))); return x * x * (3 - 2 * x) }
    // k: how far the drops reach for each other. kc: how far their colours run into each other. grow: their size. t: from the colours of the drops to those of the band.
    const k = .8 + (kEnd - .8) * soft(0, .5), kc = 1 / (1 + 22 * g.k * soft(.08, .6)), most = 16 * g.k, grow = r0 - k * .42 * (1 - soft(.45, 1)) + most * soft(0, .8) + (reach + S - r0 - most) * soft(.55, 1), t = soft(.2, .95), left = 1 - t; for (let i = 0; i < n; i++) big[i] = i === held ? grow - r0 * .15 * Math.max(0, 1 - m * 8) : grow
    for (let p = 0, q = 0; p < N; p++, q += K) {
      let sum = 0, W = 0, a = 0, x0 = 0, x1 = 0, x2 = 0; const first = Dist[q] - big[Near[q]], o = Px[p]
      for (let z = 0; z < K; z++) { const i = Near[q + z], s = first - Dist[q + z] + big[i], e = Math.exp(s * kc), c = rest[i]; sum += Math.exp(s / k); W += e; a += e * at[i]; x0 += e * c[0]; x1 += e * c[1]; x2 += e * c[2] }
      const edge = Math.max(first - k * Math.log(sum), Ring[p]) / S, al = edge < -.5 ? 1 : edge > .5 ? 0 : .5 - edge; if (!al) { out[o + 3] = 0; continue }
      const u = a / W * left + Ang[p] * t, f = u * 256, i = Math.min(255, f | 0), y = f - i, b = i * 3, A = Ang[p] * 256, I = Math.min(255, A | 0), Y = A - I, B = I * 3, l = left / W
      out[o] = flat[b] + (flat[b + 3] - flat[b]) * y + (Full[p * 3] - flat[B] - (flat[B + 3] - flat[B]) * Y) * t + x0 * l
      out[o + 1] = flat[b + 1] + (flat[b + 4] - flat[b + 1]) * y + (Full[p * 3 + 1] - flat[B + 1] - (flat[B + 4] - flat[B + 1]) * Y) * t + x1 * l
      out[o + 2] = flat[b + 2] + (flat[b + 5] - flat[b + 2]) * y + (Full[p * 3 + 2] - flat[B + 2] - (flat[B + 5] - flat[B + 2]) * Y) * t + x2 * l
      out[o + 3] = al * 255
    }
    band.getContext('2d').putImageData(im, 0, 0)
  }
}
// Hold a colour and the dots melt into each other: every dot keeps its place and its colour, and the space between them fills with their mix.
// Clay and Graphite are not in a rainbow: the band ends in rose there, so red and pink meet as on a colour circle.
function shadeBand(box, cols, geo, lay) {
  const band = el('canvas', { className: 'band' }), knob = el('i', { className: 'knob' }), name = box.querySelector('.ch small'), moon = box.querySelector('.moon'); box.querySelector('.shape').after(band); box.append(knob)
  let t = 0, held = false, drag = null, pick = '', raf = 0, at = [0, 0], was = '', tone = null, draw = null, m = 0, run = 0, first = -1
  const along = (dx, dy) => { const g = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360; return Math.max(0, Math.min(1, ((g < 45 ? g + 360 : g) - 161) / 128)) }
  const ready = () => {
    if (draw) return; const g = geo(), W = box.offsetWidth, H = box.offsetHeight, own = cols.map(b => b.firstChild.style.backgroundColor), key = [W, H, ...own].join(); band.style.clipPath = box.querySelector('.shape').style.clipPath
    if (poured?.key !== key) { const t = bandTones(cols.map(b => b.hex)); poured = { key, tone: t, draw: liquid(W, H, g, cols.map(b => [parseFloat(b.style.left), parseFloat(b.style.top)]), own.map(c => c.match(/[\d.]+/g).slice(0, 3).map(Number)), t, along) } }
    const mine = poured; tone = mine.tone; draw = (m, held) => mine.draw(band, m, held)
  }
  const idle = window.requestIdleCallback || (f => setTimeout(f, 1))
  setTimeout(() => idle(() => { if (box.isConnected && box.offsetWidth && geo()) ready() }), 450)
  // Run the liquid to 1 (the band) or back to 0 (the dots), from wherever it is now.
  const melt = to => {
    cancelAnimationFrame(run); const from = m, long = still() ? 0 : (to ? 420 : 360) * Math.abs(to - from); let t0 = 0
    const step = now => { t0 ||= now; const p = long ? Math.min(1, (now - t0) / long) : 1; m = from + (to - from) * (.5 - Math.cos(p * Math.PI) / 2); draw(m, to ? first : -1); if (p < 1) run = requestAnimationFrame(step); else if (!to) box.classList.remove('melt') }
    if (long) run = requestAnimationFrame(step); else step(1)
  }
  const open = () => { ready(); draw(m, first); was = name.textContent; name.textContent = 'Slide to mix'; box.classList.add('melt', 'picking'); melt(1) }
  const gather = () => { box.classList.remove('picking', 'live'); melt(0) }
  // The tile that takes this one's place starts as the full band too, and its dots form out of it while the page takes the picked colour.
  box.reform = old => { lay(); if (!geo()) return; ready(); m = 1; draw(1); knob.style.transform = old.knob[0]; knob.style.background = old.knob[1]; box.classList.add('now', 'melt', 'picking', 'live'); requestAnimationFrame(() => requestAnimationFrame(() => { box.classList.remove('now'); gather() })) }
  const shut = () => { clearTimeout(t); drag = null; name.textContent = was; moon.style.background = moon.style.color = ''; gather() }
  const move = e => {
    const { x, y, r0, r1, z } = geo(), b = box.getBoundingClientRect(), k = z(), px = (e.clientX - b.left) / k, py = (e.clientY - b.top) / k
    const a = along(px - x, py - y), far = Math.max(0, Math.min(1, (Math.hypot(px - x, py - y) - r0) / (r1 - r0)))
    const A = (161 + a * 128) * Math.PI / 180, d = r0 + 8 + far * (r1 - r0 - 16), kx = x + d * Math.cos(A), ky = y + d * Math.sin(A)
    pick = '#' + tone(a, (d - r0) / (r1 - r0) * 2 - 1).map(v => v.toString(16).padStart(2, '0')).join('')
    // Only these two are painted anew while you slide. The rest of the page takes the colour when you let go.
    at = [kx, ky]; raf ||= requestAnimationFrame(() => { raf = 0; if (!box.classList.contains('live')) return; knob.style.transform = `translate(${at[0]}px,${at[1]}px)`; knob.style.background = moon.style.background = pick; moon.style.color = LOOK.onIt(pick) })
  }
  const down = e => { drag = { x: e.clientX, y: e.clientY, on: false }; try { box.setPointerCapture(e.pointerId) } catch {} }
  const start = e => { held = true; open(); down(e) }
  for (const b of cols) {
    b.addEventListener('pointerdown', e => { if (e.button || box.classList.contains('picking')) return; held = false; clearTimeout(t); first = cols.indexOf(b); setTimeout(() => { if (b.at) ready() }, 60); const at = { x: e.clientX, y: e.clientY }; b.at = at; t = setTimeout(() => start(e), 280) })
    b.addEventListener('pointermove', e => { if (b.at && Math.hypot(e.clientX - b.at.x, e.clientY - b.at.y) > 12) clearTimeout(t) })
    for (const n of ['pointerup', 'pointercancel']) b.addEventListener(n, () => { clearTimeout(t); b.at = null })
  }
  // Android calls for its long-press menu a moment after the dots melt, which would end the touch.
  box.addEventListener('contextmenu', e => e.preventDefault()); box.addEventListener('pointerdown', () => { held = false }, true)
  // The release after a hold is not a tap on whatever lies under the finger.
  box.addEventListener('click', e => { if (held) { held = false; e.preventDefault(); e.stopPropagation() } }, true)
  box.addEventListener('pointermove', e => { if (!drag) return; if (!drag.on) { if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 8) return; drag.on = true; box.classList.add('live') } move(e) })
  box.addEventListener('pointerup', () => {
    if (!drag) return; if (!drag.on) return shut()       // held without sliding: nothing changes
    drag = null; const c = { ...store.get('colors', {}) }; delete c.accent; store.set('colors', c); knob.style.transform = `translate(${at[0]}px,${at[1]}px)`; box.knob = [knob.style.transform, pick]; box.classList.add('done'); look('shade', pick, true)
  })
  box.addEventListener('pointercancel', () => { if (drag) shut() })
}
// The plan limit that is closest to full, of the agent in use if it has one.
function usageTile() {
  const all = store.get('usage', null)?.limits || [], mine = all.filter(x => (x.agent || 'claude') === agent), l = [...(mine.length ? mine : all)].sort((a, b) => b.percent - a.percent)[0], p = Math.round(l?.percent || 0), ring = el('span', { className: 'ring' }, el('b', { textContent: l ? p + '%' : '–' })); ring.style.setProperty('--u', p)
  return el('button', { className: 'bt t-use' + (p >= 80 ? ' high' : ''), onclick: () => { close(); A() ? M.openStats(agent) : usageSheet() } }, ring, el('span', { className: 'bw' }, el('b', { textContent: 'Usage' }), el('small', { textContent: !l ? 'Not read yet' : l.resets ? 'Resets ' + clock(l.resets).split(',')[0] : l.name })))
}
// Two buttons of your own. A slot holds an action of the menu { a }, a command { c }, a switch { w } or a message { m, n, s }.
const ICON = {'Add photos or files': 'paperclip', 'Mention a file': 'at', 'Browse files': 'folder', 'Terminal': 'terminal-window', 'Continue in the terminal': 'terminal', 'New chat': 'note-pencil', 'Rewind': 'clock-counter-clockwise', 'Copy this chat': 'copy', 'Side question': 'question', 'Find in this chat': 'magnifying-glass', 'Files changed': 'git-diff', 'Bookmarks': 'bookmark-simple', 'Tasks and agents': 'list-checks', 'Copy last reply': 'clipboard-text', 'Share chat': 'share-network', 'Export': 'export', 'Model and effort': 'cpu', 'Permissions': 'shield-check', 'Output style': 'pen-nib', 'Context': 'gauge', 'Compact': 'arrows-in', 'Stats': 'chart-bar', 'Account and usage': 'user-circle', 'Connectors': 'plugs-connected', 'Instructions and memory': 'notebook', 'Permission rules and hooks': 'lock-key', 'Settings': 'gear-six', 'Notifications': 'bell'}
const SWITCH = { 'Notifications': ['bell', pushOn, v => canPush ? setPush(v) : settings('alerts')], 'Pure black': ['moon-stars', () => store.get('oled', false), v => look('oled', v, true)] }
const slots = () => { const l = store.get('slots', []); return [l[0] || null, l[1] || null, l[2] || null] }
const setSlot = (i, v) => { const l = slots(); l[i] = v; store.set('slots', l) }
const slotName = s => s.a || s.w || (s.c ? '/' + s.c : s.m)
let slot = 0
// Close the settings and go on once the browser's history is back where it was.
const leave = f => { close(); const t = performance.now(), w = () => skipPop && performance.now() - t < 800 ? setTimeout(w, 16) : f(); w() }
function runSlot(s) {
  if (s.w) return SWITCH[s.w]?.[2](!SWITCH[s.w][1]())
  if (s.a) { const a = actions().find(x => x[1] === s.a); return !a ? toast('This action is not there any more') : a[4] ? leave(a[3]) : toast('Open a chat first') }
  leave(() => {
    if (M.view() !== 'chat') M.show('chat')
    if (s.c) return put(`/${s.c} ` + T.value.replace(/^\/\S*\s*/, ''))
    if (!s.s) return put(T.value.trim() ? T.value.trimEnd() + '\n' + s.m : s.m)
    if (T.value.trim() || pics.length || files.length) return toast('Send or clear your message first')
    if (pending || !up) return toast('Not ready yet. Try again in a moment')
    buzz(16); go({ t: 'send', id, cwd, text: s.m, mode, model, effort, fast, think, images: [] })
  })
}
function slotButton(i) {
  const s = slots()[i], edit = () => { slot = i; goPage('action', 1) }; let t = 0, held = false
  const b = el('button', { className: 'cir own' + (s ? '' : ' none') }, !s ? ph('plus') : s.m ? el('b', { textContent: s.n || [...s.m][0].toUpperCase() }) : ph(s.w ? SWITCH[s.w]?.[0] || 'code' : ICON[s.a] || 'code'))
  b.setAttribute('aria-label', s ? slotName(s) + '. Hold to change' : 'Add a button of your own'); b.title = s ? slotName(s) : 'Add a button'
  if (s?.w) { b.classList.add('sw1'); b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', !!SWITCH[s.w]?.[1]()) }
  const hold = () => { if (held) return; held = true; clearTimeout(t); buzz(22); edit() }
  b.onpointerdown = () => { held = false; if (s) t = setTimeout(hold, 480) }; b.onpointerup = b.onpointercancel = b.onpointerleave = () => clearTimeout(t)
  b.oncontextmenu = e => { e.preventDefault(); if (s) hold() }
  b.onclick = () => { if (held) { held = false; return } s ? runSlot(s) : edit() }
  return b
}
function actionPage() {
  const s = slots()[slot], save = v => { setSlot(slot, v); setDepth === 2 ? history.back() : goPage('quick', -1) }
  const row = (pic, t, d, v, on) => { const b = el('button', { className: 'arow', onclick: () => save(v) }, ph(pic), el('span', {}, t, d ? el('small', { textContent: d }) : null)); b.setAttribute('aria-pressed', !!on); return b }
  const msg = el('textarea', { rows: 3, placeholder: 'For example: run the tests and fix what fails', value: s?.m || '' }), name = el('input', { type: 'text', maxLength: 5, placeholder: 'Test or 🧪', value: s?.n || '' }); msg.setAttribute('aria-label', 'Message'); name.setAttribute('aria-label', 'Name on the button')
  let now = s?.m ? !!s.s : true; const keep = btn('pri', 'Save message', () => save({ m: msg.value.trim(), n: name.value.trim(), s: now })); msg.oninput = () => { keep.disabled = !msg.value.trim() }; msg.oninput()
  const inp = el('input', { type: 'search', placeholder: 'Search actions and commands', autocomplete: 'off' }), box = el('div'); inp.setAttribute('aria-label', 'Search actions and commands')
  const draw = () => {
    const f = inp.value.trim().toLowerCase().replace(/^\//, ''), has = (...w) => !f || w.join(' ').toLowerCase().includes(f), kids = [], put = (h, l) => { if (l.length) kids.push(h3(h), card(...l)) }
    put('Switches', Object.entries(SWITCH).filter(([k]) => has(k)).map(([k, [pic]]) => row(pic, k, '', { w: k }, s?.w === k)))
    const A = actions().filter(a => a[1] !== 'Settings' && a[1] !== 'Notifications' && has(a[1], a[2])); for (const g of new Set(A.map(a => a[0]))) put(g, A.filter(a => a[0] === g).map(a => row(ICON[a[1]] || 'code', a[1], a[1] === 'Model and effort' ? '' : a[1] === 'Permissions' ? '' : a[2], { a: a[1] }, s?.a === a[1])))
    put('Commands', commands.filter(c => has(c.name, c.description)).map(c => row('code', '/' + c.name, c.description, { c: c.name }, s?.c === c.name)))
    box.replaceChildren(...(kids.length ? kids : [el('p', { className: 'hint', textContent: 'Nothing found' })]))
  }
  inp.oninput = draw; draw(); if (!commands.length) probe().then(() => { if (box.isConnected) draw() })
  return [s ? card(line(slotName(s).slice(0, 80), 'On this button now', btn('mini', 'Remove', () => save(null)))) : el('p', { className: 'hint', textContent: 'Hold the button later to change or remove it.' }),
    h3('Your own message'), card(el('div', { className: 'amsg' }, msg, el('label', {}, el('span', { textContent: 'Name on the button' }), name), flip('Send right away', '', () => now, v => { now = v }), keep)),
    el('div', { className: 'find afind' }, inp), box]
}
// Hold a tile to open the settings behind it; a tap still does what it did. at: the heading to start from.
function holds(b, page, at) {
  if (!b) return b
  let t = 0, from = null, held = false
  const off = () => { clearTimeout(t); from = null }
  b.addEventListener('pointerdown', e => {
    if (e.button) return; held = false; from = { x: e.clientX, y: e.clientY }; clearTimeout(t)
    t = setTimeout(() => {
      held = true; buzz(30)
      // The finger is still down: the release must not press whatever the new page puts under it.
      const eat = v => { v.preventDefault(); v.stopPropagation() }, done = () => setTimeout(() => removeEventListener('click', eat, true), 60)
      addEventListener('click', eat, true); addEventListener('pointerup', done, { once: true, capture: true }); addEventListener('pointercancel', done, { once: true, capture: true })
      goPage(page, 1)
      const pane = $('setin').querySelector('.pane'), h = at && [...pane.querySelectorAll('h3')].find(x => x.textContent === at); if (h) pane.scrollTop += h.getBoundingClientRect().top - pane.getBoundingClientRect().top - 4
    }, 420)
  })
  b.addEventListener('pointermove', e => { if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > 10) off() })
  for (const n of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(n, off)
  b.addEventListener('contextmenu', e => e.preventDefault()); b.classList.add('holds')
  return b
}
function ccPage() {
  const dark = document.documentElement.dataset.theme !== 'light', small = (k, pic, n) => el('button', { onclick: () => goPage(k, 1) }, ph(pic), el('span', { textContent: n }))
  return [el('div', { className: 'bento' }, cornerTile(dark), usageTile(),
    holds(flipTile('Saver', 'battery-charging', 't-sav', saverNow() === 'on', v => { setSaver(v ? 'on' : M.canTell ? 'auto' : 'off'); redraw() }), 'motion'),
    el('div', { className: 'round' }, canBuzz ? holds(flipTile('Haptics', 'vibrate', 'cir', store.get('haptics', false), v => { setBuzz(v); redraw(); if (v) toast('Haptics on. Feel nothing? Open Motion and tap Buzz') }), 'motion') : null, slotButton(0), slotButton(1), canBuzz ? null : slotButton(2))          // iPhones cannot vibrate from a page: a third button of your own takes that place
   , holds(flipTile('Glass', 'drop', 't-glass', frosted(), v => look('mglass', v, true)), 'background', 'Glass'),
    thick('Detail', DEPTH, depth, setDepthOf, 't-det', 'stack'),
    canWake ? flipTile('Awake', 'coffee', 't-wake', store.get('awake', false), v => { store.set('awake', v); wake(); redraw(); if (v) toast('The screen stays on while Claude works in the open chat') }) : holds(flipTile('Black', 'moon', 't-wake', store.get('oled', false), v => look('oled', v, true)), 'look'),
    el('div', { className: 'bt t-note' }, el('button', { className: 'nl', onclick: () => goPage('alerts', 1) }, ph(bellPic()), el('b', { textContent: 'Alerts' }), ph('caret-right')), el('div', { className: 'lvl' }, levelSeg())),
    el('nav', { className: 'strip' }, small('text', 'text-aa', 'Text'), small('chat', 'chat-circle-dots', 'Chat'), small('motion', 'lightning', 'Motion'), small('connectors', 'plugs-connected', 'Connect')))]
}
// How far into the settings you are, as steps in the browser's history: 0 closed, 1 open, 2 on a page.
let setDepth = 0, skipPop = false, slideBy = 0
function goPage(k, way = 0) {
  if (way > 0 && setDepth === 1) { setDepth = 2; history.pushState({ set: 2 }, '') }
  setPage = k; slideBy = way; drawPage(false); slideBy = 0
}
const backPage = () => setPage === 'agents' && AG.up() ? 0 : setDepth === 2 ? history.back() : goPage('quick', -1)
// Android's back gesture asks to close the dialog.
$('set').addEventListener('cancel', e => { if (setDepth === 2 && inCc() && setPage !== 'quick') { e.preventDefault(); history.back() } })
$('set').addEventListener('close', () => { for (const n of document.querySelectorAll('main,#drawer')) n.classList.remove('under'); if (!setDepth) return; const d = setDepth; setDepth = 0; if (history.state?.set) { skipPop = true; history.go(-d) } })
// Pull the sheet down by its top to close it.
{ let g = null; const S = $('set'), end = () => { if (!g) return; const go = g.d > 110 || g.d > 24 && g.v > .5; g = null; S.classList.remove('pull'); if (go) close(); S.style.transform = '' }
  S.addEventListener('pointerdown', e => { if (S.classList.contains('cc') && e.target.closest('.shead') && !e.target.closest('button')) { g = { y: e.clientY, d: 0, v: 0, t: e.timeStamp }; S.setPointerCapture(e.pointerId); S.classList.add('pull') } })
  S.addEventListener('pointermove', e => { if (!g) return; const d = Math.max(0, e.clientY - g.y); g.v = (d - g.d) / Math.max(1, e.timeStamp - g.t); g.d = d; g.t = e.timeStamp; S.style.transform = `translateY(${d}px)` })
  S.addEventListener('pointerup', end); S.addEventListener('pointercancel', end) }
let setPage = 'quick', pageT = 0
function redraw() { clearTimeout(redrawT); const wait = slideEnd - performance.now(); if (wait > 0) { redrawT = setTimeout(redraw, wait); return } if (!$('set').open || $('setin').querySelector('.picking:not(.done)')) return; const mixed = $('setin').querySelector('.corner.done'); if ($('set').classList.contains('cc') !== inCc()) frame(); drawPage(true); if (mixed) $('setin').querySelector('.corner')?.reform?.(mixed) }
narrow.addEventListener('change', redraw)
function drawPage(keep) {
  const pane = $('setin').querySelector('.pane'), y = pane.scrollTop, [k, n, f] = PAGES.find(p => p[0] === setPage)
  for (const b of $('setin').querySelectorAll('.snav button')) { b.classList.toggle('on', b.dataset.k === k); b.setAttribute('aria-current', b.dataset.k === k ? 'page' : 'false'); if (b.dataset.k === k) b.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }
  const cc = inCc(), home = cc && k === 'quick', way = slideBy
  const put = () => { if (cc) { $('setin').querySelector('.ttl').textContent = home ? 'Settings' : NOW[k]?.[0] || n; $('set').classList.toggle('home', home) } pane.replaceChildren(...(cc ? [] : [el('h2', { textContent: n })]), ...(home ? ccPage() : f()).filter(Boolean)); pane.scrollTop = keep ? y : 0; if (!keep) { pane.classList.remove('in'); if (cc) { if (way && !still()) pane.animate([{ opacity: 0, transform: `translateY(${way * 56}px)` }, {}], { duration: 260, easing: GLIDE }) } else { void pane.offsetWidth; pane.classList.add('in') } } }
  clearTimeout(pageT); if (keep || cc || still() || !$('set').open || !pane.children.length) return put()
  pane.classList.remove('in'); pane.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 90, fill: 'forwards' }).onfinish = e => { put(); e.target.cancel() }
}
// Fetch every part of the page anew, past any cache, and load it.
async function freshPage() { await Promise.all([...document.scripts].map(s => s.src).concat(new URL('app.css', location.href).href, new URL('more.js', location.href).href).filter(Boolean).map(u => fetch(u, { cache: 'reload' }).catch(() => {}))); location.reload() }
// Takes back the look, not the layout. Asks for a second tap first.
function resetBtn() {
  let sure = 0; const rs = btn('mini plain', 'Reset look', () => {
    if (!sure) { rs.textContent = 'Tap again to reset'; sure = setTimeout(() => { sure = 0; rs.textContent = 'Reset look' }, 3000); return }
    clearTimeout(sure); sure = 0; rs.textContent = 'Reset look'
    const go = () => { for (const k of ['style', 'theme', 'oled', 'mglass', 'colour', 'shade', 'colors', 'glass', 'fonts', 'bg']) localStorage.removeItem('pocket.' + k); applyTheme(); redraw() }
    document.startViewTransition && !still() ? document.startViewTransition(go) : go(); toast('Look reset. Your picture and font files are kept')
  }); return rs
}
// What stays while the pages change: a side list on a wide screen, only a title on a phone in Modern.
function frame() {
  const cc = inCc(); for (const n of document.querySelectorAll('main,#drawer')) n.classList.toggle('under', cc)
  const nav = (k => { setPage = k; drawPage(false) }); $('set').classList.toggle('cc', cc); $('set').classList.remove('home')
  const x = el('button', { className: 'ic', onclick: close }, cc ? ph('x') : icon('M6 6l12 12M18 6L6 18')); x.setAttribute('aria-label', 'Close settings')
  const again = el('button', { className: 'ic', onclick: () => { again.classList.add('spin'); freshPage() } }, cc ? ph('arrow-clockwise') : icon('M20 11a8 8 0 1 0-2.300 6.300M20 5v6h-6')); again.setAttribute('aria-label', 'Reload Pocket'); again.title = 'Reload Pocket'
  const back = el('button', { className: 'ic back', onclick: backPage }, ph('caret-left')); back.setAttribute('aria-label', 'All settings')
  const logo = icon('M3 17v2h6v-2H3zM3 5v2h10V5H3zm10 16v-2h8v-2h-8v-2h-2v6h2zM7 9v2H3v2h4v2h2V9H7zm14 4v-2H11v2h10zm-6-4h2V7h4V5h-4V3h-2v6z'); logo.classList.add('solid')
  const pane = el('div', { className: 'pane' })
  $('setin').replaceChildren(el('div', { className: 'shead' }, cc ? back : logo, el('div', { className: 'ttl' }, 'Settings'), cc ? resetBtn() : null, again, x), ...(cc ? [pane] : [el('nav', { className: 'snav' }, ...PAGES.filter(p => !p[3]).map(([k, n]) => { const b = el('button', { textContent: n, onclick: () => nav(k) }); b.dataset.k = k; return b })), pane, el('div', { className: 'sfoot' }, resetBtn(), btn('pri', 'Done', close))]))
}
function settings(page = inCc() ? 'quick' : setPage) {
  const fresh = !$('set').open; setPage = page
  if (fresh) { close(); side(false) }
  if (fresh) frame()
  drawPage(false)
  if (fresh) { $('set').showModal(); document.activeElement?.blur(); if (inCc()) homeUsage(true); if (inCc()) { setDepth = 1; history.pushState({ set: 1 }, '') } }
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
    const hits = (id && !commands.some(c => c.name === 'export') ? [...commands, { name: 'export', description: 'Save, share or copy this chat as text' }] : commands).map((c, i) => [rank(c), i, c]).filter(x => x[0] < 9).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, 60)
    kids = hits.map(([, , c]) => el('button', { className: 'row1', onclick: () => put(`/${c.name} `) }, `/${c.name} `, c.hint ? el('span', { className: 'arg', textContent: c.hint }) : null, el('small', { textContent: c.description })))
    if (!kids.length) kids = [el('div', { className: 'hint', textContent: commands.length ? 'No matching command' : cmdErr || 'Loading commands…' })]
  } else if (atWord()) { drawAt(); return } else { const c = commands.find(c => T.value === `/${c.name} `); if (c?.hint) kids = [el('div', { className: 'hint', textContent: c.hint })] }
  if (panel === 'bar') { if (!kids.length) return; panel = null; menuDraw = null; $('dock').hidden = true; document.body.classList.remove('docked') }
  if (box.hidden && !kids.length) return
  flow(() => { box.hidden = !kids.length; box.replaceChildren(...kids); box.scrollTop = 0 })
}
$('slash').onclick = () => fromBar('menu', menu)
$('sug').onclick = () => put(st.suggestion)
function go(m) { if (pending) return; m.n = ++n; if (m.t === 'send') { m.agent = agent; if (hand) Object.assign(m, { id: null, from: hand.from }) } pending = { n, m }; if (!tx(m)) failSend('Not connected. Your message is still here.'); paint() }
$('send').onclick = () => {
  const text = [T.value.trim(), ...files.map(f => `@"${f.path}"`)].filter(Boolean).join('\n'); if (!text && !pics.length) return
  if (ear) deaf()
  if (!$('cmds').hidden) flow(() => { $('cmds').hidden = true })
  if (panel === 'bar') close()
  if (/^\/export(\s|$)/.test(text) && !pics.length) { if (!id) return toast('Nothing to export yet'); T.value = ''; grow(); store.set('draft.' + id, ''); paint(); return exportChat() }          // Claude Code offers it only in its own interface
  inUse = false; buzz(16); go({ t: 'send', id, cwd, text, mode, model, effort, fast, think, images: pics.map(({ type, data }) => ({ type, data })) })
}
$('stop').onclick = () => tx({ t: 'stop', id })
// ---------- speaking ----------
// The browser turns speech into text and puts it in the message bar. Nothing is sent until you press Send.
const Hear = window.SpeechRecognition || window.webkitSpeechRecognition; let ear = null
const deaf = () => { const e = ear; ear = null; $('mic').setAttribute('aria-pressed', 'false'); $('mic').setAttribute('aria-label', 'Speak your message'); try { e?.abort() } catch {} }
const NOHEAR = { 'not-allowed': 'Allow the microphone for this site in the browser', 'service-not-allowed': 'Speech is not available here. Use the microphone on your keyboard', 'audio-capture': 'No microphone was found', network: 'The speech service could not be reached', 'language-not-supported': 'The browser cannot understand this language' }
$('mic').hidden = !Hear
$('mic').onpointerdown = e => e.preventDefault()          // the keyboard stays as it is
$('mic').onclick = () => {
  if (ear) { const e = ear; e.done = true; try { e.stop() } catch { deaf() } return }
  if (!store.get('sttTold', false)) { store.set('sttTold', true); toast('Your browser makes text from your voice. It may send the sound to its maker, such as Google or Apple') }
  const e = ear = new Hear(), chat = id, before = T.value, gap = before && !/\s$/.test(before) ? ' ' : ''; let put1 = before
  // Chrome on Android repeats itself when it listens on and on, so there it stops at the end of a phrase.
  e.continuous = !/Android/.test(navigator.userAgent); e.interimResults = true; e.lang = store.get('sttLang', '') || navigator.language
  e.onresult = r => { if (ear !== e) return; if (id !== chat || T.value !== put1) return deaf(); T.value = put1 = before + gap + [...r.results].map(x => x[0].transcript.trim()).filter(Boolean).join(' '); T.oninput(); T.scrollTop = T.scrollHeight }
  e.onerror = x => { if (ear !== e) return; deaf(); if (x.error !== 'aborted' && x.error !== 'no-speech') toast(NOHEAR[x.error] || 'Speech stopped: ' + x.error); else if (x.error === 'no-speech') toast('Nothing was heard') }
  e.onend = () => { if (ear === e) deaf() }
  try { e.start(); buzz(16); $('mic').setAttribute('aria-pressed', 'true'); $('mic').setAttribute('aria-label', 'Stop listening') } catch { deaf(); toast('Speech could not start') }
}
document.addEventListener('visibilitychange', () => { if (document.hidden && ear) deaf() })
// In the Modern design on a phone the bar is one line until you use it.
const small = matchMedia('(max-width:999px)'); let inUse = false
let begun = false      // the bar has its right shape from the start; only later changes are shown as a movement
function slim() { const on = M?.full() && !hand && !inUse && !T.value && !pics.length && !files.length && panel !== 'bar' && $('cmds').hidden; if (on !== $('box').classList.contains('slim')) { const f = () => $('box').classList.toggle('slim', !!on); begun ? flow(f) : f() } }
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
    ...(i.u && id && !A() ? [opt('Rewind chat to here', 'Continues in a new chat that ends before this message', false, () => rewind(i, { chat: true })), opt('Rewind files to here', 'Undoes the edits Claude made after this message', false, () => rewind(i, { code: true })), opt('Rewind chat and files', '', false, () => rewind(i, { chat: true, code: true }))] : []), shut())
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
// Everything the menu can do: section, name, what it does, the action, and whether it can be used now.
// What only Claude Code can do is left out in chats of other agents.
const ONLY = new Set(['Continue in the terminal', 'Rewind', 'Copy this chat', 'Side question', 'Tasks and agents', 'Output style', 'Context', 'Compact', 'Account and usage', 'Connectors', 'Instructions and memory', 'Permission rules and hooks'])
function actions() {
  const c = !!id, all = [
    ['Message', 'Add photos or files', 'Attach from this device', addSheet, 1], ['Message', 'Mention a file', `Point ${who()} at a project file`, mention, 1],
    ['Files', 'Browse files', '', () => openFiles(), 1], ['Files', 'Terminal', '', () => M.openTerm(), 1], ['Files', 'Continue in the terminal', 'Opens this chat in Claude Code’s own interface', () => M.newTerm({ chat: id }), c],
    ['Chat', 'New chat', 'Start in the same folder', () => { store.set('cwd', short(cwd)); newChat() }, 1], ['Chat', 'Rewind', 'Go back to an earlier message', rewindList, c], ['Chat', 'Copy this chat', 'Continue in a copy, keep the original', () => forkAt(), c],
    ['Chat', 'Side question', 'Ask without adding to the chat', sideSheet, c], ['Chat', 'Find in this chat', '', findSheet, c], ['Chat', 'Files changed', `Every edit ${who()} made in this chat`, changesSheet, c], ['Chat', 'Bookmarks', '', marksSheet, c],
    ['Chat', 'Tasks and agents', 'See, stop, or move work to the background', tasksSheet, c], ['Chat', 'Copy last reply', '', () => { const l = [...$('log').querySelectorAll('.acts button')].filter(b => b.mark).pop(); l ? copyText(l.mark) : toast('No reply yet') }, c], ['Chat', 'Share chat', 'A read-only page for other people', () => shareChat(id), c], ['Chat', 'Export', 'Save or share as a text file', exportChat, c],
    ['Model', 'Model and effort', $('model').title, modelSheet, 1], ['Model', 'Permissions', modes()[mode]?.[0] || mode, modeSheet, 1], ['Model', 'Output style', 'How Claude writes its replies', styleSheet, 1], ['Model', 'Context', 'What fills the context window', contextSheet, c], ['Model', 'Compact', 'Summarize older messages to free space', () => { T.value.trim() ? toast('Send or clear your message first') : go({ t: 'send', id, cwd, text: '/compact', mode, model, effort, fast, think, images: [] }) }, c && !hand],
    ['Setup', 'Stats', 'Costs, usage and system', () => M.openStats(), 1], ['Setup', 'Account and usage', 'Plan limits and version', usageSheet, 1], ['Setup', 'Connectors', 'MCP servers and claude.ai connectors', () => settings('connectors'), 1], ['Setup', 'Instructions and memory', 'CLAUDE.md and saved notes', memorySheet, 1], ['Setup', 'Permission rules and hooks', '', rulesSheet, 1],
    ['Pocket', 'Settings', 'Themes, colours, fonts, layout', () => settings(), 1], ['Pocket', 'Notifications', nameOf(LEVELS, level()), () => settings('alerts'), 1],
    ['Pocket', 'Agents', 'Codex, Antigravity, llama.cpp and others', () => settings('agents'), 1], ['Pocket', 'Devices', 'Pair a phone with a QR code', () => settings('devices'), 1]]
  return A() ? all.filter(x => !ONLY.has(x[1])) : all
}
function menu() {
  const inp = el('input', { type: 'search', placeholder: 'Search actions and commands', autocomplete: 'off' }), box = el('div'); inp.setAttribute('aria-label', 'Search actions and commands')
  const A = actions()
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
function showFiles(o) { const was = filesOn; filesOn = o; document.body.classList.toggle('files', o); room(); if (wide.matches) store.set('filesOpen', o); $('tree').setAttribute('aria-expanded', o); if (M.full() && was !== o) M.panel($('files'), o); M.tabs() }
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
  $('jobs').hidden = !on.length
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
async function stopJob(job, b, chat = id) { b.disabled = true; b.textContent = 'Stopping…'; try { await req('tasks', { id: chat, stop: job }) } catch (e) { toast(e.message); b.disabled = false; b.textContent = 'Stop' } }
function tasksSheet() {
  jobsBox = Object.assign(el('div', { className: 'jobs' }), { rows: new Map(), heads: {} }); fillJobs()
  sheet('Tasks and agents', jobsBox, st.busy && st.live ? btn('sec', 'Move current work to the background', async () => { try { await req('tasks', { id, background: true }); toast('Moved to the background') } catch (e) { toast(e.message) } }) : null, done())
}
// One agent's transcript or one command's output, followed live while it runs.
// `far`: a job of a chat that is not the open one, from the Agents map.
const jobOf = (c, j) => jobView(j.id, j.about, { id: c.id, live: c.live, job: { ...j, type: j.kind === 'agent' ? 'local_agent' : 'local_bash', agent: j.type, status: 'running', now: '' } })
function jobView(job, about, far) {
  const chat = far ? far.id : id, find = () => far ? far.job : jobs.find(j => j.id === job), out = el('div', { className: 'jobout' }), facts = el('p', { className: 'facts' }), agent = find()?.type !== 'local_bash', kids = []
  let seen = 0, last = null, busy = false
  const stop = find() && jobLive(find()) && (far ? far.live : st.live) ? btn('sec', 'Stop', e => stopJob(job, e.target, chat)) : null
  out.append(el('p', { className: 'hint', textContent: 'Loading…' }))
  sheet(about || 'Task', facts, out, el('div', { className: 'btns' }, far ? btn('sec', 'Open the chat', () => { close(); M.show('chat'); openChat(chat) }) : btn('sec', 'All tasks', tasksSheet), stop), done())
  const step = async () => {
    if (!out.isConnected || !far && id !== chat) return clearInterval(timer)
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
    box.replaceChildren(...(r.length ? r.map(h => opt(h.who === 'user' ? 'You' : who(), h.text, false, () => jump(h, q))) : [el('p', { textContent: 'No matches' })])) } catch (e) { toast(e.message) } }, 250) }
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
// The page for sharing loads only when it is asked for.
let sharer
let sharedBy = 'Claude'
async function shareChat(of) {
  try { sharer ??= (await import('./share.js')).default({ el, btn, req, sheet, toggle, toast, copyText, close, shut, clock, md, purify, drawMath, open: t => !!panel && sheetNow === t, by: () => sharedBy }) } catch { return toast('Sharing is ready after Pocket restarts itself. Then load this page again.') }
  sharedBy = agentName(list.find(s => s.id === of)?.agent || 'claude').replace('claude', 'Claude'); sharer(of)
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
  const move = () => { const names = [...new Map(list.filter(x => x.project).map(x => [x.project, called(x)]))].sort((a, b) => a[1].localeCompare(b[1])), to = name => { close(); call('project', { name }) }, own = el('input', { placeholder: 'New project name' }); own.setAttribute('aria-label', 'New project name'); sheet('Project', el('p', { textContent: 'Pocket finds the project from the files a chat works on. Choose another one here.' }), opt('Automatic', '', !s.moved, () => to(null)), ...names.map(([p, n]) => opt(n, '', s.moved && p === s.project, () => to(p))), opt('No project', '', s.moved && !s.project, () => to('')), own, btn('pri', 'Move', () => { if (own.value.trim()) to(own.value.trim()) })) }
  sheet('Chat', el('p', { textContent: short(s.cwd) }), inp, btn('pri', 'Rename', () => { close(); const t = inp.value.trim(); if (t) { if (s.id === id) { title = t; paint() } tx({ t: 'rename', id: s.id, title: t }) } }),
    btn('sec', s.shared ? 'Shared page' : 'Share chat', () => { close(); shareChat(s.id) }), btn('sec', s.unread ? 'Mark as read' : 'Mark as unread', () => { close(); call('unread', { on: !s.unread }) }), btn('sec', s.archived ? 'Move out of archive' : 'Archive', () => { close(); call('archive', { on: !s.archived }) }), s.from != null && !s.archived ? btn('sec', 'Move to my chats', () => { close(); call('keep') }) : null, btn('sec', 'Copy chat ID', () => { close(); copyText(s.id) }), s.project == null ? null : btn('sec', `Project: ${called(s) || 'none'}`, move),
    btn('sec danger', 'Delete', () => sheet('Delete this chat?', el('p', { textContent: `“${s.title}” is deleted from the box${s.shared ? ', and its shared page is removed too' : ''}. This cannot be undone.` }), btn('sec danger', 'Delete', async () => { close(); try { await req('remove', { id: s.id }); if (s.id === id) newChat() } catch (e) { toast(e.message) } }), btn('pri', 'Keep it', close))))
}

function paintWork() {
  $('work').hidden = !st.busy || asks.length > 0 || (partial?.k === 'text' && partial.text)
  const q = where && !st.live && st.queued || 0; $('queued').hidden = !q; $('queued').textContent = q ? `${q} message${q > 1 ? 's' : ''} queued in ${where}. The text shows here when Claude picks ${q > 1 ? 'them' : 'it'} up.` : ''
  $('work').classList.toggle('thinking', partial?.k === 'think'); const pose = partial?.k === 'think' ? 'stand' : 'type', c = $('work').firstElementChild
  if (!c.classList.contains(pose) || (c.dataset.id || 'claude') !== agent) c.replaceWith(face(agent, pose))
  $('work').querySelector('em').textContent = where && !st.live ? `Working in ${where}…` : partial?.k === 'think' ? 'Thinking…' : 'Working…'
}
// A double tick when Claude finishes in the chat you are looking at.
let beat = [null, false]
function pulse() { const [i, b] = beat; beat = [id, !!st.busy]; if (b && !st.busy && i === id && !document.hidden) buzz([12, 80, 24]) }
function paint() { wake(); pulse();
  const has = T.value.trim() || pics.length || files.length
  document.querySelector('main>header').classList.toggle('chat', !!id)
  $('title').children[0].textContent = id ? title || 'Chat' : 'New chat'
  const away = M && M.view() !== 'chat'; if (away) $('title').children[0].textContent = { term: 'Terminal', map: 'Agents map' }[M.view()] || 'Stats'
  $('title').children[1].textContent = (id && where ? `Open in ${where} · ` : st.tasks ? `${st.tasks} in background · ` : st.percent >= 50 ? `${Math.round(st.percent)}% of context used · ` : '') + short(cwd)
  $('sug').hidden = !(st.suggestion && !hand && st.live && !st.busy && !has && !asks.length); if ($('sug').lastElementChild.textContent !== (st.suggestion || '')) $('sug').lastElementChild.textContent = st.suggestion || ''
  $('mode').textContent = modes()[mode]?.[0] || mode; $('mode').classList.toggle('danger', mode === 'bypassPermissions')
  const cur = info(model), says = [cur?.value === 'default' ? A() ? 'Default' : cur.description.match(/currently ([^)]+)/)?.[1] || cur.description.split(' · ')[0] || 'Default' : cur?.name || model && nice(model) || 'Default', effort && (!cur && model || cur?.efforts?.includes(effort)) ? EFFORT[effort] || effort : '', fast && cur?.fast ? 'Fast' : ''].filter(Boolean).join(' · '), M1 = $('model'); if (M1.title !== says || M1.k !== agent) { M1.title = says; M1.k = agent; M1.replaceChildren(...(A() ? [face(agent)] : []), says) }
  followPick()
  T.placeholder = `Message ${A() ? who() : 'Claude Code'}`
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
const VK = matchMedia('(pointer:coarse)').matches ? navigator.virtualKeyboard : null, RIDE = { duration: 300, easing: GLIDE }, spacer = el('div', { id: 'lift' }); let kbH = 0
// Now and then the browser makes the page smaller for the keyboard as well. The bar is then above it already and must not go up a second time.
// That stays so until this keyboard is gone, because the two reports come in any order.
let told = 0, shrunk = false
function keyboard(h, ride = RIDE) {
  told = Math.max(0, Math.round(h)); if (!told) shrunk = false; else if (vv && open0 - vv.height > 140) shrunk = true
  h = shrunk ? 0 : told; if (h === kbH || leaving && h) return; kbH = h
  const z = document.documentElement.currentCSSZoom || 1, s = $('scroll'), f = document.querySelector('footer'), k = h / z, pad = M.full() && $('tabs').offsetHeight ? $('tabs').offsetHeight + 4 : parseFloat(getComputedStyle(f).paddingBottom) || 0, up = h ? Math.max(0, k - pad + 8) : 0
  document.body.classList.toggle('vk', h > 0); for (const n of [f, $('shade'), $('down')]) n.style.transform = up ? `translate3d(0,${-up}px,0)` : ''
  for (const n of ['dock', 'sheet', 'set', 'cards']) $(n).style.setProperty('--kb', k + 'px'); $('termv').style.bottom = h ? k + 8 + 'px' : ''
  const at = s.scrollTop, end = stick; s.append(spacer); spacer.style.height = up + 'px'; if (end) { s.scrollTop = s.scrollHeight; const d = s.scrollTop - at; if (d && !still()) $('log').animate([{ transform: `translate3d(0,${d}px,0)` }, { transform: 'none' }], ride) }
}
// A panel opened with the keyboard up. The keyboard is sent away first, and the panel starts from where the bar is now. While the keyboard slides out,
// its own reports are not followed: the bar is already on its way to the right place.
let leaving = 0, waiting = null
function afterKeys(f) {
  const small = document.body.classList.contains('kb'); if (!kbH && !small) return f(); if (waiting) return
  const y = $('box').getBoundingClientRect().bottom, away = () => { clearTimeout(leaving); leaving = setTimeout(() => { leaving = 0; if (VK) keyboard(VK.boundingRect.height); if (vv) fit() }, 700) }
  document.activeElement?.blur()
  if (kbH) { away(); lead = () => { if (open0) high(open0); keyboard(0, FLOW) }; f(); lead = null; return }
  if (innerHeight - vv.height > 140) { away(); lead = () => high(open0 || tall); f(); lead = null; return }          // iOS: the page was never made smaller
  // The browser makes the page larger again, a moment later. That is when it starts.
  const t = setTimeout(() => waiting?.(), 350); waiting = () => { clearTimeout(t); waiting = null; wasAt = y; f(); wasAt = null }
}
document.addEventListener('focusin', e => { if (leaving && /TEXTAREA|INPUT/.test(e.target.tagName)) { clearTimeout(leaving); leaving = 0 } })
if (VK) { VK.overlaysContent = true; VK.addEventListener('geometrychange', () => keyboard(VK.boundingRect.height)) }
// Elsewhere the page is made smaller by the browser; follow it once per frame, and only when it really changed.
let tall = 0, vh = 0, fitAf = 0, open0 = 0          // open0: the height just before the keyboard came, which is where it goes back to
const high = h => { vh = h; document.body.classList.remove('kb'); document.documentElement.style.setProperty('--vh', h + 'px'); scrollTo(0, 0) }
// Some browsers put their own toolbar away while the keyboard is up, and bring it back later. The bar follows that too, softly when a panel is open.
const fit = () => {
  fitAf = 0; if (vv.scale > 1.01) return; const h = Math.round(vv.height), d = h - vh; if (leaving) return
  if (vh && d && panel === 'bar' && !waiting && Math.abs(d) < 140 && !still()) $('box').animate([{ translate: `0 ${-d / ($('box').currentCSSZoom || 1)}px` }, { translate: '0 0' }], { ...FLOW, fill: 'none', composite: 'add' })
  tall = Math.max(tall, h); document.body.classList.toggle('kb', matchMedia('(pointer:coarse)').matches && h < tall - 140 && /TEXTAREA|INPUT|IFRAME/.test(document.activeElement?.tagName)); if (!open0 || !told && !/TEXTAREA|INPUT|IFRAME/.test(document.activeElement?.tagName)) open0 = h
  if (h === vh) return; vh = h; document.documentElement.style.setProperty('--vh', h + 'px'); scrollTo(0, 0)
  if (told && kbH && !shrunk && open0 - h > 140) { const f = document.querySelector('footer'); f.classList.add('snap'); keyboard(told); f.getBoundingClientRect(); f.classList.remove('snap') }
  if (stick) bottom(); if (!document.body.classList.contains('kb')) waiting?.()
}
if (vv) { vv.addEventListener('resize', () => { fitAf ||= requestAnimationFrame(fit) }); fit() }

// What Claude Code has of its own, for its page among the agents.
const CLAUDE = [['Account', 'user-circle', () => usageSheet()], ['Connectors', 'plugs-connected', null], ['Memory', 'notebook', () => memorySheet()], ['Rules', 'shield-check', () => rulesSheet()], ['Reply style', 'pen-nib', () => styleSheet()]].map(([n, pic, f]) => [n, pic, f ? () => { close(); f() } : () => goPage('connectors', setDepth === 1 ? 1 : 0)])
const AG = agentPages({ curve: GLIDE, thick, clock, tint: petTint, buzz, open: (a, what) => inTerm({ id: a }, what), here: everyone, now: () => agent, use: k => { close(); useAgent(k, true) }, stats: k => { close(); M.openStats(k) }, claude: CLAUDE, limits: () => (store.get('usage', null)?.limits || []).filter(l => (l.agent || 'claude') === 'claude'),
  missing: () => missing.map(a => ({ ...a, gone: true, state: agentState({ ...a, gone: true }) })), need: a => { close(); needs(a) }, ph, icon, copyText, still, face, el, btn, h3, req, toast, ago })
M = more({ curve: GLIDE, label, agent: () => agent, job: jobOf, projectOf: s => ({ name: s.project ? called(s) : 'Other chats', wear: b => { if (s.project) wear(b, tint(s.project, s.look)) } }), face, tint: petTint, order, onIt: LOOK.onIt, agentName, shape, hold, buzz, $, el, btn, icon, store, req, toast, toastDo, sheet, done, close, toggle, h3, card, line, segment, bar, clock, short, base, sizeOf, still, side, fill, openChat, newChat, openFiles, showFiles, settings, here, paint: () => paint(), mention: mention1,
  cwd: () => cwd, list: () => list, usage: () => homeUsage(true), keyboard: h => keyboard(h), online: async () => { for (let i = 0; i < 100 && !up; i++) await new Promise(r => setTimeout(r, 100)); return up }, filesOn: () => filesOn, filesAt: () => filesAt, filesBack: () => filesBack(), reloadFiles: () => filesOn || filesPos() === 'popup' && $('sheet').open ? filesSheet(filesAt, 'again') : 0, earlyFiles: () => { if (!filesOn && M.full()) filesSheet(cwd, 'early') } })
addEventListener('orientationchange', () => { tall = open0 = 0 })
// The chat runs on behind the header, so the header and the shade below it are one.
{ const h = document.querySelector('main>header'), n = $('net'), f = () => document.documentElement.style.setProperty('--head', h.offsetHeight + (n.hidden ? 0 : n.offsetHeight) + 'px'), o = new ResizeObserver(() => { f(); if (stick) bottom(); pin(); fitHome() }); o.observe(h); o.observe(n); f() }
// A suggestion, running tasks or a question above the message bar: the chat makes room at once and glides up, so nothing lies on the buttons under a reply.
{ const seen = new ResizeObserver(() => { const s = $('scroll'), at = s.scrollTop; foot(); const d = s.scrollTop - at; if (d > 0 && stick && begun && id && !still()) for (const n of ['log', 'live', 'work']) $(n).animate([{ transform: `translate3d(0,${d}px,0)` }, { transform: 'none' }], RIDE) }); for (const n of ['cards', 'jobs', 'sug', 'chips', 'pics']) seen.observe($(n)) }
document.querySelector('footer').addEventListener('transitionend', e => { if (e.target.tagName === 'FOOTER') foot() })
hello(); paint(); slim(); begun = true; foot(); bell()
$('log').addEventListener('click', e => { const a = e.target.closest('.md code'); if (a && !a.closest('pre') && /^[~.\w/-]*[\w-]+\.\w{1,8}(:\d+)?$/.test(a.textContent) && !getSelection().toString()) fileSheet(a.textContent.replace(/:\d+$/, ''), true) })
const h = location.hash.slice(1); if (h) openChat(h, false); else { T.value = store.get('draft.new', ''); grow(); paint() }
connect()
if (wide.matches && filesPos() !== 'popup' && store.get('filesOpen', false)) { const go = setInterval(() => { if (up) { clearInterval(go); openFiles() } }, 100) }
// Show the page once its fonts, its background and the chats are there.
{ const wait = (f, ms) => new Promise(y => { const t0 = performance.now(), g = () => f() || performance.now() - t0 > ms ? y() : setTimeout(g, 30); g() }), pic = () => document.querySelector('#bg .img')?.style.backgroundImage.match(/url\("(.+)"\)/)?.[1], D = document.documentElement.dataset
  const paper = async () => { if ((store.get('bg', {}).kind) !== 'image' || !('pic' in D) && D.style !== 'r1ytm') return; await wait(pic, 900); const u = pic(); if (u) { const i = new Image(); i.src = u; await i.decode().catch(() => {}) } }
  Promise.all([document.fonts.ready, paper(), wait(() => up && list.length, 700)]).then(() => requestAnimationFrame(() => requestAnimationFrame(() => showPage()))) }
window.pocketStarted = true; try { sessionStorage.removeItem('pocket.repair') } catch {}
