// The mascots of the other agents: small animals and friends on the same pixel grid as Clawd, 18 wide and 13 high.
// These are our own drawings, not the marks of the companies. Letters are colours (see `ink`); x: eyes, l: legs, < and >: arms.
const legs = ['....ll......ll....', '....ll......ll....', '....ll......ll....']
const PETS = {
  // a small computer
  codex: { ink: { a: '#55b89a', b: '#17302a', d: '#f2b84b', l: '#3d8d75', '<': '#3d8d75', x: '#b9ffe6' }, art: ['........dd........', '........aa........', '...aaaaaaaaaaaa...', '...abbbbbbbbbba...', '...abbxbbbbxbba...', '...abbxbbbbxbba...', '.<<abbbbbbbbbba>>.', '.<<aaaaaaaaaaaa>>.', '...aaaaaaaaaaaa...', '....aaaaaaaaaa....', ...legs] },
  // a star
  gemini: { ink: { a: '#a08af0', b: '#7ea2f6', d: '#f5cf6b', l: '#7ea2f6', '<': '#a08af0' }, art: ['........aa.....d..', '........aa....ddd.', '.......aaaa....d..', '......aaaaaa......', '....aaxaaaaxaa....', '.<<aaaxaaaaxaaa>>.', '.<<aaaaaaaaaaaa>>.', '....bbbbbbbbbb....', '......bbbbbb......', '......bbbbbb......', '......ll..ll......', '......ll..ll......', '......ll..ll......'] },
  // a llama
  llama: { ink: { a: '#e6c491', b: '#f6e6ca', c: '#c79a62', e: '#5b3d25', l: '#a87c49', '<': '#a87c49' }, art: ['....a...a.........', '....aa.aa.........', '...ccccccc........', '...axaaaxa........', '...axaaaxa........', '...abbbbba........', '....bbebb.........', '....ccccc.....cc..', '....cccccccccccc..', '...<<ccccccccc>>..', '....ccccccccccc...', '....ll.....ll.....', '....ll.....ll.....'] },
  // a whale
  deepseek: { ink: { a: '#4a86e0', b: '#cfe3f8', d: '#8fd2f4', '<': '#3369bd' }, art: ['.....d..d.........', '......dd....aa.aa.', '...aaaaaaa..aaaaa.', '..aaaaaaaaa...aa..', '.aaxaaaaxaaaa.aa..', '.aaxaaaaxaaaaaaa..', '.aaaaaaaaaaaaaaa..', '.aabbbbbbaaaaaa...', '..bbbbbbbbbaaa....', '...<<bbbbb>>a.....', '...<<.....>>......', '..................', '..................'] },
  // a ghost
  opencode: { ink: { a: '#86c5cf', d: '#f0a3b4', l: '#86c5cf', '<': '#5fa3b0' }, art: ['......aaaaaa......', '....aaaaaaaaaa....', '...aaaaaaaaaaaa...', '...aaaaaaaaaaaa...', '...aaxaaaaaaxaa...', '...aaxaaaaaaxaa...', '.<<adaaaaaaaada>>.', '.<<aaaaaaaaaaaa>>.', '...aaaaaaaaaaaa...', '...aaaaaaaaaaaa...', '...aaaaaaaaaaaa...', '...lll..ll..lll...', '...l....ll....l...'] },
  // a bear
  qwen: { ink: { a: '#bd7a9c', b: '#f3dae5', d: '#f0b3ca', e: '#4a2438', l: '#9c5d7e', '<': '#9c5d7e' }, art: ['...aaa......aaa...', '...ada......ada...', '...aaaaaaaaaaaa...', '..aaaaaaaaaaaaaa..', '..aaaxaaaaaaxaaa..', '..aaaxaaaaaaxaaa..', '..aaaabbbbbbaaaa..', '.<<aaabbeebbaaa>>.', '.<<aaaabbbbaaaa>>.', '....aaaaaaaaaa....', ...legs] },
  // a pilot
  copilot: { ink: { a: '#8b5c3e', b: '#c4e8f0', c: '#dfbd62', d: '#dd5a50', f: '#f0c79e', l: '#6d462e', '<': '#8b5c3e' }, art: ['....aaaaaaaaaa....', '...aaaaaaaaaaaa...', '...aaaaaaaaaaaa...', '..cccccccccccccc..', '..cbbxbbccbbxbbc..', '..cbbxbbccbbxbbc..', '..cccccccccccccc..', '...affffffffffa...', '.<<dddddddddddd>>.', '.<<.aaaaaaaadda>>.', ...legs] },
  // a mouse
  cursor: { ink: { a: '#8f96a3', b: '#d8dce2', d: '#f0a8b8', e: '#e0738a', l: '#737a87', '<': '#737a87' }, art: ['..aaa........aaa..', '.aadaa......aadaa.', '.aadaaaaaaaaaadaa.', '..aaaaaaaaaaaaaa..', '...aaxaaaaaaxaa...', '...aaxaaaaaaxaa...', '...aaaaaeeaaaaa...', '.<<aaaabbbbaaaa>>.', '.<<aaaabbbbaaaa>>.', '....aaaaaaaaaa....', ...legs] },
  // a goose
  goose: { ink: { a: '#dcd8ca', d: '#f0983e', l: '#e0832b', '<': '#b5b09e' }, art: ['....aaaaaaa.......', '....aaaaaaa.......', '....axaaaxa.......', '....axaaaxa.......', '....aadddaa.......', '....aadddaa.......', '.....aaaaa........', '.....aaaaa.....aa.', '...aaaaaaaaaaaaaa.', '...<<<aaaaa>>>aa..', '....<<aaaaa>>aa...', '.....l.....l......', '.....ll....ll.....'] },
}
// Agents you added yourself get a slime, in a colour of its own that stays the same.
const slime = k => { const h = [...k].reduce((n, c) => (n * 31 + c.charCodeAt()) % 360, 7), c = l => `hsl(${h} 48% ${l}%)`; return { ink: { a: c(58), b: c(46), c: c(76), '<': c(46) }, art: ['..................', '..................', '......aaaaaa......', '....aaccaaaaaa....', '...aaxaaaaaaxaa...', '...aaxaaaaaaxaa...', '..aaaaaaaaaaaaaa..', '.<aaaaaaaaaaaaaa>.', '.<aaaaaaaaaaaaaa>.', '..aaaaaaaaaaaaaa..', '..aaaaaaaaaaaaaa..', '..bbbbbbbbbbbbbb..', '..................'] } }
// The parts as [x, y, width, height, colour], one for each run of the same letter.
const cache = new Map()
export function pet(k) {
  if (cache.has(k)) return cache.get(k)
  const { ink, art } = Object.hasOwn(PETS, k) ? PETS[k] : slime(k), out = { skin: [], eyes: [], legs: [], l: [], r: [] }, part = { x: 'eyes', l: 'legs', '<': 'l', '>': 'r' }
  art.forEach((row, i) => { for (const m of row.matchAll(/([^.])\1*/g)) out[part[m[1]] || 'skin'].push([m.index, i - 2, m[0].length, 1, ink[m[1] === '>' ? '<' : m[1]] || '#1d1512']) })
  // Behind the eyes is skin, so there is no hole when they blink.
  for (const [x, y] of out.eyes) out.skin.push([x, y, 1, 1, ink[art[y + 2][x - 1]]])
  cache.set(k, out); return out
}
