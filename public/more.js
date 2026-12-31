// Terminal, stats, connectors, file actions, the tab bar and motion. app.js passes its helpers in as P.
import agentMap from './map.js'
export default function more(P) {
  const { shape, hold, $, el, btn, icon, store, req, toast, sheet, done, close, toggle, h3, card, line, segment, bar, clock, short, base, sizeOf, still } = P
  const I = { term: 'M5 7l5 5-5 5M12 18h7', stats: 'M5 20V11M12 20V4M19 20v-6', files: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z', chat: 'M12 4c4.7 0 8.5 3.2 8.5 7.2s-3.800 7.200-8.500 7.200c-1 0-2-.15-2.900-.42L4.500 20l1-3.600C4.200 15.100 3.500 13.300 3.500 11.200 3.500 7.200 7.300 4 12 4z', x: 'M6 6l12 12M18 6L6 18', plus: 'M12 5v14M5 12h14' }
  const ic = (d, label, f) => { const b = el('button', { className: 'ic', onclick: f }, icon(d)); b.setAttribute('aria-label', label); b.title = label; return b }
  const root = document.documentElement, phone = matchMedia('(max-width:999px)'), tap = () => P.buzz(10)

  // ---------- views: the chat, the terminal and stats share the main column ----------
  let view = 'chat'
  // On a phone Files and the terminal grow out of the message bar, and close back into it. Only what is shown of the panel changes, so it stays smooth.
  const full = () => root.classList.contains('mob') && phone.matches, foot = document.querySelector('footer'), cutAt = p => `inset(${p}px 0px 0px 0px round ${getComputedStyle($('box')).borderTopLeftRadius || '26px'})`, EASE = P.curve
  const barH = n => Math.min(n.offsetHeight, $('box').offsetHeight || 54)
  // Once loaded, the terminal keeps its size while it is out of sight, so showing it needs no new layout.
  const rest = () => { $('termv').hidden = view !== 'term' && !(full() && pages.size) }
  // Stats is many cards, a panel is one. Opening Stats splits the panel into the cards; leaving Stats for a panel joins them again.
  // At the start of a split the cards lie edge to edge and fill the panel exactly; then the gaps open.
  let split = null, shards = null, joint = null
  function tiles(rects, B) {
    const c = rects.map(r => ({ l: r.left, r: r.right, t: Math.max(r.top, B.top - 60), b: Math.min(r.bottom, B.bottom + 40) })), U = { l: Math.min(...c.map(x => x.l)), r: Math.max(...c.map(x => x.r)), t: Math.min(...c.map(x => x.t)), b: Math.max(...c.map(x => x.b)) }
    const X = v => B.left + (v - U.l) / (U.r - U.l) * B.width, Y = v => B.top + (v - U.t) / (U.b - U.t) * B.height
    return c.map((a, i) => { const right = Math.min(U.r, ...c.filter(x => x.l >= a.r - 1 && x.t < a.b && x.b > a.t).map(x => x.l)), low = Math.min(U.b, ...c.filter(x => x.t >= a.b - 1 && x.l < a.r && x.r > a.l).map(x => x.t)), f = rects[i], z = root.currentCSSZoom || 1
      return `translate3d(${(X(a.l) - f.left) / z}px,${(Y(a.t) - f.top) / z}px,0) scale(${(X(right) - X(a.l)) / f.width},${(Y(low) - Y(a.t)) / f.height})` })
  }
  const inView = () => [...$('statin').querySelectorAll('.stile,.hcard,h3,.hint')].map(n => ({ n, r: n.getBoundingClientRect(), card: n.matches('.stile,.hcard') })).filter(x => x.r.height && x.r.bottom > 90 && x.r.top < innerHeight - 60)
  const play = (l, n, f, o) => { const a = n.animate(f, { fill: 'both', ...o }); l.push(a); return a }
  function splitTo({ n, end }) {
    const S = $('statv'), all = inView(), cards = all.filter(x => x.card), l = []; S.classList.remove('come'); $('scroll').classList.remove('leave'); if (!cards.length) return panel(n, false)
    for (const a of S.getAnimations({ subtree: true })) if (a.animationName) try { a.finish() } catch {}
    const t = tiles(cards.map(x => x.r), n.getBoundingClientRect()); joint = () => { joint = null; for (const a of l) a.cancel(); for (const x of cards) { x.n.style.transformOrigin = ''; if (!x.n.getAttribute('style')) x.n.removeAttribute('style') } end() }
    play(l, n, [{ opacity: 1 }, { opacity: 0 }], { duration: 150 }); for (const k of n.children) play(l, k, [{ opacity: 1 }, { opacity: 0 }], { duration: 90 })
    cards.forEach((x, i) => { x.n.style.transformOrigin = '0 0'; play(l, x.n, [{ transform: t[i], opacity: 0 }, { opacity: 1, offset: .2 }, { transform: 'none', opacity: 1 }], { duration: 390, easing: EASE }); for (const k of x.n.children) play(l, k, [{ opacity: 0 }, { opacity: 0, offset: .3 }, { opacity: 1 }], { duration: 390 }) })
    for (const x of all) if (!x.card) play(l, x.n, [{ opacity: 0 }, { opacity: 0, offset: .4 }, { opacity: 1 }], { duration: 390 })
    play(l, n, [{ outlineColor: 'transparent' }, { outlineColor: 'transparent' }], { duration: 260 }).onfinish = () => joint?.()
  }
  // The same thing the other way round, with the same cards. The chat stays hidden until the panel covers it.
  function joinTo(n, end) {
    const S = $('statv'), all = shards, cards = all.filter(x => x.card), l = [], T = { duration: 370 }; shards = null; document.body.classList.add('joining')
    const t = tiles(cards.map(x => x.r), n.getBoundingClientRect())
    joint = () => { joint = null; for (const a of l) a.cancel(); for (const x of cards) { x.n.style.transformOrigin = ''; if (!x.n.getAttribute('style')) x.n.removeAttribute('style') } S.classList.remove('join'); S.hidden = view !== 'stats'; document.body.classList.remove('joining'); end() }
    cards.forEach((x, i) => { x.n.style.transformOrigin = '0 0'; play(l, x.n, [{ transform: 'none' }, { transform: t[i] }], { duration: 260, easing: EASE }); play(l, x.n, [{ opacity: 1 }, { opacity: 1, offset: .7 }, { opacity: 0 }], T); for (const k of x.n.children) play(l, k, [{ opacity: 1 }, { opacity: 0, offset: .3 }, { opacity: 0 }], T) })
    for (const x of all) if (!x.card) play(l, x.n, [{ opacity: 1 }, { opacity: 0 }], { duration: 120 })
    play(l, n, [{ opacity: 0 }, { opacity: 0, offset: .5 }, { opacity: 1, offset: .8 }, { opacity: 1 }], T); for (const k of n.children) play(l, k, [{ opacity: 0 }, { opacity: 0, offset: .6 }, { opacity: 1 }], T)
    play(l, n, [{ outlineColor: 'transparent' }, { outlineColor: 'transparent' }], { duration: 380 }).onfinish = () => joint?.()
  }
  function panel(n, open, from) {
    joint?.()
    const kid = [...n.children], other = [$('files'), $('termv')].find(x => x !== n && x.classList.contains('closing')), end = () => { n.classList.remove('closing'); n.style.clipPath = ''; for (const k of kid) k.style.opacity = ''; rest(); document.body.classList.toggle('grown', P.filesOn() || view === 'term') }
    for (const a of n.anims || []) a.cancel(); n.anims = []; $('files').classList.remove('bare'); if (n.id === 'termv' && open) n.hidden = false; n.classList.toggle('closing', !open)
    if (open && n.id === 'files' && !$('ftools').children.length) F.pills(P.filesAt() || P.cwd()); if (open && n.id === 'termv' && !$('tstrip').children.length) strip()
    document.body.classList.toggle('capped', open); if (open) $('ptools').dataset.on = n.id; tops(); if (open) document.body.classList.add('grown'); if (still()) return end()
    if (split && !open) { split.n = n; split.end = end; return } if (open && shards?.some(x => x.card)) return joinTo(n, end)
    const shut = cutAt(n.offsetHeight - (noBar ? 0 : barH(n))), run = (x, f, o) => { const a = x.animate(f, o); n.anims.push(a); return a }
    // Files and the terminal lie in the same place: the glass stays, only what is on it changes.
    if (open && other) {
      const top = $('files'), way = n.id === 'termv' ? 1 : -1; for (const a of other.anims || []) a.cancel(); other.anims = []; top.classList.add('bare')
      for (const k of other.children) other.anims.push(k.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translate3d(${-14 * way}px,0,0)` }], { duration: 130, easing: 'ease-in', fill: 'forwards' }))
      let last; for (const k of kid) last = run(k, [{ opacity: 0, transform: `translate3d(${22 * way}px,0,0)` }, { opacity: 1, transform: 'none' }], { duration: 250, delay: 70, easing: EASE, fill: 'both' })
      last.onfinish = () => { top.classList.remove('bare'); for (const a of [...n.anims, ...other.anims]) a.cancel(); other.classList.remove('closing'); rest(); end() }; return
    }
    run(n, [{ clipPath: from || (open ? shut : cutAt(0)) }, { clipPath: open ? cutAt(0) : shut }], { duration: open ? 340 : 280, easing: EASE, fill: 'forwards' }).onfinish = () => { for (const a of n.anims) a.cancel(); end(); if (!open && !document.body.classList.contains('grown')) for (const k of $('box').children) k.animate([{ opacity: 0 }, { opacity: 1 }], 160) }
    for (const k of kid) run(k, open ? [{ opacity: 0 }, { opacity: 0, offset: .22 }, { opacity: 1 }] : [{ opacity: k.style.opacity || 1 }, { opacity: 0, offset: .55 }, { opacity: 0 }], { duration: open ? 340 : 280, fill: 'forwards' })
  }
  // ---------- the buttons at the top turn into one another ----------
  // Header, Files and the terminal each have their own row there. Every button of the new row starts as the nearest one of the old row and grows
  // into its place while the old one moves along and fades, so two buttons split into four, and four join into two.
  const rowOf = k => (k === 'files' ? [...$('ftools').children] : k === 'term' ? [...pills().filter(seen1), ...$('tstrip').querySelectorAll(':scope>.ic')] : [$('menu'), $('new').parentNode]).filter(n => n.offsetWidth)
  const seen1 = n => { const a = n.getBoundingClientRect(), b = n.parentNode.getBoundingClientRect(); return a.right > b.left + 20 && a.left < b.right - 20 }
  const rowNow = () => full() && P.filesOn() ? 'files' : full() && view === 'term' ? 'term' : 'chat'
  let row = 'chat', rowSoon = false, rowAnims = [], snapT = 0
  function tops() {
    if (rowSoon) return; rowSoon = true
    queueMicrotask(() => {
      rowSoon = false; const to = rowNow(); if (to === row) return; const a = rowOf(row), b = rowOf(to); row = to
      const seen = new Map([...a, ...b].map(n => [n, n.getBoundingClientRect()])), z = root.currentCSSZoom || 1; for (const f of rowAnims) f.stop(); rowAnims = []; $('tstrip').classList.add('moving'); clearTimeout(snapT); snapT = setTimeout(() => $('tstrip').classList.remove('moving'), 380)
      if (still() || !a.length || !b.length) return
      const base = new Map([...a, ...b].map(n => [n, n.getBoundingClientRect()])), as = (n, r) => { const h = base.get(n); return `translate(${(r.left - h.left) / z}px,${(r.top - h.top) / z}px) scale(${r.width / h.width},${r.height / h.height})` }
      const near = (i, n, k) => n < 2 ? (k > 1 ? k - 1 : 0) : Math.round(i * (k - 1) / (n - 1)), T = { duration: 350, easing: EASE, fill: 'both' }
      const move = (n, frames, show) => { n.style.transformOrigin = '0 0'; n.style.visibility = 'visible'; if (!show) n.style.pointerEvents = 'none'; const x = [n.animate(frames, T), ...[...n.children].map(c => c.animate(show ? [{ opacity: 0 }, { opacity: 0, offset: .3 }, { opacity: 1, offset: .85 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0, offset: .3 }, { opacity: 0 }], { duration: 350, fill: 'both' }))], stop = () => { for (const y of x) y.cancel(); n.style.transformOrigin = n.style.visibility = n.style.pointerEvents = '' }; x[0].onfinish = stop; rowAnims.push({ stop }) }
      b.forEach((n, i) => move(n, [{ transform: as(n, seen.get(a[near(i, b.length, a.length)])), opacity: 0 }, { opacity: 1, offset: .22 }, { transform: 'none', opacity: 1 }], true))
      a.forEach((n, i) => move(n, [{ transform: as(n, seen.get(n)), opacity: 1 }, { opacity: 1, offset: .12 }, { opacity: 0, offset: .5 }, { transform: as(n, base.get(b[near(i, a.length, b.length)])), opacity: 0 }], false))
    })
  }
  // Stats has no message bar, so from and to Stats a panel comes out of the tab bar instead.
  let noBar = false; const bare = () => { noBar = true; queueMicrotask(() => { noBar = false; shards = null }) }
  const under = v => v === 'term' && full() ? 'chat' : v
  function show(v) {
    if (v === view) return; joint?.(); if (view === 'stats' && full() && !still() && (v === 'term' || toFiles)) shards = inView()
    if (view === 'stats' || v === 'stats') bare(); const old = view, a = under(old), b = under(v), id = { term: 'termv', stats: 'statv', map: 'mapv', chat: 'scroll' }
    view = v; document.body.dataset.view = v; if (pages.size) lay()
    v === 'stats' || v === 'map' ? $('scroll').setAttribute('aria-hidden', 'true') : $('scroll').removeAttribute('aria-hidden')
    if (a !== b) {
      const from = [$(id[a])].concat(a === 'chat' ? foot : []); for (const x of document.querySelectorAll('.leave')) x.classList.remove('leave')
      if (!still()) for (const x of from) { x.classList.remove('come'); if (x.id === 'statv' && shards?.some(c => c.card)) { x.classList.add('join'); continue } x.classList.add('leave'); clearTimeout(x.t); x.t = setTimeout(() => { x.classList.remove('leave'); if (x.classList.contains('view') && view !== x.dataset.v) x.hidden = true }, 190) }
    }
    for (const [n, k] of [['termv', 'term'], ['statv', 'stats'], ['mapv', 'map']]) { $(n).dataset.v = k; if (v === k) $(n).hidden = false; else if (!$(n).matches('.leave,.join') && !(k === 'term' && old === 'term' && full())) k === 'term' ? rest() : $(n).hidden = true }
    if (a !== b) for (const x of b === 'chat' ? [$('scroll'), foot] : [$(id[b])]) { x.classList.remove('come', 'leave'); void x.offsetWidth; x.classList.add('come') }
    seat(); if (full()) { if (v === 'term') panel($('termv'), true); else if (old === 'term') { panel($('termv'), false, pulled); pulled = null } }
    if (v !== 'stats') clearInterval(tick); if (old === 'map') map.close(); shadeTop(); P.paint(); tabs()
  }
  // The row of names has one place on phones and one on a wide screen. It is moved only when that changes, because moving it sends it back to its start.
  const seat = () => { const p = full() ? $('ptools') : $('termv'); if ($('tstrip').parentNode !== p) p.prepend($('tstrip')); if (reel() && at(cur) >= 0) roll(false) }
  let pulled = null, fromF = null, toFiles = false
  for (const f of [phone]) f.addEventListener('change', () => { rest(); seat() }); addEventListener('pocket-look', () => rest())
  const chat = () => { if (P.filesOn()) P.showFiles(false); show('chat') }

  // ---------- terminals: a carousel ----------
  // Every open terminal has its own page, and the pages lie side by side. `pos` is where the carousel stands: 0 is the first terminal, 1.5 is
  // halfway between the second and the third. The names at the top and the pages below always move together.
  const pages = new Map(), track = el('div', { className: 'tpages' }), gone = new Set(), names = new Map(), LIVE = 5; let cur = null, terms = [], pos = 0, finger = 0, popping = false
  $('termv').append(track)
  const pills = () => [...$('tstrip').querySelectorAll('.tt>span')], reel = () => $('tstrip').querySelector('.tt'), at = id => terms.findIndex(t => t.id === id)
  addEventListener('message', e => {
    if (e.origin !== location.origin || !e.data?.term) return; const pg = [...pages.values()].find(p => p.f.contentWindow === e.source), d = e.data; if (!pg) return
    if (d.term === 'kb') { if (pg.id === cur) P.keyboard(+d.h || 0) }
    else if (d.term === 'here') { pg.ready = true; pg.f.contentWindow.openTerm(pg.id); pg.f.classList.add('in'); if (pg.id === cur && view === 'term' && !phone.matches) pg.f.contentWindow.focusTerm() }
    else if (d.term === 'over') setTimeout(() => leave(d.id), gone.has(d.id) ? 0 : 900)
    else if (d.term === 'swipe') swipe(d)
  })
  async function listTerms() { try { terms = (await req('terms', {})).filter(t => !gone.has(t.id)); for (const t of terms) { if (!names.has(t.id)) { const used = new Set(terms.filter(x => x !== t).map(x => names.get(x.id))); let n = 1, s = t.title; while (used.has(s)) s = `${t.title} ${++n}`; names.set(t.id, s) } t.title = names.get(t.id) } } catch {} strip(); return terms }
  function strip() {
    P.fill($('tstrip'), [el('div', { className: 'tt' + (terms.length > 1 ? ' many' : '') }, ...terms.map(t => { const b = el('button', { className: 'tterm', onclick: e => { e.stopPropagation(); if (t.id !== cur) pick(t.id) } }, t.busy ? el('i') : null, el('span', { textContent: t.title })), x = ic(I.x, 'Close terminal ' + t.title, e => { e.stopPropagation(); shutTerm(t) }); return el('span', { className: t.id === cur ? 'on' : '', onclick: () => t.id !== cur && pick(t.id) }, b, x) })), ic(I.plus, 'New terminal', () => popTerm()), ic(I.x, 'Back to the chat', chat)])
    if (at(cur) >= 0 && !finger) pos = at(cur); lay()
  }
  // Where the row of names stands for each terminal: the name in the middle, or at the edge for the first and the last.
  const stops = () => { const r = reel(), l = pills(), z = l.at(-1), max = r && z ? Math.max(0, z.offsetLeft + z.offsetWidth - r.clientWidth) : 0; return l.map(p => Math.max(0, Math.min(max, p.offsetLeft + p.offsetWidth / 2 - r.clientWidth / 2))) }
  const lay = (soft = false) => { for (const p of pages.values()) { const i = at(p.id); p.f.style.transition = soft && !still() ? `transform .34s ${EASE},opacity .2s linear` : ''; if (i >= 0) p.f.style.transform = `translate3d(${(i - pos) * 100}%,0,0)`; p.f.inert = p.id !== cur; if (p.ready) p.f.contentWindow.seeTerm?.(view === 'term' && Math.abs(i - pos) < 1.5) }; const k = Math.round(pos); pills().forEach((p, i) => p.classList.toggle('on', i === k)) }
  const roll = (soft = true) => { const s = stops()[at(cur)]; if (s != null) reel().scrollTo({ left: s, behavior: soft && !still() ? 'smooth' : 'instant' }) }
  function mount(id) {
    let p = pages.get(id); if (p) { pages.delete(id); pages.set(id, p); return p }                       // the last used is last
    p = { id, ready: false, f: el('iframe', { src: 'term.html', title: 'Terminal' }) }; pages.set(id, p); p.f.inert = id !== cur; p.f.style.transform = `translate3d(${(at(id) - pos) * 100}%,0,0)`; track.append(p.f)
    for (const o of [...pages.values()]) if (pages.size > LIVE && o.id !== cur && Math.abs(at(o.id) - at(cur)) > 1) unmount(o.id)
    return p
  }
  const unmount = id => { pages.get(id)?.f.remove(); pages.delete(id) }
  let nt = 0; const beside = () => { clearTimeout(nt); nt = setTimeout(() => { if (finger || popping) return beside(); const i = at(cur); for (const t of [terms[i + 1], terms[i - 1]]) if (t && !pages.has(t.id)) { mount(t.id); return beside() } }, 700) }
  function pick(id, soft = true, glide = false) {
    const was = pages.get(cur); if (cur !== id && was?.ready && document.activeElement === was.f) was.f.contentWindow.document.activeElement?.blur()
    finger = 0; reel()?.classList.remove('held'); cur = id; store.set('termLast', id); mount(id); lay(); void track.offsetWidth; pos = Math.max(0, at(id)); lay(soft); roll(glide || soft && !!was); beside()
    const p = pages.get(id); if (p.ready && view === 'term' && !phone.matches) p.f.contentWindow.focusTerm()
  }
  // The names under the finger: the pages follow, and the name that comes to rest is the open terminal.
  let rt = 0, down = false; const rested = () => { clearTimeout(rt); if (finger !== 1 || down) return; finger = 0; const t = terms[Math.round(pos)]; if (t) pick(t.id) }
  $('tstrip').addEventListener('touchstart', e => { if (full() && terms.length > 1 && e.target.closest('.tt')) { down = true; const r = reel(); if (r.scrollWidth - r.clientWidth > 40) finger = 1 } }, { passive: true })
  for (const k of ['touchend', 'touchcancel']) $('tstrip').addEventListener(k, () => { down = false; clearTimeout(rt); rt = setTimeout(rested, 160) }, { passive: true })
  $('tstrip').addEventListener('scroll', () => {
    if (finger !== 1) return; const s = stops(), x = reel().scrollLeft; let i = 0; while (i < s.length - 2 && x > s[i + 1]) i++
    pos = i + Math.max(0, Math.min(1, (x - s[i]) / Math.max(1, s[i + 1] - s[i]))); lay(); clearTimeout(rt); rt = setTimeout(rested, 160)
  }, { passive: true, capture: true })
  $('tstrip').addEventListener('scrollend', rested, { capture: true })
  // A sideways swipe on the terminal itself: the names follow.
  // To the right on the first terminal there is no other one: then the chat list comes in.
  let from = 0, wide = 1, marks = [], sideP = 0
  function swipe(d) {
    if (d.on === 'start') { if (!full() || popping) return; finger = 4; from = at(cur); return }
    if (finger === 4) {
      if (d.on === 'end' || !d.dx) { if (d.on === 'end') finger = 0; return }
      if (d.dx > 0 && from <= 0) { finger = 3; document.body.classList.add('drag') } else if (terms.length < 2) { finger = 0; return } else startReel()
    }
    if (finger === 3) {
      if (d.on === 'end') { finger = 0; cancelAnimationFrame(af); af = 0; document.body.classList.remove('drag'); place(null); return P.side(Math.abs(d.v) > .35 ? d.v > 0 : sideP > .5) }
      sideP = Math.max(0, Math.min(1, d.dx / W())); af ||= requestAnimationFrame(() => { af = 0; if (finger === 3) place(sideP) }); return
    }
    function startReel() { finger = 2; wide = track.getBoundingClientRect().width || 1; marks = stops(); reel().classList.add('held') }
    if (finger !== 2) return; const n = terms.length - 1, x = from - d.dx / wide
    if (d.on === 'end') { const i = Math.max(0, Math.min(n, Math.abs(d.v) > .35 ? from - Math.sign(d.v) : Math.abs(x - from) > .28 ? (x < from ? Math.floor(x) : Math.ceil(x)) : from)); return pick(terms[i].id) }
    pos = x < 0 ? x * .25 : x > n ? n + (x - n) * .25 : x; lay(); const p = Math.max(0, Math.min(n, pos)), i = Math.min(n - 1, Math.floor(p)); reel().scrollLeft = marks[i] + (marks[i + 1] - marks[i]) * (p - i)
  }
  // A terminal that ended, or was closed: its neighbour slides in, then its place is taken away.
  async function leave(id) {
    const i = at(id); if (i < 0) return; const next = terms[i + 1] || terms[i - 1]; gone.add(id)
    if (!next) { cur = null; terms = []; if (view === 'term') chat(); setTimeout(() => { unmount(id); strip(); rest() }, 370); return }
    if (cur === id) pick(next.id); const p = pills()[i]
    if (p && !still() && view === 'term') { p.style.overflow = 'hidden'; p.style.minWidth = 0; await Promise.race([p.animate([{ flexBasis: p.offsetWidth + 'px', opacity: 1, marginRight: 0 }, { opacity: 0, offset: .5 }, { flexBasis: 0, opacity: 0, marginRight: `-${parseFloat(getComputedStyle(p.parentNode).gap) || 0}px` }], { duration: 250, easing: EASE, fill: 'forwards' }).finished.catch(() => {}), new Promise(r => setTimeout(r, 500))]); p.remove(); await new Promise(r => setTimeout(r, 130)) }
    terms = terms.filter(t => t.id !== id); unmount(id); strip(); roll(false); beside()
  }
  async function shutTerm(t) {
    const kill = () => { leave(t.id); req('termClose', { id: t.id }).catch(e => toast(e.message)) }
    if (t.busy) sheet('Close this terminal?', el('p', { textContent: 'Something is still running in it.' }), btn('sec danger', 'Close it', () => { close(); kill() }), btn('pri', 'Keep it', close)); else kill()
  }
  const NEW = () => ({ cols: 80, rows: 24, cwd: P.cwd() })
  async function newTerm(a = {}) { try { const t = await req('termOpen', { ...NEW(), ...a }); await listTerms(); show('term'); await settle(); pick(t.id, false) } catch (e) { toast(e.message) } }
  // The + button opens up into the new terminal's page.
  async function popTerm() {
    if (popping) return; if (view !== 'term' || still() || !pages.size) return newTerm(); popping = true; tap()
    const b = $('tstrip').querySelector('[aria-label="New terminal"]'), z = root.currentCSSZoom || 1, A = b.getBoundingClientRect(), B = (full() ? $('termv') : track).getBoundingClientRect()
    const U = { l: Math.min(A.left, B.left), t: Math.min(A.top, B.top), r: Math.max(A.right, B.right), b: Math.max(A.bottom, B.bottom) }, cut = (r, c) => `inset(${(r.top - U.t) / z}px ${(U.r - r.right) / z}px ${(U.b - r.bottom) / z}px ${(r.left - U.l) / z}px round ${c}px)`
    const g = el('div', { className: 'tghost' }); Object.assign(g.style, { left: U.l / z + 'px', top: U.t / z + 'px', width: (U.r - U.l) / z + 'px', height: (U.b - U.t) / z + 'px' }); document.body.append(g)
    b.firstElementChild?.animate([{ transform: 'none' }, { transform: 'rotate(90deg) scale(1.2)', offset: .4 }, { transform: 'rotate(90deg)' }], { duration: 340, easing: EASE })
    const hide = track.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150, fill: 'forwards' }), grown = g.animate([{ clipPath: cut(A, A.height / z / 2) }, { clipPath: cut(B, full() ? 28 : 16) }], { duration: 350, easing: EASE, fill: 'forwards' }).finished.catch(() => {}); g.animate([{ opacity: 1 }, { opacity: 1, offset: .45 }, { opacity: 0 }], { duration: 350, fill: 'forwards' })
    try {
      const t = await req('termOpen', NEW()); await listTerms(); const p = pills()[at(t.id)]; reel().scrollTo({ left: reel().scrollWidth, behavior: 'smooth' })
      p?.animate([{ transform: 'translate3d(40px,0,0) scale(.4)' }, { transform: 'none' }], { duration: 340, easing: EASE }); await grown; pick(t.id, false); roll()
    } catch (e) { toast(e.message); await grown }
    popping = false; hide.cancel(); track.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240 }); g.remove()
  }
  // The terminal's own page loads after the panel has grown, so loading does not make it stutter.
  const settle = () => new Promise(r => setTimeout(r, !pages.size && full() && !still() ? 440 : 0))
  async function openTerm() { P.side(false); close(); if (P.filesOn() && phone.matches) P.showFiles(false); show('term'); await settle(); if (!await P.online()) return toast('Not connected. Try again in a moment.'); await listTerms(); if (!terms.length) return newTerm(); pick(at(cur) >= 0 ? cur : terms.at(-1).id, false, true) }

  // ---------- stats ----------
  // `only`: the page shows one agent. `unit`: it counts in dollars or in tokens.
  let tick = 0, stat = null, mach = null, range = '30', barAt = null, only = null, unit = store.get('statUnit', 'usd')
  const usd = n => n >= 1000 ? `$${Math.round(n).toLocaleString('en')}` : n >= 100 ? `$${n.toFixed(0)}` : `$${n.toFixed(2)}`, tok = n => n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(n < 1e8 ? 1 : 0)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(Math.round(n))
  // A name to read: claude-opus-5-6 is Opus 5.6, gpt-6-luna is GPT-6 Luna, and a file is its name without the folder.
  const nice = m => {
    const b = m.split('/').pop(), x = b.match(/^claude-([a-z]+)-(\d+)(?:[-.](\d{1,2}))?(?:-|$)/), up = w => w[0].toUpperCase() + w.slice(1); if (x) return `${up(x[1])} ${x[2]}${x[3] ? '.' + x[3] : ''}`
    if (!m || /\.gguf$/i.test(b)) return b.replace(/\.gguf$/i, '') || 'Default'
    return b.replace(/[:-]free$/, '').replace(/^gpt-/i, 'GPT~').split(/[-_\s]+/).filter(Boolean).map(up).join(' ').replace('~', '-').replace(/^Deepseek/, 'DeepSeek')
  }
  // The mascot is the key to the colours here, so the one of Codex keeps the colour of its bars.
  const pet = a => P.face(a, 'still')
  const agentIs = k => k === 'claude' ? 'Claude' : stat?.names?.[k] || P.agentName(k)
  const used = () => Object.keys(stat.agents).filter(k => stat.agents[k].tokens || stat.agents[k].cost).sort((a, b) => P.order(a) - P.order(b) || a.localeCompare(b))
  // With more than five agents the four that did the most in 30 days keep a colour of their own. The others are one grey part in the bars and wait behind a tile in the top row.
  // It does not depend on the chosen period, so a colour does not come and go.
  const month = a => stat.models.reduce((n, m) => n + (m.agent === a ? m[inTok() ? 'tmonth' : 'month'] : 0), 0)
  const main = () => { const w = used(); if (only) return [only]; if (w.length < 6) return w; const top = [...w].sort((a, b) => month(b) - month(a)).slice(0, 4); return w.filter(a => top.includes(a)) }
  let tabsAll = false, agentsAll = false
  // Free and local models cost nothing, so an agent with only those is counted in tokens.
  const free = () => !!only && !stat.agents[only]?.cost, inTok = () => unit === 'tok' || free(), say = n => inTok() ? tok(n) : usd(n)
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  function openStats(k) { only = typeof k === 'string' ? k : null; barAt = null; bare(); const cut = full() && !still() && stat && (P.filesOn() || view === 'term') ? {} : null; split = cut; P.side(false); close(); if (P.filesOn() && phone.matches) P.showFiles(false); show('stats'); shadeTop(); drawStats(); split = null; if (cut?.n) splitTo(cut); clearInterval(tick); let n = 0; const go = () => { if (document.hidden || view !== 'stats') return; if (n++ % 6 === 0) { pull(); pullGit() } live() }; cut ? setTimeout(go, 420) : go(); tick = setInterval(go, 5000); P.usage() }
  const pull = async () => { try { stat = await req('stats', {}); drawStats() } catch (e) { if (!stat) $('statin').replaceChildren(el('p', { className: 'hint', textContent: e.message })) } }
  // ---------- git ----------
  let repos = null, allRepos = false; const pullGit = async () => { try { repos = await req('git', {}); drawGit() } catch {} }
  const KIND = f => f.s === '??' ? 'New' : f.s === 'UU' ? 'Conflict' : f.s.includes('D') ? 'Deleted' : f.s.includes('R') ? 'Renamed' : f.s.includes('A') ? 'Added' : 'Changed'
  const gitSays = r => r.error ? 'Could not be read' : [r.count ? `${r.count} changed` : '', r.ahead ? `${r.ahead} to push` : '', r.behind ? `${r.behind} to pull` : ''].filter(Boolean).join(' · ')
  // One shape for each count, here and in the rows: a cookie changed, a point up to push, a point down to pull.
  const GSH = { changed: 'cookie9', 'to push': 'pent', 'to pull': 'pentdn' }
  const mark = (t, n, cls = '') => n ? el('span', { className: 'gm ' + cls, title: `${n} ${t}`, ariaLabel: `${n} ${t}` }, shape(GSH[t], n > 999 ? '1k' : String(n))) : null
  function drawGit(more) {
    const box = $('sgit'); if (!box || !repos) return; if (!repos.length) return P.fill(box, [])
    // What waits for you first, then the clean ones, each by its last commit.
    const by = (a, b) => !gitSays(a) - !gitSays(b) || (b.at || 0) - (a.at || 0), l = [...repos].sort(by), all = k => repos.reduce((n, r) => n + (r[k] || 0), 0), few = allRepos || l.length < 7 ? l : l.slice(0, 5)
    const blob = (n, t, cls) => el('div', { className: `stile shp ${cls}` + (n ? ' lit' : '') }, el('small', { textContent: t }), shape(GSH[t], String(n)))
    P.fill(box, [h3('Git'), el('div', { className: 'gsum' }, el('div', { className: 'gc' + (all('count') ? ' lit' : '') }, shape('cookie12', [el('b', { textContent: all('count') }), el('small', { textContent: 'changed' })])), el('div', { className: 'gpair' }, blob(all('ahead'), 'to push', 'gp'), blob(all('behind'), 'to pull', 'gp'))),
      // One pipe cut in two: the name, and what waits there.
      ...few.map((r, i) => { const b = el('button', { className: 'gpipe' + (more && i > 4 ? ' in' : ''), onclick: () => gitSheet(r) }, el('span', { className: 'stile shp gl' }, el('span', { className: 'ht' }, el('b', { textContent: base(r.dir) }), el('small', { textContent: r.branch === '(detached)' ? 'No branch' : r.branch }))), el('span', { className: 'stile shp gr' }, ...(r.error ? ['Unreadable'] : gitSays(r) ? [mark('changed', r.count), mark('to push', r.ahead, 'up'), mark('to pull', r.behind, 'dn')].filter(Boolean) : [el('span', { className: 'gm', title: 'Clean', ariaLabel: 'Clean' }, shape('clover8', icon('M7 12.300l3.300 3.300L17 9'), 'ok'))]))); b.style.setProperty('--n', Math.min(12, i - 5)); return b }),
      l.length < 7 ? '' : allRepos ? el('button', { className: 'stile shp gmore', onclick: () => { allRepos = false; hold($('statv'), () => box.querySelector('.gmore'), drawGit) }, textContent: 'Show less' })
        : el('button', { className: 'stile shp gmore', onclick: () => { allRepos = true; drawGit(true) }, textContent: `Show ${l.length - 5} more` })])
  }
  function gitSheet(r) {
    const o = (n, t) => el('span', { className: 'go3' + (n ? ' lit' : '') }, shape(GSH[t], String(n)), el('small', { textContent: t })), f = r.files.map(f => el('div', { className: 'gf' }, shape({ N: 'sunny', A: 'sunny', D: 'gem', C: 'cookie6', R: 'oval' }[KIND(f)[0]] || 'cookie6', KIND(f)[0], 'k' + KIND(f)[0]), el('span', {}, el('b', { textContent: base(f.f.replace(/\/$/, '')) }), el('small', { textContent: [KIND(f), f.f.includes('/') ? f.f.replace(/\/?[^/]+\/?$/, '') : ''].filter(Boolean).join(' · ') }))))
    sheet(base(r.dir), el('p', { className: 'gwhere', textContent: [short(r.dir), r.branch === '(detached)' ? 'No branch' : r.branch].join(' · ') }), r.error ? el('p', { textContent: 'This repository could not be read.' }) : el('div', { className: 'gos' }, o(r.count, 'changed'), o(r.ahead, 'to push'), o(r.behind, 'to pull')),
      r.subject ? el('div', { className: 'gcommit' }, el('small', { textContent: `Last commit, ${new Date(r.at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` }), el('span', { textContent: r.subject })) : null,
      r.count ? el('div', { className: 'gfiles' }, ...f, r.count > f.length ? el('p', { className: 'hint', textContent: `and ${r.count - f.length} more` }) : '') : null,
      r.error ? null : el('p', { className: 'hint', textContent: r.upstream ? `Compared with ${r.upstream} as it was at the last fetch, pull or push.` : 'This branch is not linked to a remote one, so nothing is known about pushing.' }), btn('pri', 'Done', close))
  }
  const live = async () => { try { mach = await req('machine', {}); drawMachine() } catch {} }
  // Stats, Files and the terminal share one shade behind the header. It stays while you go from one to the other.
  const shadeTop = () => { const on = view === 'stats' || full() && (view === 'term' || P.filesOn()); $('sveil').classList.toggle('on', on); document.body.classList.toggle('shaded', on) }
  const tile = (n, v, s) => el('div', { className: 'stile' }, el('small', { textContent: n }), el('b', { textContent: v }), s ? el('small', { textContent: s }) : null)
  const name = (id, c) => P.list().find(s => s.id === id)?.title || c?.name || (c && c.agent !== 'claude' ? `${agentIs(c.agent)} in the terminal` : 'Another chat')
  // The last `n` days: what each agent (`by`) and each model (`m`) used on them.
  function days(n) {
    const out = [], d = new Date(stat.today + 'T12:00'), i = inTok() ? 1 : 0; d.setDate(d.getDate() - n + 1)
    for (let x = 0; x < n; x++, d.setDate(d.getDate() + 1)) { const k = iso(d), m = {}, by = {}; let v = 0; for (const [a, l] of Object.entries(stat.days[k] || {})) if (!only || a === only) for (const x in l) { m[x] = (m[x] || 0) + l[x][i]; by[a] = (by[a] || 0) + l[x][i]; v += l[x][i] } out.push({ k, m, by, v, d: new Date(d) }) } return out
  }
  const plus = (to, x) => { for (const k in x) to[k] = (to[k] || 0) + x[k]; return to }, span = () => { const first = Object.keys(stat.days).sort()[0] || stat.today; return range === 'all' ? Math.max(7, Math.round((new Date(stat.today + 'T12:00') - new Date(first + 'T12:00')) / 864e5) + 1) : +range }
  // The bars for the chosen period, with the agents on top of each other, always in the same order. Without a bar chosen the words say what the whole period cost; tap a bar for that day.
  // `to` draws it again from new numbers: the bars grow or shrink to them.
  function chart(grow) {
    const n = span(), step = n > 100 ? 7 : 1, few = main(), who = [...few, ...(!only && used().length > few.length ? ['*'] : [])], many = used().length > 1, paint = a => a === '*' ? 'color-mix(in srgb,var(--ink) 38%,var(--tb,var(--card)))' : P.tint(a), rest = by => Object.entries(by).reduce((n, [a, v]) => n + (few.includes(a) ? 0 : v), 0); let all, l, sum, most
    // More than a hundred days: a bar for each week, counted back from today.
    const load = () => { all = days(n); l = []; for (let e = n; e > 0; e -= step) { const w = all.slice(Math.max(0, e - step), e); l.unshift({ k: w[0].k, d: w[0].d, m: w.reduce((a, x) => plus(a, x.m), {}), by: w.reduce((a, x) => plus(a, x.by), {}), v: w.reduce((a, x) => a + x.v, 0) }) } for (const x of l) x.by['*'] = only ? 0 : rest(x.by); sum = all.reduce((a, x) => a + x.v, 0); most = all.reduce((a, x) => x.v > a.v ? x : a) }; load()
    const date = (d, o) => d.toLocaleDateString([], { day: 'numeric', month: 'short', ...o }), tip = el('div', { className: 'ctip' }), key = (a, v, few) => { const k = el('span', { className: 'ckey', title: agentIs(a) }, few ? el('i') : pet(a), (few ? agentIs(a) + ' ' : '') + say(v)); k.style.setProperty('--ag', P.tint(a)); return k }
    // Who did how much of one day: the three with the most, and the others together. With that many the cents are left out, so all of it fits on the line.
    const keys = x => { const l = Object.entries(x.by).filter(e => e[0] !== '*' && e[1] > x.v / 100).sort((a, b) => b[1] - a[1]), t = l.slice(0, 3), more = x.v - t.reduce((n, e) => n + e[1], 0), brief = v => !inTok() && v >= 1 ? '$' + Math.round(v).toLocaleString('en') : say(v), many = l.length > 3; return [...t.map(([a, v]) => { const k = key(a, v, l.length < 3); if (many) k.lastChild.textContent = brief(v); return k }), many ? el('span', { className: 'ckey ckrest', textContent: `others ${brief(more)}` }) : ''] }
    const bars = el('div', { className: 'cbars' + (many ? ' many' : '') + (grow ? ' grow' : '') }, ...l.map((x, i) => {
      const f = el('i', {}, ...who.map(a => { const u = el('u'); if (many) u.style.setProperty('--ag', paint(a)); return u })), b = el('button', { onclick: () => { barAt = barAt === l[i].k ? null : l[i].k; draw() }, onpointerenter: e => { if (e.pointerType === 'mouse') draw(l[i].k) } }, f); if (i === l.length - 1) b.className = 'now'; b.style.setProperty('--n', i / l.length); return b })); bars.onpointerleave = () => draw()
    const size = () => { const top = Math.max(...l.map(x => x.v)) || 1; l.forEach((x, i) => { const b = bars.children[i], f = b.firstChild, h = Math.max(x.v ? 2 : 0, x.v / top * 100), last = who.findLast(a => x.by[a] > 0); f.style.height = h + '%'; b.setAttribute('aria-label', `${date(x.d)}: ${say(x.v)}`)
      who.forEach((a, j) => { const u = f.children[j], v = x.by[a] || 0; u.style.flexGrow = x.v ? v / x.v : 0; u.className = a === last ? 'tp' : v && h > 7 ? 'mid' : '' }) }) }
    const draw = (k = barAt) => {
      const i = l.findIndex(x => x.k === k), x = l[i]; [...bars.children].forEach((b, n) => b.classList.toggle('on', n === i)); const top = o => Object.entries(o).filter(e => e[1] > 0).sort((a, b) => b[1] - a[1])
      tip.replaceChildren(el('b', { textContent: say(x ? x.v : sum) }), x ? ` ${step > 1 ? 'week from ' + date(x.d) : date(x.d, { weekday: 'short' })}` : range === 'all' ? ` since ${date(all[0].d)}` : ` in ${range} days`,
        el('small', {}, ...(!x ? [sum ? `${say(sum / all.length)} a day · most on ${date(most.d)}, ${say(most.v)}` : 'Nothing yet'] : many && !only ? keys(x) : [top(x.m).slice(0, 3).map(([m, v]) => `${nice(m)} ${say(v)}`).join(' · ')])))
    }
    const box = el('div', { className: 'chart' }, tip, bars, el('div', { className: 'cax' }, el('span', { textContent: date(all[0].d) }), el('span', { textContent: 'Today' })))
    size(); draw(); box.key = [range, stat.today, l.length, who].join(); box.to = () => { bars.classList.remove('grow'); load(); size(); draw() }; return box
  }
  // ---------- the shapes of Stats: the same ones as in Settings ----------
  const some$ = n => { const t = say(n); return t.length > 6 && !inTok() ? t.replace(/\.\d+$/, '') : t }
  // A row whose fill is the amount. Rows in a group are one block, cut into slices. `a` puts the mascot of an agent in it, and its colour.
  const slice = (name, sub, num, p, f, cls = '', a) => { const i = el('i', { className: 'sf' }); i.style.width = Math.max(0, Math.min(100, p)) + '%'; const b = el(f ? 'button' : 'div', { className: 'stile shp slc ' + cls, ...(f ? { onclick: f } : {}) }, i, a ? pet(a) : null, el('span', { className: 'ht' }, el('b', { textContent: name }), sub ? el('small', { textContent: sub }) : null), num ? el('b', { className: 'num', textContent: num }) : null); if (a) b.style.setProperty('--acc', P.tint(a)); return b }
  const group = (...l) => el('div', { className: 'sgroup' }, ...l)
  const ring = (p, big, small) => { const r = el('span', { className: 'sring' }, el('b', { textContent: big }), small ? el('small', { textContent: small }) : null); r.style.setProperty('--u', Math.min(100, p || 0)); return r }
  // The whole page for one agent, in its colour. The same tap again, or All, goes back to all of them.
  function pickAgent(k) {
    const to = k === only ? null : k; if (to === only) return; only = to; P.buzz(10); drawStats(); if (still()) return
    for (const n of [...$('suse').children].slice(1)) n.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: EASE })
  }
  // One block. The agents along the top; then today, and how it compares with a usual day; then the periods, each with its cost. The chosen one is drawn below.
  function costs() {
    const who = used(), top4 = ((o, l) => { only = null; l = main(); only = o; return l })(only), many = who.length > 1, big = el('b'), sub = el('small'), cup = el('span', { className: 'scup' }), fresh = !$('suse').querySelector('.chart')
    const tab = (k, n, pic) => { const b = el('button', { className: 'stile shp stab', title: n, onclick: () => pickAgent(k) }, pic); b.k = k; b.setAttribute('role', 'tab'); b.setAttribute('aria-label', n); if (k) b.style.setProperty('--ag', P.tint(k)); return b }
    const tabs = many ? el('div', { className: 'stabs' }) : null; tabs?.setAttribute('role', 'tablist')
    // On a phone six tiles fit. The last one stands for the agents that do not, or shows the one of them you chose; it opens the row into a grid.
    const lay = move => { const fold = phone.matches && who.length > 5, few = fold && !tabsAll ? top4 : who, hid = only && !few.includes(only) ? only : null, was = new Set([...tabs.children].map(b => b.k)), all = tab(null, 'All agents', 'All')
      const more = fold ? el('button', { className: 'stile shp stab smany' + (tabsAll ? ' up' : ''), onclick: () => { tabsAll = !tabsAll; P.buzz(10); lay(true) } }, tabsAll ? icon('M6 14.500l6-6 6 6') : hid ? pet(hid) : `+${who.length - few.length}`) : null
      if (more) { more.k = hid || '+'; if (hid) more.style.setProperty('--ag', P.tint(hid)); more.setAttribute('aria-label', tabsAll ? 'Fewer agents' : `${who.length - few.length} more agents`); more.setAttribute('aria-expanded', tabsAll) }
      const l = [all, ...few.map(k => tab(k, agentIs(k), pet(k))), more].filter(Boolean); tabs.classList.toggle('grid', fold); if (fold) l.at(-1).style.gridColumn = `span ${6 - (l.length - 1) % 6}`; if (fold && l.length > 6) l[5].classList.add('tr'); tabs.replaceChildren(...l); for (const b of l) b.setAttribute('aria-selected', b.k === only)
      if (move && !still()) for (const b of l) if (!was.has(b.k)) b.animate([{ opacity: 0, scale: .7 }, { opacity: 1, scale: 1 }], { duration: 260, easing: EASE }) }
    const pers = [['7', '7 days'], ['30', '30 days'], ['all', 'All time']].map(([k, n]) => { const b = el('button', { className: 'stile shp sper', onclick: () => { if (range === k) return; range = k; barAt = null; P.buzz(10); drawStats() } }, el('small', { textContent: n }), el('b')); b.k = k; return b }), hole = el('div', { className: 'stile shp sch' })
    const box = el('div', { className: 'stop2' + (many ? ' many' : '') }, tabs, el('div', { className: 'stile shp snow' }, el('div', { className: 'sbig' }, el('small', { textContent: 'Today' }), big, sub), cup), ...pers, hole), put = (n, t) => { if (n.textContent !== t) n.textContent = t }
    box.key = who.join() + phone.matches + inTok(); box.to = () => {
      const l = days(31), v = l.at(-1).v, i = inTok() ? 'thour' : 'hour', hour = Object.values(stat.chats).reduce((a, c) => a + (!only || c.agent === only ? c[i] : 0), 0), past = l.slice(0, -1).filter(x => x.v > 0), usual = past.reduce((a, x) => a + x.v, 0) / past.length, r = v / usual, sum = n => l.slice(-n).reduce((a, x) => a + x.v, 0)
      const whole = Object.entries(stat.agents).reduce((a, [k, x]) => a + (!only || k === only ? x[inTok() ? 'tokens' : 'cost'] : 0), 0), says = r < 2 ? Math.round(r * 100) + '%' : (r < 10 ? r.toFixed(1) : Math.round(r).toLocaleString('en')) + '×'
      put(big, say(v)); put(sub, hour ? `${say(hour)} in the last hour` : 'Nothing in the last hour')
      if (!(usual > 0)) cup.replaceChildren(); else if (cup.k !== says || !cup.firstChild) { const b = cup.querySelector('b'); if (b) b.textContent = says; else cup.replaceChildren(shape('cookie12', [el('b', { textContent: says }), el('small', {}, 'of a usual', el('br'), 'day')])) } cup.k = says
      for (const b of pers) { put(b.lastChild, some$({ 7: sum(7), 30: sum(30), all: whole }[b.k])); b.setAttribute('aria-pressed', range === b.k) }
      if (tabs && box.only !== only || !tabs?.children.length) tabs && lay(); box.only = only
      const c = hole.firstChild, first = Object.keys(stat.days).sort()[0]; if (c && box.for === range + stat.today + first + main()) c.to(); else hole.replaceChildren(chart(!!c || fresh)); box.for = range + stat.today + first + main()
    }; return box
  }
  // How full the plans are: a bar for each window, the shortest first. The agents lie in it as layers, the fullest at the back, so each one shows; their words go from the least full to the fullest too.
  function limits(k, about = store.get('usage', null)?.limits || []) {
    const of = x => x.agent || 'claude', long = x => ({ week: 7, month: 30 })[x.kind] ?? (x.kind?.[0] === 'h' ? x.kind.slice(1) / 24 : +x.kind?.slice(1) || 99), many = !k && new Set(about.map(of)).size > 1, sets = new Map()
    for (const x of about) if (!k || of(x) === k) sets.set(x.name, [...sets.get(x.name) || [], x])
    return [...sets.values()].sort((a, b) => long(a[0]) - long(b[0]) || !!a[0].of - !!b[0].of).map(l => {
      const back = [...l].sort((a, b) => b.percent - a.percent), w = back.map(x => Math.min(100, x.percent)); for (let i = w.length - 2; i >= 0; i--) if (w[i + 1]) w[i] = Math.max(w[i], w[i + 1] + 2.5); for (let i = 0, top = 100; i < w.length; i++, top -= 2.5) w[i] = Math.min(w[i], top)
      const fill = back.map((x, i) => { const u = el('u', { className: !many && x.percent >= 80 ? 'high' : '' }); u.style.width = w[i] + '%'; if (many) u.style.setProperty('--ag', P.tint(of(x))); return u }), one = l[0]
      return el('div', { className: 'stile shp lim' + (many ? ' many' : '') }, ...fill, many && l.length < 2 ? pet(of(one)) : null, el('span', { className: 'ht' }, el('b', { textContent: one.name }), (!many || l.length < 2) && one.resets ? el('small', { textContent: (many ? '' : 'Resets ') + clock(one.resets) }) : null),
        many && l.length > 1 ? el('span', { className: 'limks' + (l.length > 2 ? ' lots' : '') }, ...[...back].reverse().map(x => el('span', { className: 'limk' + (x.percent >= 80 ? ' high' : ''), title: agentIs(of(x)) }, pet(of(x)), el('span', {}, el('b', { textContent: Math.round(x.percent) + '%' }), x.resets ? el('small', { textContent: new Date(x.resets).toDateString() !== new Date().toDateString() ? new Date(x.resets).toLocaleDateString([], { day: 'numeric', month: 'short' }) : clock(x.resets) }) : null)))) : el('b', { className: 'num', textContent: Math.round(one.percent) + '%' }))
    })
  }
  // Circles whose area is the amount.
  function orbs(models, many) {
    const f = m => inTok() ? m.tmonth : m.month, l = models.slice(0, 4), top = Math.max(...l.map(f), .01), more = models.slice(4)
    return el('div', { className: 'stile shp sorbs' }, ...l.map((m, i) => { const s = 49 + 25 * Math.sqrt(f(m) / top), c = el('span', { className: 'so', textContent: some$(f(m)) }); c.style.width = c.style.height = s + 'px'; c.style.setProperty('--m', [100, 62, 40, 24][i] + '%'); if (many) { c.style.setProperty('--acc', P.tint(m.agent)); c.style.setProperty('--on', P.onIt(P.tint(m.agent))) } if (i) c.classList.add('soft1'); return el('span', { className: 'sow' }, c, el('b', { textContent: nice(m.model) }), el('small', { textContent: tok(m.out) + ' written' })) }), more.length ? el('small', { className: 'smo', textContent: `and ${more.length} more: ${more.slice(0, 6).map(m => `${nice(m.model)} ${say(f(m))}`).join(', ')}` }) : null)
  }
  function drawStats(ahead) {
    if (view !== 'stats' && ahead !== true) return
    if (!$('statin').querySelector('#smach')) $('statin').replaceChildren(el('div', { className: 'sthead' }, el('h1', { textContent: 'Stats' })), el('div', { id: 'suse' }, el('p', { className: 'hint', textContent: 'Reading your chats…' })), el('div', { id: 'sgit' }), el('div', { id: 'smach' })); drawGit()
    if (!stat) return
    const who = used(), many = who.length > 1, tk = inTok(), use = $('suse'), head = $('statin').querySelector('.sthead'); if (only && !who.includes(only) || !many) only = null
    if (only) { use.style.setProperty('--acc', P.tint(only)); use.style.setProperty('--on', P.onIt(P.tint(only))) } else use.removeAttribute('style')
    const u = String(tk) + free(); if (head.k !== u) { head.k = u; const s = P.segment('Count in', [['usd', 'Cost'], ['tok', 'Tokens']], () => tk ? 'tok' : 'usd', v => { unit = v; store.set('statUnit', v); setTimeout(drawStats, 60) }); s.classList.toggle('off', free()); head.replaceChildren(head.firstChild, s) }
    const f = tk ? ['tokens', 'ttoday', 'thour'] : ['cost', 'today', 'hour'], chats = Object.entries(stat.chats).filter(([, c]) => (!only || c.agent === only) && c[f[0]] > 0).sort(([, a], [, b]) => b[f[2]] - a[f[2]] || b[f[1]] - a[f[1]] || b[f[0]] - a[f[0]]), open = $('statin').querySelector('.schats')?.dataset.all, some = open ? chats : chats.slice(0, 6), max = Math.max(...some.map(c => c[1][f[0]]), .01)
    const list = group(...some.map(([id, c]) => slice(name(id, c), [c[f[2]] ? `${say(c[f[2]])} in the last hour` : '', c[f[1]] ? `${say(c[f[1]])} today` : '', tk ? c.cost ? usd(c.cost) : '' : `${tok(c.tokens)} tokens`].filter(Boolean).join(' · '), say(c[f[0]]), c[f[0]] / max * 100, c.agent === 'claude' || P.list().some(s => s.id === id) ? () => { chat(); P.openChat(id) } : null, c.thour ? 'hot3' : '', many && !only ? c.agent : null)), !open && chats.length > some.length ? el('button', { className: 'stile shp slc smore', onclick: () => { list.dataset.all = 1; drawStats() }, textContent: `Show all ${chats.length}` }) : open && chats.length > 6 ? el('button', { className: 'stile shp slc smore', onclick: () => { delete list.dataset.all; hold($('statv'), () => $('suse').querySelector('.smore'), drawStats) }, textContent: 'Show less' }) : null); list.classList.add('schats')
    if (open) list.dataset.all = 1
    const models = stat.models.filter(m => (!only || m.agent === only) && (tk ? m.tmonth : m.month) > 0).sort((a, b) => tk ? b.tmonth - a.tmonth : b.month - a.month), had = $('suse'); if (!had.classList.contains('had')) setTimeout(() => had.classList.add('had'), 400)
    // Which agent did how much of the chosen period. The fill is the share. Who did next to nothing is left out, and with one agent left there is nothing to compare.
    const part = many && !only ? days(span()).reduce((a, x) => plus(a, x.by), {}) : {}, whole = Object.values(part).reduce((a, b) => a + b, 0), rows = Object.entries(part).sort((a, b) => b[1] - a[1]).filter(([, v]) => v >= whole / 100 && v > 0)
    const top = use.querySelector('.stop2')?.key === who.join() + phone.matches + inTok() ? use.querySelector('.stop2') : costs(), lims = limits(only), odd = only ? stat.unknown[only] || [] : Object.values(stat.unknown).flat(), here = who.filter(a => !['claude', 'codex', 'opencode'].includes(a) && (!only || a === only)); top.to()
    swap(use, [top, lims.length ? el('div', { className: 'slims' }, ...lims) : null,
      ...(rows.length > 1 ? [h3('Agents'), group(...(rows.length > 6 && !agentsAll ? rows.slice(0, 5) : rows).map(([a, v]) => slice(agentIs(a), '', say(v), v / whole * 100, () => { $('statv').scrollTo({ top: 0, behavior: still() ? 'auto' : 'smooth' }); pickAgent(a) }, 'hot3', a)), rows.length > 6 ? el('button', { className: 'stile shp slc smore', onclick: () => { agentsAll = !agentsAll; drawStats() }, textContent: agentsAll ? 'Show less' : `Show all ${rows.length}` }) : '')] : []),
      ...(chats.length ? [h3('Chats'), list] : []), ...(models.length ? [h3('Models, 30 days'), orbs(models, many && !only)] : []),
      el('p', { className: 'hint', textContent: [tk ? 'All tokens, also those read again from the cache.' : 'What this would cost at API prices. A plan is a fixed price.', here.length ? `${here.map(agentIs).join(', ')}: only chats in Pocket.` : '', !tk && odd.length ? `No price known for ${odd.map(nice).join(', ')}.` : ''].filter(Boolean).join(' ') })].filter(Boolean))
  }
  // Parts that did not change stay as they are.
  const swap = (box, kids) => { const html = n => n.outerHTML.replace(/ class="on"/g, ''); kids.forEach((k, i) => { const h = box.children[i]; if (!h) box.append(k); else if (h !== k && html(h) !== html(k)) h.replaceWith(k) }); while (box.children.length > kids.length) box.lastChild.remove() }
  const gb = n => `${(n / 2 ** 30).toFixed(n < 10 * 2 ** 30 ? 1 : 0)} GB`
  function drawMachine() {
    const box = $('smach'); if (!box) return
    const m = mach, pc = (a, b) => b ? a / b * 100 : 0, up = m.up / 3600, rows = m.rows.sort((a, b) => b.mem - a.mem), top = Math.max(...rows.map(r => r.mem), 1), dial = (p, n, s) => { const d = el('div', { className: 'stile shp smeter' + (p >= 90 ? ' high' : '') }, ring(p, Math.round(p) + '%'), el('b', { textContent: n }), el('small', { textContent: s })); return d }
    P.fill(box, [h3('System'), el('div', { className: 'smeters' }, dial(m.cpu || 0, 'CPU', `${m.cores} cores`), dial(pc(m.mem.used, m.mem.total), 'Memory', `${gb(m.mem.used)} of ${gb(m.mem.total)}`), m.disk ? dial(pc(m.disk.used, m.disk.total), 'Disk', `${gb(m.disk.used)} of ${gb(m.disk.total)}`) : ''),
      el('div', { className: 'gpipe spipe' }, el('span', { className: 'stile shp gl' }, `Load ${m.load.toFixed(1)}`), el('span', { className: 'stile shp gr' }, `Up ${up > 48 ? Math.round(up / 24) + ' days' : Math.round(up) + ' h'}`)),
      h3('Running now'), group(...rows.map(r => slice(r.self ? 'Pocket' : name(r.chat), r.cpu == null ? '…' : `${r.cpu.toFixed(r.cpu < 10 ? 1 : 0)}% of a core`, `${Math.round(r.mem / 2 ** 20)} MB`, r.mem / top * 100)))])
  }

  // ---------- connectors, a page of Settings ----------
  function connectors() {
    const list = el('div'), names = { connected: 'Connected', failed: 'Failed', 'needs-auth': 'Sign-in needed', pending: 'Connecting…', disabled: 'Off' }
    const draw = async (a = {}) => {
      list.classList.toggle('busy', !!list.children.length); if (!list.children.length) list.replaceChildren(el('p', { className: 'say', textContent: 'Loading…' }))
      let s; try { s = await req('mcp', { ...P.here(), ...a }) } catch (e) { list.classList.remove('busy'); if (a.name) return toast(e.message); return list.replaceChildren(el('p', { className: 'say', textContent: e.message }), btn('sec', 'Try again', () => draw())) }
      if (!list.isConnected) return; list.classList.remove('busy')
      const part = (t, l) => l.length ? [h3(t), card(...l.map(x => {
        const b = el('button', { className: 'crow', onclick: () => one(x) }, el('i', { className: 'cdot ' + x.status }), el('span', { className: 'lbl' }, x.name.replace(/^claude\.ai /, ''), el('small', { textContent: [names[x.status] || x.status, x.tools.length ? `${x.tools.length} tools` : ''].filter(Boolean).join(' · ') })), icon('M9 6l6 6-6 6')); return b })) ] : []
      const web = s.filter(x => x.name.startsWith('claude.ai ')), own = s.filter(x => !x.name.startsWith('claude.ai '))
      list.replaceChildren(...part('Connectors', web), ...part('MCP servers', own), s.length ? '' : el('p', { className: 'say', textContent: 'Nothing is connected yet.' }))
    }
    const back = () => $('sheet').close()          // Settings stays open underneath
    const one = x => {
      const act = a => draw({ name: x.name, act: a }), local = ['user', 'project', 'local'].includes(x.scope)
      sheet(x.name.replace(/^claude\.ai /, ''), el('p', { textContent: [names[x.status] || x.status, x.about].filter(Boolean).join(' · ') }), x.error ? el('pre', { className: 'cerr', textContent: x.error }) : null,
        x.status === 'needs-auth' ? btn('pri', 'Sign in', () => { $('set').close(); close(); newTerm({ mcp: x.name }) }) : null, x.status === 'failed' ? btn('pri', 'Reconnect', () => { back(); act('reconnect') }) : null,
        btn('sec', x.status === 'disabled' ? 'Turn on' : 'Turn off', () => { back(); act(x.status === 'disabled' ? 'on' : 'off') }),
        x.tools.length ? el('details', {}, el('summary', {}, el('b', { textContent: `Tools (${x.tools.length})` })), el('p', { className: 'ctools', textContent: x.tools.join(', ') })) : null,
        local ? btn('sec danger', 'Remove', async () => { try { await req('mcpRemove', { cwd: P.cwd(), name: x.name, where: x.scope }); back(); draw(); toast(`${x.name} removed`) } catch (e) { toast(e.message) } }) : null, btn('pri', 'Done', back))
    }
    const add = () => {
      let kind = 'http', where = 'user'; const f = (ph, l) => { const i = el('input', { type: 'text', placeholder: ph, autocapitalize: 'off', spellcheck: false }); i.setAttribute('aria-label', l); return i }
      const n = f('Name, such as sentry', 'Name'), t = f('https://…', 'Address or command'), h = f('Header, optional: Authorization: Bearer …', 'Header')
      sheet('Add an MCP server', segment('Type', [['http', 'Web'], ['sse', 'SSE'], ['command', 'Command']], () => kind, v => { kind = v; h.hidden = v === 'command'; t.placeholder = v === 'command' ? 'npx -y my-server' : 'https://…' }), n, t, h, segment('For', [['user', 'All folders'], ['project', 'This folder'], ['local', 'Only me here']], () => where, v => { where = v }),
        btn('pri', 'Add', async e => { e.target.disabled = true; try { await req('mcpAdd', { cwd: P.cwd(), name: n.value, kind, target: t.value, header: h.hidden ? '' : h.value, where }); back(); draw(); toast('Added. Open chats use it after they are reopened') } catch (x) { toast(x.message); e.target.disabled = false } }), btn('sec', 'Cancel', back))
    }
    draw(); return [el('div', { className: 'cadd' }, btn('sec', 'Add MCP server', add), el('a', { className: 'sec', href: 'https://claude.ai/customize/connectors', target: '_blank', rel: 'noopener noreferrer', textContent: 'Add a connector' })), list]
  }

  // ---------- file actions ----------
  let clip = null, picked = new Set(), picking = false
  const F = { get clip() { return clip }, get picking() { return picking }, picked }
  const run = async (a, say) => { try { const r = await req('change', a); await P.reloadFiles(); if (say) toast(say); return r } catch (e) { toast(/EACCES|EPERM/.test(e.message) ? 'You do not have permission to change this' : e.message); P.reloadFiles() } }
  const many = l => l.length === 1 ? base(l[0]) : `${l.length} items`
  F.hold = (op, l) => { clip = { op, paths: l }; picking = false; picked.clear(); P.reloadFiles(); toast(`${many(l)} ${op === 'move' ? 'cut' : 'copied'}. Open a folder and paste`) }
  F.paste = async dir => { const c = clip; if (!c) return; if (c.op === 'move') clip = null; await run({ op: c.op, dir, paths: c.paths }, `Pasted ${many(c.paths)}`) }
  F.trash = async l => { picking = false; picked.clear(); const r = await run({ op: 'trash', paths: l }); if (r) P.toastDo(`${many(l)} moved to trash`, 'Undo', () => run({ op: 'restore', back: r }, 'Restored')) }
  F.ask = (title, value, go, label) => { const i = el('input', { type: 'text', value, autocapitalize: 'off', spellcheck: false }); i.setAttribute('aria-label', title); const ok = () => { const v = i.value.trim(); if (!v) return; P.filesBack(); go(v) }; i.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); ok() } }; sheet(title, i, btn('pri', label, ok), btn('sec', 'Cancel', P.filesBack)); i.focus(); const d = value.lastIndexOf('.'); i.setSelectionRange(0, d > 0 ? d : value.length) }
  F.rename = p => F.ask('Rename', base(p), v => run({ op: 'rename', paths: [p], name: v }), 'Rename')
  F.make = (dir, op) => F.ask(op === 'folder' ? 'New folder' : 'New file', '', v => run({ op, dir, name: v }), 'Create')
  F.pick = on => { picking = on; picked.clear(); P.reloadFiles() }
  F.actions = (p, r) => { const back = P.filesBack, b = (t, f, c = 'sec') => btn(c, t, () => { back(); f() }); return [b('Rename', () => F.rename(p)), el('div', { className: 'btns' }, b('Cut', () => F.hold('move', [p])), b('Copy', () => F.hold('copy', [p]))), r.dir && clip ? b(`Paste ${many(clip.paths)} here`, () => F.paste(p)) : null, r.dir ? b('Upload here', () => F.choose(p)) : b('Add to message', () => P.mention(p)), r.dir ? b('Open terminal here', () => newTerm({ cwd: p })) : null, b('Delete', () => F.trash([p]), 'sec danger')] }
  F.choose = dir => F.ask4(l => F.upload(dir, l))
  const b64 = blob => new Promise((y, n) => { const r = new FileReader(); r.onload = () => y(r.result.split(',')[1] || ''); r.onerror = () => n(new Error('The file could not be read')); r.readAsDataURL(blob) })
  const put = (url, blob, on, job) => new Promise((y, n) => { const x = job.xhr = new XMLHttpRequest(), fail = (m, s) => n(Object.assign(new Error(m), { status: s })); x.open('PUT', url); x.upload.onprogress = e => on(e.loaded); x.onload = () => { let r = null; try { r = JSON.parse(x.responseText) } catch {} r && (x.status === 200 || x.status === 409) ? y(r) : r?.error ? fail(r.error, 0) : fail(`The upload was refused (${x.status})`, x.status || 1) }; x.onerror = () => fail('The connection was lost', -1); x.onabort = () => fail('Stopped', 0); x.send(blob) })
  // Sends one file in parts. Smaller parts when a proxy says they are too large; the page's own connection when it refuses uploads.
  let size = 4 << 20, viaSocket = false
  async function sendFile(dir, f, on, job = {}) {
    const s = await req('upStart', { dir, name: f.name || 'file', size: f.size }); if (!s.id) return s.path
    job.id = s.id; let at = 0, lost = 0, r = s
    try {
      while (at < f.size) {
        if (job.stop) throw Object.assign(new Error('Stopped'), { status: 0 })
        const n = viaSocket ? Math.min(size, 512 << 10) : size, blob = f.slice(at, at + n)
        try { r = viaSocket ? await req('upPart', { id: s.id, at, data: await b64(blob) }) : await put(`up/${s.id}?at=${at}`, blob, x => on(at + x), job); at = r.got ?? at; lost = 0; on(at) }
        catch (e) { if (job.stop || e.status === 0) throw e; if (e.status === 413 && size > 256 << 10) { size >>= 2; continue } if (e.status > 0) { viaSocket = true; continue } if (++lost > 6) throw e; await new Promise(r => setTimeout(r, 700 * lost)) }
      }
      return r.path
    } catch (e) { req('upStop', { id: s.id }).catch(() => {}); throw e }
  }
  F.send = async (dir, files, each) => {
    const all = files.reduce((n, f) => n + f.size, 0), box = $('upbar'), job = {}; let sent = 0, ok = 0; box.hidden = false; box.querySelector('button').onclick = () => { job.stop = true; job.xhr?.abort() }
    try { for (const f of files) { const on = n => { box.firstChild.textContent = files.length > 1 ? `Uploading ${ok + 1} of ${files.length}` : `Uploading ${f.name}`; box.querySelector('small').textContent = `${sizeOf(sent + n)} of ${sizeOf(all)}`; box.querySelector('i').style.width = (all ? (sent + n) / all * 100 : 100) + '%' }; on(0); const p = await sendFile(dir, f, on, job); sent += f.size; ok++; each?.(f, p) } }
    catch (e) { if (!job.stop) toast(e.message) } finally { box.hidden = true } return ok
  }
  F.upload = async (dir, files) => { if (!files.length) return; const ok = await F.send(dir, files); if (ok) toast(ok > 1 ? `${ok} files uploaded` : `${files[0].name} uploaded`); if (P.filesOn() || $('sheet').open) P.reloadFiles() }
  // Android browsers offer only the camera and photos to a plain file field. Their own file picker, or a field that names document types, shows every file.
  F.ask4 = async use => {
    if (window.showOpenFilePicker && /Android/.test(navigator.userAgent)) { try { const h = await showOpenFilePicker({ multiple: true }); return use(await Promise.all(h.map(x => x.getFile()))) } catch (e) { if (e.name === 'AbortError') return } }
    const i = el('input', { type: 'file', multiple: true, hidden: true }); if (/Android/.test(navigator.userAgent)) i.accept = 'application/*,text/*,audio/*,video/*,image/*,.md,.csv,.json,.zip,.pdf,.docx,.xlsx,.py,.js,.txt'
    document.body.append(i); i.onchange = () => { use([...i.files]); i.remove() }; i.oncancel = () => i.remove(); i.click()
  }
  F.bar = dir => picking
    ? el('div', { className: 'fbar' }, el('b', { textContent: `${picked.size} selected` }), ...[['Cut', () => F.hold('move', [...picked])], ['Copy', () => F.hold('copy', [...picked])], ['Delete', () => F.trash([...picked])]].map(([t, f]) => { const b = btn('mini', t, f); b.disabled = !picked.size; return b }), btn('mini', 'Cancel', () => F.pick(false)))
    : el('div', { className: 'fbar' }, btn('mini', 'Upload', () => F.choose(dir)), btn('mini', 'New folder', () => F.make(dir, 'folder')), clip ? btn('mini on', `Paste ${clip.paths.length > 1 ? clip.paths.length : ''}`.trim(), () => F.paste(dir)) : btn('mini', 'New file', () => F.make(dir, 'file')), btn('mini', 'Select', () => F.pick(true)))
  // On a phone the actions are pills of their own, where the header was.
  const PI = { up: 'M12 16V5M7 10l5-5 5 5M5 19h14', folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM12 10.500v5M9.500 13h5', file: 'M6 3h8l4 4v14H6zM12 11v6M9 14h6', pick: 'M4 12l5 5L20 6', cut: 'M20 4L8.500 15.500M20 20L8.500 8.500M9 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0z', copy: 'M9 9h11v11H9zM15 9V4H4v11h5', bin: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', paste: 'M8 5H5v16h14V5h-3M9 3h6v4H9z' }
  const pill = (d, t, label, f, c = '') => { const b = el('button', { className: 'pill ' + c, onclick: f }, icon(d), el('span', { textContent: t })); b.setAttribute('aria-label', label); return b }
  F.pills = dir => { const some = [...picked], off = b => { b.disabled = !some.length; return b }
    P.fill($('ftools'), (picking ? [off(pill(PI.cut, 'Cut', 'Cut', () => F.hold('move', some))), off(pill(PI.copy, 'Copy', 'Copy', () => F.hold('copy', some))), off(pill(PI.bin, some.length ? String(some.length) : 'Delete', 'Delete', () => F.trash(some), 'bad')), pill(I.x, 'Cancel', 'Cancel', () => F.pick(false))]
      : [pill(PI.up, 'Upload', 'Upload', () => F.choose(dir)), pill(PI.folder, 'Folder', 'New folder', () => F.make(dir, 'folder')), clip ? pill(PI.paste, 'Paste', 'Paste', () => F.paste(dir), 'on') : pill(PI.file, 'File', 'New file', () => F.make(dir, 'file')), pill(PI.pick, 'Select', 'Select', () => F.pick(true))])) }
  // Drop files anywhere on the Files panel.
  for (const h of [$('files'), $('sheet')]) { h.addEventListener('dragover', e => { if (e.dataTransfer?.types.includes('Files') && P.filesAt()) { e.preventDefault(); h.classList.add('drop') } }); h.addEventListener('dragleave', e => { if (!h.contains(e.relatedTarget)) h.classList.remove('drop') }); h.addEventListener('drop', e => { h.classList.remove('drop'); if (!e.dataTransfer?.files.length || !P.filesAt()) return; e.preventDefault(); F.upload(P.filesAt(), [...e.dataTransfer.files]) }) }

  // ---------- the tab bar of the Modern design ----------
  const TABS = [['chat', 'Chats', I.chat], ['files', 'Files', I.files], ['term', 'Terminal', I.term], ['stats', 'Stats', I.stats]]
  const go = { chat: () => { if (view === 'chat' && !P.filesOn()) return P.newChat(); chat() }, files: () => { if (P.filesOn()) return; toFiles = true; show('chat'); toFiles = false; P.openFiles() }, term: () => { if (view !== 'term' || P.filesOn()) openTerm() }, stats: () => { if (view !== 'stats' || P.filesOn()) openStats() } }
  const now = () => P.filesOn() && phone.matches ? 'files' : view
  function tabs() { const i = TABS.findIndex(t => t[0] === now()); [...$('tabs').children].forEach((b, n) => { b.classList.toggle('on', n === i); b.setAttribute('aria-current', n === i ? 'page' : 'false') }) }
  function recent(k, at) {
    const l = P.list().filter(s => !s.archived && s.from == null), row = (t, d, f) => el('button', { onclick: () => { hide(); f() } }, el('b', { textContent: t }), d ? el('small', { textContent: d }) : null)
    const rows = k === 'chat' ? [...l.sort((a, b) => b.at - a.at).slice(0, 5).map(s => row(s.title, short(s.cwd), () => { chat(); P.openChat(s.id) })), row('New chat', '', () => { chat(); P.newChat() })]
      : k === 'files' ? [...new Set(l.map(s => s.cwd))].slice(0, 5).map(d => row(base(d) || '/', short(d), () => { show('chat'); P.openFiles(d) }))
      : k === 'term' ? [...terms.map(t => row(t.title, short(t.cwd), () => { show('term'); pick(t.id) })), row('New terminal', short(P.cwd()), () => newTerm())] : null
    if (!rows) return; const hide = () => { pop.classList.add('out'); setTimeout(() => pop.remove(), still() ? 0 : 180); removeEventListener('pointerdown', off, true) }, off = e => { if (!pop.contains(e.target)) { hide(); e.preventDefault() } }
    document.querySelector('.tpop')?.remove(); const pop = el('div', { className: 'tpop' }, ...rows); document.body.append(pop); const r = at.getBoundingClientRect(), w = pop.offsetWidth; pop.style.left = Math.max(12, Math.min(innerWidth - w - 12, r.left + r.width / 2 - w / 2)) + 'px'; pop.style.setProperty('--ox', r.left + r.width / 2 - parseFloat(pop.style.left) + 'px'); tap(); setTimeout(() => addEventListener('pointerdown', off, true))
  }
  for (const [k, n, d] of TABS) {
    const b = el('button', { onclick: () => { if (held) { held = false; return } tap(); go[k]() } }, icon(d)); b.setAttribute('aria-label', n); let t = 0, held = false
    b.addEventListener('pointerdown', () => { held = false; t = setTimeout(() => { held = true; k === 'term' ? listTerms().then(() => recent(k, b)) : recent(k, b) }, 420) }); for (const e of ['pointerup', 'pointercancel', 'pointermove']) b.addEventListener(e, x => { if (e !== 'pointermove' || Math.hypot(x.movementX, x.movementY) > 4) clearTimeout(t) }); b.oncontextmenu = e => e.preventDefault(); $('tabs').append(b)
  }
  let sx = null; $('tabs').addEventListener('touchstart', e => { sx = e.touches[0].clientX }, { passive: true })
  $('tabs').addEventListener('touchend', e => { const dx = e.changedTouches[0].clientX - (sx ?? 0); sx = null; if (Math.abs(dx) < 60) return; e.preventDefault(); const i = TABS.findIndex(t => t[0] === now()) + (dx < 0 ? 1 : -1); if (TABS[i]) { tap(); go[TABS[i][0]]() } })

  // ---------- moves with the finger: the chat list, and sheets that are pulled down ----------
  // While the finger moves, only these three parts change, once per frame.
  let af = 0; const parts = [document.querySelector('main'), $('tabs'), $('drawer')], along = [$('files'), $('ptools')], covered = () => root.dataset.style === 'r1ytm' || 'pic' in root.dataset || 'glass' in root.dataset
  const place = p => { const [a, b, d] = parts, w = p == null ? 0 : d.offsetWidth; a.style.transform = b.style.transform = p == null ? '' : `translate3d(${p * w}px,0,0)`; for (const n of along) n.style.transform = a.style.transform; if (covered()) { d.style.transform = p == null ? '' : `translate3d(${(p - 1) * w}px,0,0)` } else { d.style.transform = p == null ? '' : `translate3d(${(1 - p) * -24}%,0,0)`; d.style.opacity = p == null ? '' : .4 + .6 * p } }
  const ask = () => { af ||= requestAnimationFrame(() => { af = 0; if (!g?.on) return; if (g.k === 'side') place(g.p); else if (g.k === 'pull') { g.n.style.clipPath = cutAt(g.p); for (const k of g.n.children) k.style.opacity = Math.max(0, 1 - g.p / g.n.offsetHeight * 1.8) } else g.sh.style.transform = `translate3d(0,${g.p}px,0)` }) }
  let g = null; const app = () => root.dataset.style === 'app', W = () => Math.min(innerWidth * .86, 340)
  addEventListener('touchstart', e => {
    const t = e.touches[0], x = e.target; g = null; if (e.touches.length > 1 || !phone.matches) return
    const sh = x.closest?.('dialog[open]'); if (sh) { if (sh.scrollTop <= 0 && !x.closest('input[type=range],.eff,.wheel,textarea,.snav') && (sh.id === 'sheet' || x.closest('.shead'))) g = { k: 'sheet', sh, x: t.clientX, y: t.clientY, t: e.timeStamp }; return }
    if (!full()) return
    // An open panel is pulled down by its top row, or by its list when that is at the start.
    const open = document.body.classList.contains('side')
    // A row that scrolls sideways, or a control that is dragged, keeps the swipe.
    const free = () => { for (let n = x; n && n !== document.body; n = n.parentElement) if (n.scrollWidth > n.clientWidth + 4 && /auto|scroll/.test(getComputedStyle(n).overflowX)) return false; return !x.closest?.('#tabs,textarea,input,.eff,.segm,.hs,.tt') }
    if (!open && (P.filesOn() || view === 'term')) { const n = P.filesOn() ? $('files') : $('termv'), roll = x.closest?.('.roll'), down = !!(x.closest?.('.sh,.grab,#ptools') || roll && roll.scrollTop <= 0), side = free(); if (down || side) g = { k: down ? 'pull' : 'side', side, open, n, roll, x: t.clientX, y: t.clientY, t: e.timeStamp }; return }
    if (!free()) return; g = { k: 'side', open, x: t.clientX, y: t.clientY, t: e.timeStamp }
  }, { passive: true })
  addEventListener('touchmove', e => {
    if (!g) return; const t = e.touches[0], dx = t.clientX - g.x, dy = t.clientY - g.y
    if (!g.on) { const a = Math.abs(dx), b = Math.abs(dy); if (a < 10 && b < 10) return; if (g.k === 'pull' && g.side && dx > 0 && a > b * 1.4) g.k = 'side'; if (g.k === 'pull' ? dy < 0 || a > b || g.roll?.scrollTop > 0 : g.k === 'side' ? a < b * 1.4 || (g.open ? dx > 0 : dx < 0) : dy < 0 || a > b || g.sh.scrollTop > 0) { g = null; return } g.on = true; if (g.k === 'side') document.body.classList.add('drag') }
    if (g.k === 'pull') { g.p = Math.max(0, Math.min(g.n.offsetHeight - barH(g.n), dy)); ask() }
    else if (g.k === 'side') { g.p = Math.max(0, Math.min(1, (g.open ? 1 : 0) + dx / W())); ask() } else { g.p = Math.max(0, dy); ask() }
    if (g?.on && g.k !== 'sheet' && e.cancelable) e.preventDefault()          // the browser must not take the swipe over halfway
  }, { passive: false })
  const drop = e => {
    if (!g?.on) { g = null; return } const t = e.changedTouches[0], v = (g.k === 'side' ? t.clientX - g.x : t.clientY - g.y) / Math.max(1, e.timeStamp - g.t), s = g; g = null; document.body.classList.remove('drag'); cancelAnimationFrame(af); af = 0; place(null)
    if (s.k === 'pull') { const at = cutAt(s.p); s.n.style.clipPath = ''; if (v > .5 || s.p > s.n.offsetHeight * .3) { if (P.filesOn()) { fromF = at; chat() } else { pulled = at; chat() } } else { panel(s.n, true, at); for (const k of s.n.children) k.style.opacity = '' } }
    else if (s.k === 'side') P.side(Math.abs(v) > .4 ? v > 0 : s.p > .5)
    else if (v > .5 || s.p > s.sh.offsetHeight * .35) { s.sh.style.transition = 'transform .2s ease-in'; s.sh.style.transform = 'translateY(105%)'; setTimeout(() => { close(); s.sh.style.transition = s.sh.style.transform = '' }, still() ? 0 : 190) } else { s.sh.style.transition = 'transform .35s var(--spring)'; s.sh.style.transform = ''; setTimeout(() => { s.sh.style.transition = '' }, 300) }
  }
  addEventListener('touchend', drop, { passive: true }); addEventListener('touchcancel', drop, { passive: true })

  // ---------- frame rate ----------
  // A page cannot set the screen's rate, but it decides how often it draws. High: a tiny movement keeps drawing while you use the page, so a
  // screen with a changing rate stays fast. 60: every animation is stepped by hand, 60 times a second.
  let rate = 'auto', keep = null, until = 0, stepping = false; const mine = new WeakSet()
  const wake = () => { if (rate !== 'high') return; until = performance.now() + 2500; if (!keep) { keep = $('hz').animate([{ transform: 'translateX(0)' }, { transform: 'translateX(2px)' }], { duration: 400, iterations: Infinity, direction: 'alternate' }); const f = () => { if (rate === 'high' && performance.now() < until && !document.hidden) requestAnimationFrame(f); else { keep.cancel(); keep = null } }; requestAnimationFrame(f) } }
  for (const e of ['pointerdown', 'pointermove', 'touchmove', 'wheel', 'keydown', 'scroll']) addEventListener(e, wake, { passive: true, capture: true })
  function step() {
    if (stepping || rate !== '60') return; stepping = true; let last = performance.now()
    const f = t => {
      const l = rate === '60' && !document.hidden ? document.getAnimations().filter(a => !a.animationName?.startsWith('cl-') && (a.playState === 'running' || mine.has(a) && a.playState === 'paused')) : []
      if (!l.length) { stepping = false; if (rate !== '60') for (const a of document.getAnimations()) if (mine.has(a)) a.play(); return }
      if (t - last >= 1000 / 60 - 1.5) { const dt = Math.min(100, t - last); last = t; for (const a of l) { if (!mine.has(a)) { mine.add(a); a.pause() } const end = a.effect?.getComputedTiming().endTime ?? 0, n = (a.currentTime ?? 0) + dt * (a.playbackRate || 1); if (n >= end && end !== Infinity) { try { a.finish() } catch {} } else a.currentTime = n } }
      requestAnimationFrame(f)
    }; requestAnimationFrame(f)
  }
  for (const e of ['transitionrun', 'animationstart']) addEventListener(e, step, true); document.addEventListener('visibilitychange', () => { if (!document.hidden) step() })
  // Battery saver: no blur, no endless lights, no forced high frame rate. Auto follows the battery, where the browser tells it.
  const canTell = 'getBattery' in navigator; let power = null, saving = false
  const setSaver = quiet => {
    const want = store.get('saver', 'auto'), low = !!power && !power.charging && power.level <= (saving ? .25 : .2), on = want === 'on' || want === 'auto' && low; if (on === saving) return
    saving = on; root.classList.toggle('saver', on); setRate(); lively(); if (!quiet && want === 'auto') toast(on ? 'Battery saver is on' : 'Battery saver is off')
  }
  const setRate = () => { rate = store.get('rate', 'auto'); if (saving && rate === 'high') rate = 'auto'; if (rate === '60') step(); wake() }

  // Lights that move without end draw the whole glass again 60 times a second. A few seconds after the last touch they rest; Clawd keeps typing.
  let ct = 0; const lively = () => { if (saving) { clearTimeout(ct); return document.body.classList.add('calm') } if (document.body.classList.contains('calm')) document.body.classList.remove('calm'); clearTimeout(ct); ct = setTimeout(() => document.body.classList.add('calm'), 8000) }
  for (const e of ['pointerdown', 'touchmove', 'wheel', 'keydown']) addEventListener(e, lively, { passive: true, capture: true }); lively(); setRate(); setSaver(true)
  if (canTell) navigator.getBattery().then(b => { power = b; for (const e of ['levelchange', 'chargingchange']) b.addEventListener(e, () => setSaver()); setSaver(true) }).catch(() => {})

  // Once the page is at rest, get Files and an open terminal ready out of sight, so they are complete the first time they open.
  const early = async () => { if (!full() || document.hidden || !await P.online()) return; P.earlyFiles(); setTimeout(async () => { if (stat || view === 'stats') return; try { stat = await req('stats', {}); drawStats(true) } catch {} }, 1500); await listTerms(); if (terms.length && !pages.size) { const l = store.get('termLast', ''); seat(); pick(at(l) >= 0 ? l : terms.at(-1).id, false); rest() } }
  setTimeout(() => (window.requestIdleCallback || setTimeout)(() => early()), 2200)
  document.body.dataset.view = 'chat'; tabs()
  // The map needs room: on a narrow window it gives way to the chat.
  const map = agentMap({ ...P, openChat: k => { chat(); P.openChat(k) }, newChat: () => { chat(); P.newChat() } })
  $('mapb').onclick = () => { P.side(false); close(); if (view !== 'map') { show('map'); map.open() } }; phone.addEventListener('change', () => { if (phone.matches && view === 'map') chat() })
  $('statb').onclick = openStats; $('termb').onclick = openTerm
  return { panel: (n, open) => { const f = fromF; fromF = null; panel(n, open, open ? null : f); shadeTop() }, openTerm, newTerm, openStats, limits, connectors, F, tabs, show, chat, setRate, setSaver, canTell, drawStats, view: () => view, isApp: app, full }
}
