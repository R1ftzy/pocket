// The mascots of the other agents: small animals and friends on the same pixel grid as Clawd, 18 wide and 13 high.
// These are our own drawings, not the marks of the companies. Letters are colours (see `ink`); x: eyes, l: legs, < and >: arms.
// Codex is the exception: a soft dot that changes its shape, at the end of this file.
const legs = ['....ll......ll....', '....ll......ll....', '....ll......ll....']
const PETS = {
  // a star, and its small twin
  gemini: { ink: { a: '#a48df5', c: '#cf9cf0', b: '#7ba4f7', p: '#f3a6d4', e: '#3b2a6b', '>': '#f7d26c' }, art: ['........cc......>.', '.......cccc....>>>', '.......cccc.....>.', '......aaaaaa......', '.aaaaaaaaaaaaaaaa.', '..aaaaxaaaaxaaaa..', '...aaaxaaaaxaaa...', '....aapaeeapaa....', '....bbbbbbbbbb....', '....bbbbbbbbbb....', '...bbbbb..bbbbb...', '...bbb......bbb...', '...b..........b...'] },
  // a llama with a blanket on its back
  llama: { ink: { a: '#d3a878', b: '#fff6e6', c: '#efdcbd', e: '#5b3d25', p: '#e8a08f', r: '#d8564f', y: '#f3c351', l: '#cdb48d' }, art: ['...a...a..........', '..aacccaa.........', '..caaaaac.........', '..cxaaaxc.........', '..cxaaaxc.........', '..pbbebbp.........', '...cbbbc..........', '...ccccc..........', '...ccccc......cc..', '...cccrryyrrccccc.', '...cccrryyrrccc...', '...ll.ll..ll.ll...', '...ll.ll..ll.ll...'] },
  // a whale
  deepseek: { ink: { a: '#4a86e0', b: '#cfe3f8', d: '#8fd2f4', '<': '#3369bd' }, art: ['.....d..d.........', '......dd....aa.aa.', '...aaaaaaa..aaaaa.', '..aaaaaaaaa...aa..', '.aaxaaaaxaaaa.aa..', '.aaxaaaaxaaaaaaa..', '.aaaaaaaaaaaaaaa..', '.aabbbbbbaaaaaa...', '..bbbbbbbbbaaa....', '...<<bbbbb>>a.....', '...<<.....>>......', '..................', '..................'] },
  // a ghost
  opencode: { ink: { a: '#86c5cf', d: '#f0a3b4', l: '#86c5cf', '<': '#5fa3b0' }, art: ['......aaaaaa......', '....aaaaaaaaaa....', '...aaaaaaaaaaaa...', '...aaaaaaaaaaaa...', '...aaxaaaaaaxaa...', '...aaxaaaaaaxaa...', '.<<adaaaaaaaada>>.', '.<<aaaaaaaaaaaa>>.', '...aaaaaaaaaaaa...', '...aaaaaaaaaaaa...', '...aaaaaaaaaaaa...', '...lll..ll..lll...', '...l....ll....l...'] },
  // a panda
  qwen: { ink: { a: '#f0ede4', k: '#5d5c6b', q: '#a5a2b3', p: '#f3b3bd', e: '#2c2b33', l: '#5d5c6b', '<': '#5d5c6b' }, art: ['...kkk......kkk...', '..kkkkaaaaaakkkk..', '...kaaaaaaaaaak...', '..aaqqaaaaaaqqaa..', '..aqqxaaaaaaxqqa..', '..aqqxaaaaaaxqqa..', '..aqqpaaeeaapqqa..', '...aaaaaaaaaaaa...', '.<<kkkkkkkkkkkk>>.', '.<<kaaaaaaaaaak>>.', '...kaaaaaaaaaak...', '....ll......ll....', '....ll......ll....'] },
  // a penguin with flying goggles and a scarf
  copilot: { ink: { a: '#46699b', b: '#f6f2e8', g: '#dba544', h: '#c3ecf4', d: '#f29a38', r: '#dc5850', '<': '#375480' }, art: ['......aaaaaa......', '....gggggggggg....', '...aghhhgghhhga...', '...agggggggggga...', '...bbxbbaabbxbb...', '...bbxbbddbbxbb...', '...bbbbbddbbbbb...', '...rrrrrrrrrrrr...', '.<<abbbbbbbbrra>>.', '.<<abbbbbbbbrra>>.', '...abbbbbbbbbba...', '....aaaaaaaaaa....', '....ddd....ddd....'] },
  // a mouse
  cursor: { ink: { a: '#8f96a3', b: '#d8dce2', d: '#f0a8b8', e: '#e0738a', l: '#737a87', '<': '#737a87' }, art: ['..aaa........aaa..', '.aadaa......aadaa.', '.aadaaaaaaaaaadaa.', '..aaaaaaaaaaaaaa..', '...aaxaaaaaaxaa...', '...aaxaaaaaaxaa...', '...aaaaaeeaaaaa...', '.<<aaaabbbbaaaa>>.', '.<<aaaabbbbaaaa>>.', '....aaaaaaaaaa....', ...legs] },
  // a goose
  goose: { ink: { a: '#f1eee3', b: '#d6d1c1', d: '#f7a035', e: '#dc7c1e', p: '#f3b5a8', l: '#e98a27', '<': '#c4beab' }, under: 'a', art: ['....aaaa..........', '...aaaaaa.........', '...axaaaa.........', '.ddaxaaaa.........', 'dddapaaaa.........', '.ee.aaaaa.........', '.....aaaa......a..', '.....aaaa....aaa..', '.....aaaaaaaaaaa..', '.....aaa>>>>>>aa..', '.....baaa>>>>aab..', '......bbbbbbbbb...', '........l...l.....'] },
}
// Agents you added yourself get a slime, in a colour of its own that stays the same.
const slime = k => { const h = [...k].reduce((n, c) => (n * 31 + c.charCodeAt()) % 360, 7), c = l => `hsl(${h} 48% ${l}%)`; return { ink: { a: c(58), b: c(46), c: c(80), p: c(72), e: c(22), '<': c(46) }, art: ['..................', '.......aaaa.......', '.....aaaaaaaa.....', '....aaccaaaaaa....', '...aacaaaaaaaaa...', '...aaxaaaaaaxaa...', '..aaaxaaaaaaxaaa..', '..aapaaaeeaaapaa..', '.<aaaaaaeeaaaaaa>.', '.<aaaaaaaaaaaaaa>.', '.aaaaaaaaaaaaaaaa.', '.bbbbbbbbbbbbbbbb.', '..................'] } }
// The parts as [x, y, width, height, colour], one for each run of the same letter.
const cache = new Map()
export function pet(k) {
  if (cache.has(k)) return cache.get(k)
  const { ink, art, under } = Object.hasOwn(PETS, k) ? PETS[k] : slime(k), out = { skin: [], eyes: [], legs: [], l: [], r: [] }, part = { x: 'eyes', l: 'legs', '<': 'l', '>': 'r' }
  art.forEach((row, i) => { for (const m of row.matchAll(/([^.])\1*/g)) out[part[m[1]] || 'skin'].push([m.index, i - 2, m[0].length, 1, ink[m[1]] || m[1] === '>' && ink['<'] || '#1d1512']) })
  // A wing lies on the body, so there is body under it when it goes up.
  if (under) out.skin.push(...[...out.l, ...out.r].map(([x, y, w, h]) => [x, y, w, h, ink[under]]))
  // Behind the eyes is skin, so there is no hole when they blink.
  for (const [x, y] of out.eyes) out.skin.push([x, y, 1, 1, ink[art[y + 2][x - 1]]])
  cache.set(k, out); return out
}

// ---------- Codex: a soft dot with two eyes, which keeps turning into another shape and colour ----------
// A shape is how far its edge is from the middle, in RAYS directions, so any shape can turn into any other.
// `d` says how far a point is from the edge (below 0: inside). `eyes`: x, y, half the distance between them, size, and the white around them.
const RAYS = 60, soft = (k, ...d) => d.reduce((a, b) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k / 4 })
const bar = (x, y, x1, y1, x2, y2, r) => { const u = x2 - x1, v = y2 - y1, t = Math.max(0, Math.min(1, ((x - x1) * u + (y - y1) * v) / (u * u + v * v || 1))); return Math.hypot(x - x1 - u * t, y - y1 - v * t) - r }
const FORMS = [
  { c: [47, 151, 255], eyes: [0, -.9, 1.75, .78, 0], d: (x, y) => soft(1.6, Math.hypot(x, y) - 4.6, ...[0, 1, 2, 3, 4, 5].map(i => Math.hypot(x - 4.1 * Math.sin(i * Math.PI / 3 + .25), y + 4.1 * Math.cos(i * Math.PI / 3 + .25)) - 2.35)) }, // a flower
  { c: [150, 222, 52], eyes: [0, -4, 3.3, .98, 1.75], d: (x, y) => soft(1.5, bar(x, y, -2.6, 1.7, 2.6, 1.7, 4.5), Math.hypot(x - 3.3, y + 3.8) - 2.5, Math.hypot(x + 3.3, y + 3.8) - 2.5) }, // a frog
  { c: [255, 200, 32], eyes: [0, .1, 1.6, .78, 0], d: (x, y) => { const f = Math.max(y - 3.4, Math.abs(x) * .87 - y * .5 - 2.3); return Math.min(f < 0 ? f : 9, bar(x, y, 0, -4, 4.4, 3.4, 0), bar(x, y, 0, -4, -4.4, 3.4, 0), bar(x, y, -4.4, 3.4, 4.4, 3.4, 0)) - 2.5 } }, // a triangle
  { c: [240, 84, 200], eyes: [0, -1.5, 1.9, .82, 0], d: (x, y) => soft(1.2, bar(x, y, -3.1, -2.6, 0, 3.4, 3.1), bar(x, y, 3.1, -2.6, 0, 3.4, 3.1), Math.hypot(x, y - .7) - 4.55) }, // a heart
  { c: [140, 112, 255], eyes: [0, -.6, 1.8, .82, 0], d: (x, y) => Math.hypot(x, y) - 6.1 }, // a round one
].map(f => ({ ...f, edge: Array.from({ length: RAYS }, (_, i) => { const a = i / RAYS * 2 * Math.PI, x = Math.cos(a), y = Math.sin(a); let r = 10; while (r > 1 && f.d(x * r, y * r) > 0) r -= .02; return r }) }))
const EACH = 2600, mix = (a, b, q) => a + (b - a) * q
// The dot at time t: it rests in a shape, pulls itself together and springs into the next one. The colour never rests.
const dotAt = t => {
  const n = Math.floor(t / EACH), f = t / EACH - n, A = FORMS[n % FORMS.length], B = FORMS[(n + 1) % FORMS.length], p = Math.max(0, (f - .55) / .45)
  const q = p ? 1 - Math.exp(-6.5 * p) * Math.cos(7.5 * p) * (1 - p) : 0, pull = Math.sin(Math.min(1, p * 2.2) * Math.PI) * .1, breath = Math.sin(t / 520) * .018, sx = 1 + pull + breath, sy = 1 - pull - breath, turn = Math.sin(t / 900) * .07 + Math.sin(p * Math.PI) * .12, c = Math.cos(turn), s = Math.sin(turn)
  const at = (x, y) => [9 + (x * c - y * s) * sx, 5 + (x * s + y * c) * sy], pts = A.edge.map((r, i) => { const a = i / RAYS * 2 * Math.PI, k = mix(r, B.edge[i], q); return at(k * Math.cos(a), k * Math.sin(a)) }), mid = i => pts[i].map((v, j) => ((v + pts[(i + 1) % RAYS][j]) / 2).toFixed(2))
  let path = `M${mid(RAYS - 1)}`; for (let i = 0; i < RAYS; i++) path += `Q${pts[i].map(v => v.toFixed(2))} ${mid(i)}`
  const e = A.eyes.map((v, i) => mix(v, B.eyes[i], q)), look = Math.sin(t / 1700) * Math.sin(t / 610) * .55, z = t % 3700, shut = z < 150 ? .12 : p > 0 && p < .22 ? .35 : 1
  return { path, colour: `rgb(${A.c.map((v, i) => Math.round(mix(v, B.c[i], f)))})`, eyes: [-1, 1].map(k => [...at(e[0] + k * e[2] + look, e[1]), e[3], e[3] * 1.4 * shut, ...at(e[0] + k * e[2] + look * .5, e[1]), Math.max(0, e[4])]) }
}
// One clock for all of them, so two on the page always look the same. It stops when none is left, and rests with the battery saver on.
const live = new Set(); let tick = 0, odd = 0, ids = 0
const now = s => window.still?.() ? 0 : Date.now() % 13e7 * (s.classList.contains('type') ? 1.6 : 1), set = (n, o) => { for (const k in o) n.setAttribute(k, o[k]) }
const drawDot = (s, t) => { const p = dotAt(t), [body, light, w1, w2, e1, e2] = s.dot; set(body, { d: p.path, fill: p.colour }); set(light, { d: p.path }); p.eyes.forEach(([x, y, rx, ry, wx, wy, w], i) => { set([w1, w2][i], { cx: wx.toFixed(2), cy: wy.toFixed(2), r: w.toFixed(2) }); set([e1, e2][i], { cx: x.toFixed(2), cy: y.toFixed(2), rx: rx.toFixed(2), ry: ry.toFixed(2) }) }) }
const beat = () => {
  tick = 0; for (const s of live) if (!s.isConnected) live.delete(s)
  if (!live.size) return
  if ((odd ^= 1) && !window.still?.() && !document.documentElement.classList.contains('saver')) for (const s of live) drawDot(s, now(s))
  tick = requestAnimationFrame(beat)
}
export function dotPet(s) {
  const make = (n, o = {}, ...kids) => { const x = document.createElementNS('http://www.w3.org/2000/svg', n); set(x, o); x.append(...kids); return x }, id = 'dot' + ++ids
  s.dot = [make('path'), make('path', { fill: `url(#${id})` }), make('circle', { fill: '#fff' }), make('circle', { fill: '#fff' }), make('ellipse', { fill: '#15131a' }), make('ellipse', { fill: '#15131a' })]
  // Light from above left, a little shade below: that makes it look soft.
  s.append(make('radialGradient', { id, cx: .36, cy: .24, r: .85 }, make('stop', { offset: 0, 'stop-color': '#fff', 'stop-opacity': .42 }), make('stop', { offset: .45, 'stop-color': '#fff', 'stop-opacity': .04 }), make('stop', { offset: 1, 'stop-color': '#000', 'stop-opacity': .2 })), ...s.dot)
  s.classList.add('dotty'); drawDot(s, now(s)); live.add(s); tick ||= requestAnimationFrame(beat); return s
}
