// The mascots of the other agents: small animals and friends on the same pixel grid as Clawd, 18 wide and 13 high.
// These are our own drawings, not the marks of the companies. Letters are colours (see `ink`); x: eyes, l: legs, < and >: arms.
// Codex is the exception: a cluster of dots, at the end of this file.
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

// ---------- Codex: twenty dots that keep forming other shapes and changing colour ----------
const MANY = 20, SHAPES = (() => {
  const all = f => Array.from({ length: MANY }, (_, i) => f(i, i / MANY * 2 * Math.PI)), line = (n, ...p) => Array.from({ length: n }, (_, i) => { const t = i / (n - 1) * (p.length - 1), k = Math.min(p.length - 2, Math.floor(t)), q = t - k; return [p[k][0] + (p[k + 1][0] - p[k][0]) * q, p[k][1] + (p[k + 1][1] - p[k][1]) * q, .95] })
  // Dots at equal steps along a curve, which `f` gives for 0 to 1. A closed one does not come back onto its first dot.
  const along = (f, open, size) => { const p = Array.from({ length: 401 }, (_, i) => f(i / 400)), d = [0]; for (let i = 1; i < 401; i++) d.push(d[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1])); return all(i => [...p[Math.max(0, d.findIndex(x => x >= d[400] * i / (MANY - (open ? 1 : 0)) - 1e-9))], size]) }, T = 2 * Math.PI
  const star = i => { const r = i % 2 ? 2.7 : 6.3, a = i * Math.PI / 5 - Math.PI / 2; return [r * Math.cos(a), r * Math.sin(a) + .4] }
  const l = [
    all(i => { const r = 5.6 * Math.sqrt((i + .5) / MANY), a = i * 2.39996; return [r * Math.cos(a), r * Math.sin(a), 1.3 - r * .06] }), // a ball
    all((_, a) => [5.5 * Math.cos(a), 5.5 * Math.sin(a), .95]), // a ring
    all(i => { const p = star(i >> 1), q = star((i >> 1) + 1); return i % 2 ? [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, .85] : [...p, 1.05] }), // a star
    along(t => [7.6 * Math.cos(t * T), 7.4 * Math.sin(t * T) * Math.cos(t * T)], false, 1), // an eight on its side
    [...line(12, [-7, -4.6], [-1.6, 0], [-7, 4.6]), ...line(8, [1, 4.6], [7, 4.6])], // the prompt of a terminal
    along(t => [(t - .5) * 15, 3.6 * Math.sin(t * 2 * T)], true, 1), // a wave
    along(t => { const a = t * T; return [6.2 * Math.sin(a) ** 3, -(4.9 * Math.cos(a) - 1.9 * Math.cos(2 * a) - .75 * Math.cos(3 * a) - .38 * Math.cos(4 * a)) - .6] }, false, 1), // a heart
  ]
  // Each dot goes to a near place in the next shape: swap two of them for as long as that makes the ways shorter.
  const way = (p, q) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2
  for (let n = 1; n < l.length; n++) for (let again = true; again;) { again = false; const p = l[n - 1], q = l[n]; for (let i = 0; i < MANY; i++) for (let j = 0; j < i; j++) if (way(p[i], q[j]) + way(p[j], q[i]) < way(p[i], q[i]) + way(p[j], q[j]) - 1e-6) { [q[i], q[j]] = [q[j], q[i]]; again = true } }
  return l
})()
const HUES = [[31, 184, 140], [44, 164, 232], [124, 124, 246], [214, 104, 226], [246, 104, 134], [240, 148, 52]], EACH = 1700
// The place, size and colour of every dot at time t. A dot sets off a little after the one before it, and rests shortly in each shape.
const dotsAt = t => {
  const n = Math.floor(t / EACH), f = t / EACH - n, A = SHAPES[n % SHAPES.length], B = SHAPES[(n + 1) % SHAPES.length], turn = Math.sin(t / 1300) * .12, c = Math.cos(turn), s = Math.sin(turn)
  return A.map((a, i) => {
    const b = B[i], q = Math.max(0, Math.min(1, (f - .28 - i / MANY * .14) / .58)), e = q * q * q * (q * (q * 6 - 15) + 10), m = k => a[k] + (b[k] - a[k]) * e, x = m(0), y = m(1), r = m(2) * (1 + .1 * Math.sin(t / 420 + i * 1.9))
    const h = (t / 1900 + (x + y) / 13 + HUES.length) % HUES.length, k = Math.floor(h), z = HUES[(k + 1) % HUES.length]
    return [(9 + x * c - y * s).toFixed(2), (5 + x * s + y * c).toFixed(2), r.toFixed(2), `rgb(${HUES[k].map((v, j) => Math.round(v + (z[j] - v) * (h - k)))})`]
  })
}
// One clock for all of them, so two on the page always look the same. It stops when none is left, and rests with the battery saver on.
const live = new Set(); let tick = 0, odd = 0
const drawDots = (s, t) => { const p = dotsAt(t); for (let i = 0; i < MANY; i++) { const c = s.children[i], d = p[i]; c.setAttribute('cx', d[0]); c.setAttribute('cy', d[1]); c.setAttribute('r', d[2]); c.setAttribute('fill', d[3]) } }
const beat = () => {
  tick = 0; for (const s of live) if (!s.isConnected) live.delete(s)
  if (!live.size) return
  if (odd ^= 1) { const rest = window.still?.() || document.documentElement.classList.contains('saver'); if (!rest) for (const s of live) drawDots(s, Date.now() % 1e8 * (s.classList.contains('type') ? 1.7 : 1)) }
  tick = requestAnimationFrame(beat)
}
export function dotPet(s) {
  for (let i = 0; i < MANY; i++) s.append(document.createElementNS('http://www.w3.org/2000/svg', 'circle'))
  s.classList.add('dotty'); drawDots(s, window.still?.() ? 0 : Date.now() % 1e8 * (s.classList.contains('type') ? 1.7 : 1)); live.add(s); tick ||= requestAnimationFrame(beat); return s
}
