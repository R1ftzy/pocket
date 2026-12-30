// The mascots of the other agents: small animals and friends on the same pixel grid as Clawd, 18 wide and 13 high.
// These are our own drawings, not the marks of the companies. Letters are colours (see `ink`); x: eyes, l: legs, < and >: arms.
const legs = ['....ll......ll....', '....ll......ll....', '....ll......ll....']
const PETS = {
  // a small computer
  codex: { ink: { a: '#55b89a', b: '#17302a', d: '#f2b84b', l: '#3d8d75', '<': '#3d8d75', x: '#b9ffe6' }, art: ['........dd........', '........aa........', '...aaaaaaaaaaaa...', '...abbbbbbbbbba...', '...abbxbbbbxbba...', '...abbxbbbbxbba...', '.<<abbbbbbbbbba>>.', '.<<aaaaaaaaaaaa>>.', '...aaaaaaaaaaaa...', '....aaaaaaaaaa....', ...legs] },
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
