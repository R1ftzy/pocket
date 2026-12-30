// The mascots of the other agents: small animals and friends on the same pixel grid as Clawd, 18 wide and 13 high.
// These are our own drawings, not the marks of the companies. Letters are colours (see `ink`); x: eyes, l: legs, < and >: arms.
// Codex is the exception: a dot that changes its shape, at the end of this file.
const legs = ['....ll......ll....', '....ll......ll....', '....ll......ll....']
const PETS = {
  // a star with four points, and its small twin
  antigravity: { ink: { a: '#a48df5', c: '#cf9cf0', b: '#7ba4f7', p: '#f3a6d4', e: '#3b2a6b', '>': '#f7d26c' }, art: ['........cc......>.', '.......cccc....>>>', '.......cccc.....>.', '......aaaaaa......', '.....aaaaaaaa.....', '...aaaaxaaxaaaa...', '.aaaaaaxaaxaaaaaa.', '...aaapaeeapaaa...', '.....bbbbbbbb.....', '......bbbbbb......', '.......bbbb.......', '.......bbbb.......', '........bb........'] },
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
// The colour that stands for each agent, on its page and in Stats. They stay apart from their neighbours in this order for colour-blind eyes too,
// on light and on dark (checked by computation), so the bars in Stats are stacked in this order. A new one goes to the end.
const TINTS = { claude: '#d86f4b', codex: '#7229d3', opencode: '#02a695', deepseek: '#3f7de0', goose: '#825d03', antigravity: '#d21091', llama: '#3c9822', cursor: '#ab89e2', copilot: '#1c774c', qwen: '#fe5792' }
export const tint = k => TINTS[k] || slime(k).ink.a, order = k => { const i = Object.keys(TINTS).indexOf(k); return i < 0 ? 99 : i }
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

// ---------- Codex: a dot with two eyes, which turns into other shapes and colours while it has nothing to do ----------
// Each row of a shape is its left and right half: how many pixels it is wide, or the pixels themselves. `eyes`: columns, row; `white`: around them.
const W = 18, H = 14, FORMS = [
  { c: [58, 150, 246], eyes: [6, 11, 5], rows: [4, 6, 12, 14, 14, 14, 12, 14, 14, 14, 12, 6, 4] }, // a flower
  { c: [134, 204, 62], eyes: [4, 13, 2], white: 1, rows: ['...aaa......aaa...', '..aaaaa....aaaaa..', '..aaaaaa..aaaaaa..', 14, 14, 16, 16, 16, 16, 16, 14, 12, 8] }, // a frog
  { c: [247, 196, 48], eyes: [7, 10, 6], rows: [2, 4, 4, 6, 8, 8, 10, 12, 12, 14, 16, 16, 14] }, // a triangle
  { c: [238, 96, 182], eyes: [6, 11, 3], rows: ['...aaaa....aaaa...', '..aaaaaa..aaaaaa..', 16, 16, 16, 16, 14, 12, 10, 8, 6, 4, 2] }, // a heart
  { c: [146, 116, 246], eyes: [6, 11, 5], rows: [6, 10, 12, 12, 14, 14, 14, 14, 14, 12, 12, 10, 6] }, // a round one
].map(f => {
  // For every pixel the way to the edge, above 0 inside. The mix of two of these is a shape between the two.
  const art = f.rows.map(r => typeof r === 'string' ? r : '.'.repeat((W - r) / 2) + 'a'.repeat(r) + '.'.repeat((W - r) / 2)), on = (x, y) => art[y]?.[x] === 'a', far = []
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const me = on(x, y); let d = 99; for (let v = -1; v <= H; v++) for (let u = -1; u <= W; u++) if (on(u, v) !== me) d = Math.min(d, Math.hypot(u - x, v - y)); far.push(me ? d - .5 : .5 - d) }
  return { ...f, far }
})
const REST = 2100, TURN = 800, EACH = REST + TURN, mix = (a, b, q) => a + (b - a) * q, tone = (c, k) => `rgb(${c.map(v => Math.round(k > 0 ? mix(v, 255, k) : v * (1 + k)))})`
// The dot at time t as [colour, pixels]. It rests in a shape, looks around and blinks; then it squashes and turns into the next one. The colour goes on all the time.
const dotAt = (t, works) => {
  const n = Math.floor(t / EACH), u = t - n * EACH, A = FORMS[n % FORMS.length], B = FORMS[(n + 1) % FORMS.length], p = works ? 0 : Math.max(0, (u - REST) / TURN), q = p * p * (3 - 2 * p), S = works ? FORMS[0] : A, E = works ? FORMS[0] : B
  const sq = p ? Math.sin(p * 2 * Math.PI) * .16 : 0, far = (x, y) => { const X = Math.round(8.5 + (x - 8.5) / (1 + sq)), Y = Math.round(12 + (y - 12) / (1 - sq)), i = Y * W + X; return X < 0 || Y < 0 || X >= W || Y >= H ? -9 : mix(S.far[i], E.far[i], q) }
  const on = Array.from({ length: H + 1 }, (_, y) => Array.from({ length: W }, (_, x) => y < H && far(x, y) > 0)), c = A.c.map((v, i) => mix(v, B.c[i], Math.round(u / EACH * 12) / 12)), px = ['', '', '', '', ''], put = (k, x, y) => { px[k] += `M${x} ${y - 2}h1v1h-1z` }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (on[y][x]) put(!on[y + 1][x] ? 2 : x < 9 && (!on[y - 1]?.[x] || !on[y][x - 1] && y < 6) ? 1 : 0, x, y)
  const near = q < .5 ? S : E, z = u % EACH, look = p ? 0 : z > 700 && z < 1100 ? -1 : z > 1200 && z < 1600 ? 1 : 0, shut = z > 300 && z < 420 || p > .1 && p < .35, ey = Math.round(mix(S.eyes[2], E.eyes[2], q) + sq * 5)
  for (const k of [0, 1]) { const ex = Math.round(mix(S.eyes[k], E.eyes[k], q)); if (near.white) for (let v = 0; v < 3; v++) for (let w = -1; w < 2; w++) put(3, ex + w, ey - 1 + v); if (!shut) put(4, ex + look, ey); put(4, ex + look, ey + 1) }
  return [[tone(c, 0), px[0]], [tone(c, .38), px[1]], [tone(c, -.22), px[2]], ['#fff', px[3]], ['#1d1512', px[4]]]
}
// One clock for all of them, so two on the page always look the same. Twelve pictures a second, as sprites have.
// It looks for the dots on the page each time: one that is taken off and put back later goes on moving.
const all = document.getElementsByClassName('dotty'); let tick = 0
// Only what changed is written, and the dot is a layer of its own (app.css): or the glass and the row around it would be drawn again twelve times a second, and flicker.
const drawDot = s => { const works = s.classList.contains('type'), was = s.was ||= []; dotAt(window.still?.() || s.classList.contains('still') ? 3 * EACH : Date.now() % 145e8, works).forEach(([c, d], i) => { const k = c + d; if (was[i] === k) return; was[i] = k; s.dot[i].setAttribute('fill', c); s.dot[i].setAttribute('d', d); if (i === 2) for (const a of s.querySelectorAll('.arm')) a.setAttribute('fill', c) }) }
const beat = () => { if (!document.hidden && !window.still?.()) for (const s of all) if (s.dot && (!s.checkVisibility || s.checkVisibility({ visibilityProperty: true }))) drawDot(s) }
// `lap`: the laptop and the hands, for while it works.
export function dotPet(s, ...lap) {
  s.dot = Array.from({ length: 5 }, () => document.createElementNS('http://www.w3.org/2000/svg', 'path')); s.append(...s.dot, ...(s.classList.contains('type') ? lap : []))
  drawDot(s); if (s.classList.contains('still')) return s          // where the other figures rest it rests too, as the pink heart
  s.classList.add('dotty'); tick ||= setInterval(beat, 83); return s
}
