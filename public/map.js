// The Agents map, on wide screens: every chat at work around the middle, its subagents outside it, and theirs outside those. It follows what happens.
// Every chat keeps its side and its place in the row, so the picture does not shuffle while you look at it.
export default function agentMap(P) {
  const { $, el, req, still, icon } = P, NS = 'http://www.w3.org/2000/svg'
  const box = $('mapv'), world = el('div', { className: 'mworld' }), lines = document.createElementNS(NS, 'svg'), hub = el('div', { className: 'mhub' }, el('b'), el('small')), quiet = el('div', { className: 'mquiet', hidden: true })
  const fitB = el('button', { className: 'sec mfit', textContent: 'Show all', hidden: true, onclick: () => { held = false; fit(true) } })
  world.append(lines, hub); box.replaceChildren(world, quiet, fitB)
  const SIZE = { chat: [212, 86], agent: [200, 74], command: [200, 56] }, HUB = 112, COL = 46, ROW = 12, nodes = new Map(), sides = new Map()
  let data = null, timer = 0, held = false, view = { x: 0, y: 0, k: 1 }, area = [0, 0, 1, 1], busy = false
  const span = ms => { const m = Math.floor(Math.max(0, ms) / 60000); return m < 1 ? 'Just started' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h` }
  const says = s => { if (!s || s.say) return s?.say || ''; const [a, b] = P.label(s.name, s.input); return a === 'Command' && b ? b : [a, b].filter(Boolean).join(' ') }

  // ---------- from what runs to a tree ----------
  function tree() {
    const by = new Map(P.list().map(s => [s.id, s]))
    return data.map(c => {
      const s = by.get(c.id) || {}, agent = s.agent || 'claude', kids = new Map(c.subs.map(j => [j.id, { key: c.id + '/' + j.id, kind: j.kind, agent, name: j.about || j.type || 'Agent', say: j.kind === 'command' ? span(Date.now() - j.started) : says(j.step), kids: [], open: () => P.job(c, j) }])), top = []
      for (const j of c.subs) (kids.get(j.parent)?.kids || top).push(kids.get(j.id))
      return { key: c.id, kind: 'chat', agent, ask: c.ask, busy: c.busy, name: s.title || 'New chat', say: c.ask ? 'Waiting for you' : c.busy ? says(c.step) || 'Working' : 'Waiting for its agents', kids: top, open: () => P.openChat(c.id) }
    })
  }
  // ---------- places ----------
  const tall = n => n.h = Math.max(SIZE[n.kind][1], n.kids.reduce((a, k) => a + tall(k) + ROW, -ROW))
  function place(n, dir, x, y, up) {
    const [w] = SIZE[n.kind]; Object.assign(n, { x: x + dir * w / 2, y, dir, up }); let at = y - (n.kids.reduce((a, k) => a + k.h + ROW, -ROW)) / 2
    for (const k of n.kids) { place(k, dir, x + dir * (w + COL), at + k.h / 2, n); at += k.h + ROW }
  }
  function layout(roots) {
    const sum = { 1: 0, '-1': 0 }; for (const n of roots) { tall(n); const s = sides.get(n.key); if (s) sum[s] += n.h }
    for (const n of roots) if (!sides.has(n.key)) { const s = sum[1] <= sum[-1] ? 1 : -1; sides.set(n.key, s); sum[s] += n.h }
    for (const k of sides.keys()) if (!roots.some(n => n.key === k)) sides.delete(k)
    for (const dir of [1, -1]) { const l = roots.filter(n => sides.get(n.key) === dir); let y = -(l.reduce((a, n) => a + n.h + ROW * 2, -ROW * 2)) / 2; for (const n of l) { place(n, dir, dir * (HUB / 2 + COL), y + n.h / 2, null); y += n.h + ROW * 2 } }
    const all = []; (function walk(l) { for (const n of l) { all.push(n); walk(n.kids) } })(roots); return all
  }
  // ---------- drawing ----------
  const txt = (n, t) => { if (n.textContent !== t) n.textContent = t }
  const at = (n, k = 1) => `translate(${n.x - SIZE[n.kind][0] / 2}px,${n.y - SIZE[n.kind][1] / 2}px)` + (k === 1 ? '' : ` scale(${k})`)
  const wire = n => { const u = n.up, x0 = u ? u.x + n.dir * SIZE[u.kind][0] / 2 : n.dir * HUB / 2, y0 = u ? u.y : 0, x1 = n.x - n.dir * SIZE[n.kind][0] / 2, m = (x0 + x1) / 2; return `M${x0} ${y0}C${m} ${y0} ${m} ${n.y} ${x1} ${n.y}` }
  const from = n => ({ kind: n.kind, x: n.up ? n.up.x : 0, y: n.up ? n.up.y : 0 })
  function draw() {
    if (!data) return; const all = layout(tree()), on = all.filter(n => n.kind !== 'command' && n.busy !== false && !n.ask).length, now = new Set(all.map(n => n.key))
    txt(hub.firstChild, String(on)); txt(hub.lastChild, on || !all.length ? 'working' : 'waiting'); if (!on && all.length) txt(hub.firstChild, String(all.filter(n => n.ask).length || all.length))
    if (quiet.hidden === !all.length) { quiet.hidden = !!all.length; world.hidden = !all.length; if (!all.length) { quiet.replaceChildren(P.face(P.agent(), 'still'), el('h1', { textContent: 'All quiet' }), el('button', { className: 'pri', textContent: 'New chat', onclick: () => P.newChat() })); fitB.hidden = true; held = false } }
    for (const [k, o] of nodes) if (!now.has(k)) { nodes.delete(k); const a = still() ? null : o.b.animate([{ transform: at(o.n), opacity: 1 }, { transform: at(from(o.n), .4), opacity: 0 }], { duration: 300, easing: P.curve, fill: 'forwards' }); o.b.style.pointerEvents = 'none'; o.p.remove(); a ? a.onfinish = () => o.b.remove() : o.b.remove() }
    for (const n of all) {
      let o = nodes.get(n.key); const fresh = !o
      if (fresh) {
        const b = el('button', { className: 'mnode ' + n.kind, onclick: () => { if (!moved) o.n.open() } }, null, el('span', {}, el('b'), el('small'))), p = document.createElementNS(NS, 'path'); b.style.setProperty('--ag', P.tint(n.agent)); p.style.setProperty('--ag', P.tint(n.agent))
        b.style.width = SIZE[n.kind][0] + 'px'; b.style.height = SIZE[n.kind][1] + 'px'; nodes.set(n.key, o = { b, p }); world.append(b); lines.append(p)
      }
      o.n = n; const pose = n.kind === 'command' ? 'cmd' : n.ask ? 'wave' : n.busy === false ? 'still' : 'type'
      if (o.pose !== pose) { o.pic?.remove(); o.pic = n.kind === 'command' ? icon('M5 7l5 5-5 5M12 18h7') : P.face(n.agent, pose); o.b.prepend(o.pic); o.pose = pose }
      const [t, s] = o.b.querySelector('span').children; txt(t, n.name); txt(s, n.say); s.hidden = !n.say; o.b.title = n.say ? `${n.name}\n${n.say}` : n.name
      o.b.classList.toggle('ask', !!n.ask); o.p.classList.toggle('rest', n.busy === false || !!n.ask)
      const d = wire(n); if (o.d !== d) { o.d = d; o.p.setAttribute('d', d); o.p.style.setProperty('d', `path("${d}")`); o.b.style.transform = at(n) }
      if (fresh && !still()) { o.b.animate([{ transform: at(from(n), .4), opacity: 0 }, { transform: at(n), opacity: 1 }], { duration: 420, easing: P.curve }); o.p.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: 160, fill: 'backwards' }) }
    }
    area = all.reduce(([a, b, c, d], n) => { const [w, h] = SIZE[n.kind]; return [Math.min(a, n.x - w / 2), Math.min(b, n.y - h / 2), Math.max(c, n.x + w / 2), Math.max(d, n.y + h / 2)] }, [-HUB / 2, -HUB / 2, HUB / 2, HUB / 2]); if (!held) fit(nodes.size && world.dataset.on)
    world.dataset.on = 1
  }
  // ---------- moving around: drag to move, the wheel to zoom ----------
  const show = soft => { world.classList.toggle('soft', !!soft && !still()); world.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.k})` }
  function fit(soft) {
    const W = box.clientWidth, H = box.clientHeight, [a, b, c, d] = area, top = 64, k = Math.max(.35, Math.min(1.15, (W - 40) / (c - a), (H - top - 32) / (d - b))); if (!W) return
    view = { k, x: W / 2 - (a + c) / 2 * k, y: top + (H - top - 32) / 2 - (b + d) / 2 * k }; fitB.hidden = true; show(soft)
  }
  const hold = () => { held = true; fitB.hidden = false }
  let drag = null, moved = false
  box.addEventListener('pointerdown', e => { if (e.button || e.target.closest('.mfit,.mquiet')) return; moved = false; drag = { x: e.clientX, y: e.clientY, v: view } })
  addEventListener('pointermove', e => { if (!drag) return; const z = box.currentCSSZoom || 1, dx = (e.clientX - drag.x) / z, dy = (e.clientY - drag.y) / z; if (!moved && Math.hypot(dx, dy) < 5) return; if (!moved) { moved = true; hold(); box.classList.add('held') } view = { ...drag.v, x: drag.v.x + dx, y: drag.v.y + dy }; show() })
  for (const n of ['pointerup', 'pointercancel']) addEventListener(n, () => { drag = null; box.classList.remove('held'); setTimeout(() => { moved = false }) })
  box.addEventListener('wheel', e => { if (!quiet.hidden) return; e.preventDefault(); const z = box.currentCSSZoom || 1, r = box.getBoundingClientRect(), x = (e.clientX - r.left) / z, y = (e.clientY - r.top) / z, k = Math.max(.35, Math.min(2, view.k * Math.exp(-e.deltaY * (e.ctrlKey ? .01 : .0015)))), q = k / view.k; view = { k, x: x - (x - view.x) * q, y: y - (y - view.y) * q }; hold(); show() }, { passive: false })
  new ResizeObserver(() => { if (!held && box.clientWidth) fit() }).observe(box)
  const pull = async () => { if (busy || document.hidden) return; busy = true; try { data = await req('map', {}); if (timer) draw() } catch {} finally { busy = false } }
  return { open() { held = false; clearInterval(timer); timer = setInterval(pull, 1500); if (data) draw(); pull() }, close() { clearInterval(timer); timer = 0 } }
}
