import { Terminal } from './xterm.js'
import { FitAddon } from './xterm-fit.js'

// One terminal, in a frame of Pocket's page. The program runs in the service; this only draws it and sends keys.
const $ = id => document.getElementById(id), up = parent !== window ? parent : null, root = document.documentElement
const touch = matchMedia('(pointer:coarse)').matches
let solid = '#1b1b1a', ws, id = '', live = false, over = false, tries = 0, rtt = 0, ctrl = false, alt = false

// The terminal reads plain colours only.
const cv = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })
const hex = c => { cv.clearRect(0, 0, 1, 1); cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); const d = cv.getImageData(0, 0, 1, 1).data; return '#' + [...d].slice(0, 3).map(x => x.toString(16).padStart(2, '0')).join('') }
const colours = () => {
  const s = up ? getComputedStyle(up.document.documentElement) : null, v = (k, d, raw) => { if (!s) return d; const e = up.document.createElement('i'); e.style.color = `var(${k})`; up.document.body.append(e); const c = getComputedStyle(e).color; e.remove(); return raw ? c : hex(c) || d }
  const r1 = up?.document.documentElement.dataset.style === 'r1ytm', glass = r1 || !!up && 'glass' in up.document.documentElement.dataset, light = up?.document.documentElement.dataset.theme === 'light', o = { bg: v(r1 ? '--base' : '--bg', '#1b1b1a'), ink: v('--ink', '#eee'), dim: v('--dim', '#999'), line: v('--line', '#444'), card: glass ? `color-mix(in srgb,${v('--ink', '#eee', true)} 10%,transparent)` : v(up?.document.documentElement.dataset.style === 'app' ? '--side' : '--card', '#2a2a28'), acc: v('--acc', '#d97a55'), on: v('--on', '#111') }
  for (const k in o) root.style.setProperty('--' + k, o[k])
  document.body.classList.toggle('glass', glass); solid = o.bg
  root.style.setProperty('--mono', (s?.getPropertyValue('--mono').trim() || 'monospace'))
  const p = light ? { black: '#2b2b2b', red: '#b3261e', green: '#256b34', yellow: '#80590a', blue: '#1d56a8', magenta: '#83358e', cyan: '#0c6a72', white: '#5a5a5a', brightBlack: '#6b6b6b', brightRed: '#c4362d', brightGreen: '#2f7d40', brightYellow: '#8d640f', brightBlue: '#2a66bf', brightMagenta: '#96449f', brightCyan: '#137a83', brightWhite: '#333' }
    : { black: '#3a3a3a', red: '#ff8a80', green: '#9ad68b', yellow: '#f0c674', blue: '#8ab4f8', magenta: '#d7a6f5', cyan: '#7fd6d6', white: '#d6d6d6', brightBlack: '#8a8a8a', brightRed: '#ffab9f', brightGreen: '#b5e8a8', brightYellow: '#ffdc94', brightBlue: '#aecbfa', brightMagenta: '#e6c3fb', brightCyan: '#a3e8e8', brightWhite: '#fff' }
  return { background: glass ? o.bg + '00' : o.bg, foreground: o.ink, cursor: o.ink, cursorAccent: o.bg, selectionBackground: light ? '#9bbcf080' : '#5a78a880', ...p }
}
const size = () => Math.round(13 * (parseFloat(up && getComputedStyle(up.document.documentElement).getPropertyValue('--cz')) || 1))
const theme = colours(), font = () => `Jet,${getComputedStyle(root).getPropertyValue('--mono') || 'monospace'}`
const term = new Terminal({ fontFamily: font(), fontSize: size(), lineHeight: 1.2, cursorBlink: false, theme, scrollback: 5000, allowProposedApi: true, allowTransparency: true, minimumContrastRatio: light() ? 4.5 : 1 })
function light() { return up?.document.documentElement.dataset.theme === 'light' }
const fit = new FitAddon(); term.loadAddon(fit); term.open($('t'))
const refit = () => { if (!$('t').clientWidth || !$('t').clientHeight) return; try { fit.fit() } catch {} }
const send = m => { if (live && ws?.readyState === 1) { ws.send(JSON.stringify(m)); return true } }
term.onResize(({ cols, rows }) => { send({ size: [cols, rows] }); drop() })
let af = 0; new ResizeObserver(() => { cancelAnimationFrame(af); af = requestAnimationFrame(refit) }).observe($('t')); 
// The letters are measured again once the font is here: the same name alone changes nothing, and lines measured with a narrower font ran under the scrollbar.
document.fonts.load('13px Jet').then(() => { term.options.fontFamily = 'monospace'; term.options.fontFamily = font(); refit() }).catch(() => {})
up?.addEventListener('pocket-look', () => { term.options.theme = colours(); term.options.fontSize = size(); term.options.fontFamily = font(); refit() })

// ---------- typing ahead ----------
// Keys show at once, before the far machine answers, and are checked against what it really prints. After Enter or another control key it
// waits for one confirmed key first, so a password, which is never printed back, is never shown.
let ops = [], sure = false, at = null, timer = 0
const row = () => term.buffer.active.baseY + term.buffer.active.cursorY
const before = () => { const b = term.buffer.active; return b.getLine(row())?.translateToString(false, 0, b.cursorX) ?? '' }
const after = (s, k) => { for (const o of ops.slice(0, k)) s = o.c === '\x7f' ? s.slice(0, -1) : s + o.c; return s }
function drop() { ops = []; sure = false; at = null; draw() }
function guess(d) {
  if (/^[\x20-\x7e]+$/.test(d) || d === '\x7f') {
    if (!ops.length) at = { row: row(), text: before() }
    for (const c of d) ops.push({ c, t: performance.now() })
    if (after(at.text, ops.length).length >= term.cols - 1 || ops.length > 200) return drop()
    draw(); clearTimeout(timer); timer = setTimeout(late, Math.max(700, rtt * 4))
  } else drop()
}
function late() { if (ops.length && performance.now() - ops[0].t > Math.max(650, rtt * 3.5)) drop() }     // no echo: this program does not print keys
function check() {
  if (!ops.length) return
  if (row() !== at.row) return drop()
  const now = before(); let k = 0; while (k <= ops.length && after(at.text, k) !== now) k++
  if (k > ops.length) return
  if (k) { ops.splice(0, k); at = { row: row(), text: now }; sure = true }
  draw()
}
function draw() {
  const g = $('guess'); if (!ops.length || !sure || rtt < 25) { g.style.display = 'none'; return }
  const now = before(), want = after(at.text, ops.length); let p = 0; while (p < now.length && p < want.length && now[p] === want[p]) p++
  const scr = term.element.querySelector('.xterm-screen'), w = scr.clientWidth / term.cols, h = scr.clientHeight / term.rows, box = scr.getBoundingClientRect(), t = $('t').getBoundingClientRect()
  Object.assign(g.style, { display: 'block', left: box.left - t.left + p * w + 'px', top: box.top - t.top + term.buffer.active.cursorY * h + 'px', height: h + 'px', lineHeight: h + 'px', fontFamily: term.options.fontFamily, fontSize: term.options.fontSize + 'px', background: now.length > p || !document.body.classList.contains('glass') ? solid : 'none', color: term.options.theme.foreground, letterSpacing: '0px' })
  const tail = ' '.repeat(Math.max(0, now.length - want.length)); g.replaceChildren(want.slice(p), Object.assign(document.createElement('b'), { textContent: ' ' }), tail)
  const real = g.scrollWidth / (want.length - p + 1 + tail.length); if (real) g.style.letterSpacing = w - real + 'px'
}
window.pocketGuess = () => ({ shown: $('guess').style.display === 'block' ? $('guess').textContent : '', waiting: ops.length, sure, rtt })

function key(d) { if (ctrl && d.length === 1) { const c = d.toUpperCase().charCodeAt(0); if (c >= 63 && c <= 95) d = c === 63 ? '\x7f' : String.fromCharCode(c & 31) } if (alt) d = '\x1b' + d; if (ctrl || alt) { ctrl = alt = false; paintKeys() } if (performance.now() - beatAt > 4000) beat(); if (send({ k: d })) guess(d) }
term.onData(key)

// ---------- connection ----------
let opens = 0
function open(to) {
  if (to === id && !over && ws && ws.readyState < 2) return requestAnimationFrame(refit)          // already here and connected: nothing to do
  opens++
  id = to; over = false; tries = 0; term.reset(); drop(); ws?.close(); join()
}
function join() {
  const me = ws = new WebSocket(location.href.replace(/^http/, 'ws').replace(/term\.html.*$/, 'tty/' + id)); me.binaryType = 'arraybuffer'; let old = true
  me.onmessage = e => {
    if (me !== ws) return
    if (typeof e.data !== 'string') { term.write(new Uint8Array(e.data), old ? undefined : check); return }
    const m = JSON.parse(e.data)
    if (m.hello) { replay = true; term.reset(); drop() }
    if (m.ready) { term.write('', () => { old = replay = false; live = true; tries = 0; note(''); refit(); send({ size: [term.cols, term.rows] }); beat(); seen = 1; see(want1) }) }
    if (m.pong) { const r = performance.now() - m.pong; rtt = rtt ? rtt * .7 + r * .3 : r }
    if (m.over) { over = true; live = false; note(m.over); up?.postMessage({ term: 'over', id }, location.origin) }
  }
  me.onclose = () => { if (me !== ws || over) return; live = false; drop(); note('Reconnecting…'); setTimeout(() => { if (me === ws) join() }, Math.min(8000, 400 * 2 ** tries++)) }
}
const beat = () => { beatAt = performance.now(); send({ ping: beatAt }) }; let beatAt = 0          // the delay is measured while typing, when the radio is awake anyway
function note(t) { $('net').textContent = t; $('net').hidden = !t }
document.addEventListener('visibilitychange', () => { if (!document.hidden && !live && !over && id) { tries = 0 } })

// ---------- keys and the typing line for phones ----------
const T = $('say').querySelector('textarea'), app = c => term.modes.applicationCursorKeysMode ? '\x1bO' + c : '\x1b[' + c
const KEYS = [['esc', () => '\x1b'], ['tab', () => '\t'], ['ctrl'], ['alt'], ['↑', () => app('A')], ['↓', () => app('B')], ['←', () => app('D')], ['→', () => app('C')], ['^C', () => '\x03'], ['⇧tab', () => '\x1b[Z'], ['paste'], ['copy'], ['/', () => '/'], ['|', () => '|'], ['⌨']]
for (const [n, f] of KEYS) { const b = document.createElement('button'); b.textContent = n; b.dataset.k = n; b.onpointerdown = e => e.preventDefault()
  b.onclick = () => { if (n === 'ctrl') { ctrl = !ctrl; paintKeys() } else if (n === 'alt') { alt = !alt; paintKeys() } else if (n === 'paste') paste(); else if (n === 'copy') pickText(); else if (n === '⌨') mode(!document.body.classList.contains('line')); else key(f()) }
  b.setAttribute('aria-label', { '⌨': 'Switch between the typing line and direct keys', '^C': 'Interrupt', paste: 'Paste', copy: 'Copy text from the terminal' }[n] || n); $('keys').append(b) }
function paintKeys() { for (const b of $('keys').children) b.classList.toggle('on', b.dataset.k === 'ctrl' && ctrl || b.dataset.k === 'alt' && alt || b.dataset.k === '⌨' && !document.body.classList.contains('line')) }
function mode(line) { document.body.classList.toggle('line', line); try { localStorage.setItem('pocket.termLine', line) } catch {} paintKeys(); refit(); line ? T.focus() : term.focus() }
document.body.classList.toggle('touch', touch); let want = touch; try { want = JSON.parse(localStorage.getItem('pocket.termLine')) ?? touch } catch {} document.body.classList.toggle('line', want && touch); paintKeys()
const grow = () => { T.style.height = 'auto'; T.style.height = T.scrollHeight + 'px' }
T.oninput = () => { if ((ctrl || alt) && T.value) { const c = T.value.slice(-1); T.value = T.value.slice(0, -1); key(c) } grow() }
function submit() {
  const t = T.value; if (!live) return
  if (t) send({ k: t.includes('\n') && term.modes.bracketedPasteMode ? `\x1b[200~${t}\x1b[201~` : t.replaceAll('\n', '\r') })
  drop(); T.value = ''; grow(); setTimeout(() => send({ k: '\r' }), t ? 40 : 0); term.scrollToBottom()       // some programs take text and Enter in one go as a paste
}
T.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit() } else if (!T.value && ['ArrowUp', 'ArrowDown', 'Tab', 'Escape', 'Backspace'].includes(e.key)) { e.preventDefault(); key({ ArrowUp: app('A'), ArrowDown: app('B'), Tab: '\t', Escape: '\x1b', Backspace: '\x7f' }[e.key]) } }
$('say').querySelector('button').onpointerdown = e => e.preventDefault(); $('say').querySelector('button').onclick = submit
// ---------- copy and paste ----------
let said = 0; const say = t => { clearTimeout(said); note(t); said = setTimeout(() => { if (live) note('') }, 1600) }
// The browser gives the clipboard only to the frame in focus, and the keys do not take focus by themselves.
// Browsers may allow copying only straight after a tap or a key. Then a button does it.
async function copy(t) { try { await navigator.clipboard.writeText(t); $('offer').hidden = true; say('Copied') } catch { $('offer').hidden = false; $('offer').onclick = () => { $('offer').hidden = true; navigator.clipboard.writeText(t).then(() => say('Copied'), () => say('The browser did not allow copying')) } } }
async function paste() {
  window.focus(); let t; try { t = await navigator.clipboard.readText() } catch { return say('The browser did not allow pasting. Hold the typing line to paste') }
  if (!t) return say('Nothing to paste')
  if (document.body.classList.contains('line')) { T.setRangeText(t, T.selectionStart, T.selectionEnd, 'end'); grow(); T.focus() } else { term.paste(t); term.focus() }
}
// Ctrl+C copies when text is selected, otherwise it interrupts. Ctrl+V is left to the browser, whose paste the terminal takes.
term.attachCustomKeyEventHandler(e => {
  if (e.type !== 'keydown' || !(e.ctrlKey || e.metaKey) || e.altKey) return true
  if (e.code === 'KeyC' && (e.shiftKey || term.hasSelection())) { if (term.hasSelection()) { copy(term.getSelection()); term.clearSelection() } e.preventDefault(); return false }
  return e.code !== 'KeyV'
})
// Programs such as Claude Code and tmux copy with OSC 52. Text printed earlier and shown again does not copy again, and reading the clipboard is refused.
let replay = true
term.parser.registerOscHandler(52, d => {
  const b = d.slice(d.indexOf(';') + 1); if (replay || !b || b === '?' || b.length > 4 << 20) return true
  try { copy(new TextDecoder().decode(Uint8Array.from(atob(b), c => c.charCodeAt(0)))) } catch {} return true
})
// A finger cannot select in the terminal itself, so its text is shown as a page where the phone's own selection works.
const chosen = () => { const s = getSelection(); return $('ptext').contains(s.anchorNode) ? s.toString() : '' }
function pickText() {
  const b = term.buffer.active, from = Math.max(0, b.length - 3000), lines = []; let top = 0
  for (let y = from; y < b.length; y++) { const l = b.getLine(y), t = l.translateToString(!b.getLine(y + 1)?.isWrapped); if (y === b.viewportY) top = lines.length; if (l.isWrapped && lines.length) lines[lines.length - 1] += t; else lines.push(t) }
  while (lines.length && !lines.at(-1).trim()) lines.pop()
  const a = document.createElement('span'); $('ptext').replaceChildren(lines.slice(0, top).join('\n') + (top ? '\n' : ''), a, lines.slice(top).join('\n'))
  $('pick').hidden = false; document.activeElement?.blur(); a.scrollIntoView(); label()
}
const label = () => { $('pcopy').textContent = chosen() ? 'Copy' : 'Copy all' }, unpick = () => { $('pick').hidden = true; $('ptext').replaceChildren() }
document.addEventListener('selectionchange', () => { if (!$('pick').hidden) label() })
$('pcopy').onpointerdown = e => e.preventDefault(); $('pcopy').onclick = () => { const t = chosen() || $('ptext').textContent; window.focus(); copy(t); unpick() }; $('pshut').onclick = unpick
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('pick').hidden) { e.preventDefault(); unpick() } })
// Holding a finger on the text opens that page too.
let hold = 0, hx = 0, hy = 0
$('t').addEventListener('touchstart', e => { clearTimeout(hold); if (e.touches.length > 1) return; hx = e.touches[0].screenX; hy = e.touches[0].screenY; hold = setTimeout(() => { sw = null; pickText() }, 550) }, { passive: true, capture: true })
$('t').addEventListener('touchmove', e => { if (Math.hypot(e.touches[0].screenX - hx, e.touches[0].screenY - hy) > 10) clearTimeout(hold) }, { passive: true, capture: true })
for (const k of ['touchend', 'touchcancel']) $('t').addEventListener(k, () => clearTimeout(hold), { capture: true })
navigator.virtualKeyboard?.addEventListener('geometrychange', () => up?.postMessage({ term: 'kb', h: navigator.virtualKeyboard.boundingRect.height }, location.origin))
// A sideways swipe moves the carousel. The page itself moves under the finger, so places on the screen are used, not places in this page.
let sw = null; const tell = (on, dx = 0, v = 0) => up?.postMessage({ term: 'swipe', on, dx, v }, location.origin)
$('t').addEventListener('touchstart', e => { const t = e.touches[0]; sw = e.touches.length === 1 && !term.hasSelection() ? { x: t.screenX, y: t.screenY, l: t.screenX, t: e.timeStamp, v: 0 } : (sw?.on && tell('end'), null) }, { passive: true, capture: true })
$('t').addEventListener('touchmove', e => {
  if (!sw) return; const t = e.touches[0], dx = t.screenX - sw.x, dy = t.screenY - sw.y
  if (!sw.on) { if (Math.abs(dx) < 12 && Math.abs(dy) < 12) return; if (Math.abs(dx) < Math.abs(dy) * 1.4) { sw = null; return } sw.on = true; sw.x = t.screenX; tell('start') }
  const dt = e.timeStamp - sw.t; if (dt > 0) { sw.v = sw.v * .6 + (t.screenX - sw.l) / dt * .4; sw.l = t.screenX; sw.t = e.timeStamp }
  e.stopPropagation(); if (e.cancelable) e.preventDefault(); tell('move', t.screenX - sw.x)
}, { passive: false, capture: true })
for (const k of ['touchend', 'touchcancel']) $('t').addEventListener(k, e => { if (sw?.on) { e.stopPropagation(); const t = e.changedTouches[0]; tell('end', t.screenX - sw.x, k === 'touchend' && e.timeStamp - sw.t < 80 ? sw.v : 0) } sw = null }, { capture: true })
// Out of sight for a moment: nothing needs to be sent here. Seen again: at once.
let st = 0, seen = 1; const see = on => { clearTimeout(st); on = on && !document.hidden ? 1 : 0; const go = () => { if (seen !== on && send({ see: on })) seen = on }; on ? go() : st = setTimeout(go, 3000) }
let want1 = true; window.seeTerm = on => { want1 = on; see(on) }; document.addEventListener('visibilitychange', () => see(want1))
window.openTerm = open; window.termOpens = () => opens; window.focusTerm = () => { refit(); document.body.classList.contains('line') ? null : term.focus() }; window.typeTerm = t => key(t); window.term = term
up?.postMessage({ term: 'here' }, location.origin)
