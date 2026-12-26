// Runs before the page is drawn, so the right colours and fonts show at once.
(() => {
  const get = (k, d) => { try { return JSON.parse(localStorage.getItem('pocket.' + k)) ?? d } catch { return d } }
  const put = (k, v) => { try { localStorage.setItem('pocket.' + k, JSON.stringify(v)) } catch {} }
  // The single font choice of earlier versions becomes the font of each part of the page.
  const old = get('font', null)
  if (old && !get('fonts', null)) {
    const B = { inter: 'Inter', manrope: 'Manrope', grotesk: 'Space Grotesk', mono: 'JetBrains Mono' }, f = {}
    if (B[old]) f.ui = f.read = { kind: 'google', name: B[old] }
    if (old === 'news') f.read = { kind: 'google', name: 'Newsreader' }
    put('fonts', f)
  }
  try { localStorage.removeItem('pocket.font') } catch {}

  // A pastel rainbow in its own order, between Clay and Graphite. On light the accent is deeper, so that text in it can be read.
  // name, accent on light, accent on dark, tint, page colour and glow colours of the r1ytm style
  const COLOURS = {
    clay: ['Clay', '#b9522f', '#d97a55', '', '#100d0b', ['#b9522f', '#7a4a2e', '#d97a55', '#5c4a6e']],
    coral: ['r1ytm coral', '#b83a44', '#ff9c9c', '#fa586a', '#0c0a0c', ['#fa586a', '#5856d6', '#7d2f4e', '#30405c']],
    ember: ['Ember', '#a8541c', '#ffc08a', '#ff5e3a', '#0a0303', ['#ff5e3a', '#ff2d55', '#ff9500', '#7a1f12']],
    sunset: ['Sunset', '#80651a', '#fae48c', '#ff9500', '#120814', ['#ff9500', '#ff2d55', '#af52de', '#ffcc00']],
    forest: ['Forest', '#2f7a48', '#a3e6b0', '#3f9a63', '#060d09', ['#34a860', '#1f7a6a', '#7a9c3a', '#1e4a3a']],
    aurora: ['Aurora', '#1f757f', '#95e2ea', '#00c7be', '#04060d', ['#00c7be', '#34c759', '#5856d6', '#30b0ff']],
    ocean: ['Ocean', '#2f69b5', '#9ccaff', '#3d7bd9', '#060b16', ['#3d7bd9', '#30b0ff', '#5856d6', '#1b4f72']],
    violet: ['Violet', '#5f55c4', '#b7b3ff', '#7a5cff', '#0a0814', ['#7a5cff', '#b05cff', '#4456d6', '#3c2a78']],
    nebula: ['Nebula', '#8a45ac', '#dbb0fa', '#c45cd6', '#04030c', ['#5856d6', '#ff6ec7', '#007aff', '#af52de']],
    candy: ['Candy', '#b03a72', '#ffb0d5', '#ff6ec7', '#1a0f1f', ['#ff6ec7', '#ff2d55', '#ff8fab', '#d6214f']],
    graphite: ['Graphite', '#3f4148', '#d3d5dc', '#808592', '#0a0a0c', ['#4a4d57', '#33363f', '#5b5f6b', '#26282f']],
  }
  const SIZES = { text: { s: '.94', m: '1', l: '1.15', x: '1.3' }, code: { s: '.9', m: '1', l: '1.15', x: '1.3' }, ui: { s: '.9', m: '1', l: '1.15', x: '1.3' }, width: { n: '680px', m: '820px', w: '1040px', f: '2400px' } }
  const GLASS = { alpha: 50, blur: 28, sat: 200, rim: 8, radius: 22 }
  const BG = { kind: 'theme', color: '#101014', glows: ['#00c7be', '#5856d6', '#ff2d55'], dim: 35, blur: 0, name: '' }
  const UI = 'system-ui,-apple-system,Roboto,sans-serif', SERIF = 'ui-serif,"Iowan Old Style","Noto Serif",Georgia,serif', MONO = 'ui-monospace,"Roboto Mono",Menlo,monospace'
  const LOCAL = { Inter: 'Inter', Manrope: 'Manrope', 'Space Grotesk': 'Grotesk', Newsreader: 'News', 'JetBrains Mono': 'Jet' }    // shipped with Pocket
  const GOOGLE = ['Inter', 'Manrope', 'Space Grotesk', 'Newsreader', 'Geist', 'Roboto', 'Poppins', 'Montserrat', 'DM Sans', 'Outfit', 'Plus Jakarta Sans', 'Figtree', 'Urbanist', 'Sora', 'Lexend', 'Bricolage Grotesque',
    'Rubik', 'Nunito', 'Work Sans', 'Lato', 'Open Sans', 'Syne', 'Lora', 'Merriweather', 'Fraunces', 'Source Serif 4', 'Literata', 'EB Garamond', 'Atkinson Hyperlegible', 'Pixelify Sans', 'Comfortaa']
  const GOOGLE_CODE = ['JetBrains Mono', 'Fira Code', 'Source Code Pro', 'IBM Plex Mono', 'Space Mono', 'Roboto Mono', 'Inconsolata', 'Geist Mono', 'DM Mono']
  const sys = matchMedia('(prefers-color-scheme: dark)'), less = matchMedia('(prefers-reduced-motion:reduce)')
  const mix = (c, n, b) => `color-mix(in oklab,${c} ${n}%,${b})`
  const lum = c => { const n = parseInt(c.slice(1), 16), f = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4 }; return .2126 * f(n >> 16) + .7152 * f(n >> 8 & 255) + .0722 * f(n & 255) }
  const ok = c => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)

  // Colour arithmetic for a shade of your own: h 0-360, s and l 0-1.
  const hsl = (h, s, l) => { const a = s * Math.min(l, 1 - l), f = n => { const k = (n + h / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0') }; return '#' + f(0) + f(8) + f(4) }
  const hue = c => { const [r, g, b] = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255), M = Math.max(r, g, b), d = M - Math.min(r, g, b); return d ? ((M === r ? (g - b) / d : M === g ? 2 + (b - r) / d : 4 + (r - g) / d) * 60 + 360) % 360 : 0 }
  const onIt = c => lum(c) > .19 ? '#141013' : '#fff'

  // Pictures and font files are kept in the browser's own database.
  let dbp
  const db = () => dbp ??= new Promise((y, n) => { const r = indexedDB.open('pocket', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => y(r.result); r.onerror = () => n(r.error) })
  const idb = {
    get: async k => { const d = await db(); return new Promise((y, n) => { const q = d.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => y(q.result); q.onerror = () => n(q.error) }) },
    set: async (k, v) => { const d = await db(); return new Promise((y, n) => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = y; t.onerror = () => n(t.error) }) },
  }

  // Every colour of the page, for a colour theme. own: with the colours the user picked.
  function palette(key, own = true) {
    const glass = get('style', 'app') === 'r1ytm', app = !glass && get('style', 'app') !== 'claude', t = get('theme', 'auto'), dark = glass || (t === 'auto' ? sys.matches : t === 'dark'), oled = dark && get('oled', false)
    const shade = own && !key && ok(get('shade', null)) ? get('shade') : ''
    key = key || get('colour', null) || (glass ? 'coral' : 'clay')
    const h = shade && hue(shade), [name, light, bright, tint0, base0, glow0] = shade ? ['Your shade', shade, shade, shade, hsl(h, .4, .045), [shade, hsl((h + 40) % 360, .7, .5), hsl((h + 320) % 360, .6, .42), hsl(h, .45, .26)]] : COLOURS[key] || COLOURS.clay, c = own ? get('colors', {}) : {}
    const accent = ok(c.accent) ? c.accent : dark ? bright : light, tint = ok(c.tint) ? c.tint : tint0
    const p = { key: shade ? '' : key, shade, name, glass, app, dark, oled, accent, on: onIt(accent), custom: c }
    p.text = ok(c.text) ? c.text : glass ? '#f5f5f7' : dark ? '#f3f1ea' : '#1f1e1c'
    if (glass) {
      p.base = oled ? '#000000' : ok(c.base) ? c.base : base0; p.glow = oled ? [] : glow0; p.tint = ok(c.tint) ? c.tint : '#282828'
      p.bg = p.base; p.card = mix(p.tint, 60, 'transparent'); p.user = 'rgb(255 255 255/.1)'
    } else {
      const S = oled ? { bg: '#000000', side: '#000000', card: '#0f0f0e', user: '#1b1b19', line: '#2e2d2a' }
        : tint ? (dark ? { bg: mix(tint, 9, '#1f1f21'), side: mix(tint, 8, '#18181a'), card: mix(tint, 10, '#2a2a2d'), user: mix(tint, 9, '#121214'), line: mix(tint, 16, '#434348') }
          : { bg: mix(tint, 4, '#fcfcfc'), side: mix(tint, 8, '#f6f6f6'), card: mix(tint, 1, '#fff'), user: mix(tint, 13, '#efefef'), line: mix(tint, 16, '#dcdcdc') })
        : app ? (dark ? { bg: '#1a1a19', side: '#121211', card: '#272725', user: '#2b3644', line: '#363633' } : { bg: '#ffffff', side: '#f3f3f1', card: '#ffffff', user: '#e6eff9', line: '#e6e6e2' })
        : dark ? { bg: '#262624', side: '#1f1e1d', card: '#30302e', user: '#171716', line: '#45443f' } : { bg: '#faf9f5', side: '#f2f0e8', card: '#ffffff', user: '#ece9de', line: '#dedbd0' }
      Object.assign(p, S); if (ok(c.base) && !oled) p.bg = c.base; p.tint = tint || (dark ? '#30302e' : '#ffffff'); p.base = p.bg; p.glow = []
    }
    return p
  }

  // ---------- fonts: ui is the interface, read is Claude's replies, code is code ----------
  const status = { ui: '', read: '', code: '' }, links = {}, faces = {}
  const tell = () => dispatchEvent(new Event('pocket-look'))
  const installed = n => { const c = document.createElement('canvas').getContext('2d'), t = 'mmmmmmmmmlli1WQ@#&'; return ['monospace', 'serif', 'sans-serif'].some(b => { c.font = `72px ${b}`; const w = c.measureText(t).width; c.font = `72px "${n}", ${b}`; return c.measureText(t).width !== w }) }
  const fontDefaults = sans => ({ ui: sans ? 'Inter,' + UI : UI, read: sans ? 'Inter,' + UI : SERIF, code: MONO })
  function family(slot, f, def) {
    const name = String(f?.name || '').replace(/["\\]/g, '').trim()
    if (links[slot] && (f?.kind !== 'google' || links[slot].dataset.name !== name)) { links[slot].remove(); delete links[slot] }
    if (!f || f.kind === 'default' || (!name && f.kind !== 'file')) { status[slot] = ''; return def }
    if (f.kind === 'google') {
      if (LOCAL[name]) { status[slot] = 'Shipped with Pocket'; return `${LOCAL[name]},${def}` }
      if (!links[slot]) {
        const l = links[slot] = document.createElement('link'); l.rel = 'stylesheet'; l.dataset.name = name; l.href = 'gfont.css?family=' + encodeURIComponent(name)
        status[slot] = 'Loading from Google Fonts…'
        l.onload = () => { status[slot] = 'Loaded from Google Fonts'; tell() }
        l.onerror = () => { status[slot] = navigator.onLine ? 'Not found on Google Fonts. Check the spelling' : 'Could not reach Google Fonts'; tell() }
        document.head.append(l)
      }
      return `"${name}",${def}`
    }
    if (f.kind === 'device') { status[slot] = installed(name) ? '' : 'Not found on this device'; return `"${name}",${def}` }
    if (f.kind === 'file') {
      const fam = 'Pocket file ' + slot
      if (!faces[slot]) {
        faces[slot] = idb.get('font-' + slot).then(async buf => { if (!buf) throw 0; const x = new FontFace(fam, buf); await x.load(); document.fonts.add(x); status[slot] = ''; tell(); return x })
          .catch(() => { status[slot] = 'The saved font file is gone. Choose it again'; delete faces[slot]; tell() })
      }
      return `"${fam}",${def}`
    }
    return def
  }
  async function setFont(slot, file) {
    const buf = await file.arrayBuffer(), x = new FontFace('Pocket test', buf); await x.load()     // fails when it is not a font
    await idb.set('font-' + slot, buf); delete faces[slot]
    for (const f of document.fonts) if (f.family.replace(/"/g, '') === 'Pocket file ' + slot) document.fonts.delete(f)
    const fs = get('fonts', {}); fs[slot] = { kind: 'file', name: file.name.slice(0, 60) }; put('fonts', fs); applyTheme()
  }

  // ---------- background: one fixed layer behind the page, for the r1ytm style ----------
  let layer, pic, dim, imgUrl = '', imgRun = 0
  // The colours of the picture, for the projects in the chat list: its pixels in groups of the same colour, the vivid ones first,
  // and each one unlike the one before it. In OKLab, where equal steps look equal. They are kept, so that a page that opens has them at once.
  async function readTints(url) {
    const im = new Image(); im.src = url; await im.decode(); const c = document.createElement('canvas'), w = c.width = 56, h = c.height = Math.max(8, Math.min(120, Math.round(56 * im.naturalHeight / im.naturalWidth) || 56)), x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0, w, h)
    const d = x.getImageData(0, 0, w, h).data, lin = v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4, px = [], far = (a, b) => ((a[0] - b[0]) * .6) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2
    for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 128) continue; const R = lin(d[i]), G = lin(d[i + 1]), B = lin(d[i + 2]), l = Math.cbrt(.4122 * R + .5363 * G + .0815 * B), m = Math.cbrt(.2119 * R + .6807 * G + .1074 * B), s = Math.cbrt(.0883 * R + .2817 * G + .63 * B); px.push([.2105 * l + .7936 * m - .0041 * s, 1.978 * l - 2.4286 * m + .4506 * s, .0259 * l + .7828 * m - .8087 * s]) }
    if (!px.length) return []
    const near = (p, l) => { let k = 0, b = 9; l.forEach((q, i) => { const e = far(p, q); if (e < b) { b = e; k = i } }); return [k, b] }, vivid = p => Math.hypot(p[1], p[2]); let mid = [px.reduce((a, p) => vivid(p) > vivid(a) ? p : a)]
    while (mid.length < 12) mid.push(px.reduce((a, p) => { const e = near(p, mid)[1]; return e > a[1] ? [p, e] : a }, [px[0], -1])[0])
    let size = []; for (let n = 0; n < 8; n++) { const sum = mid.map(() => [0, 0, 0, 0]); for (const p of px) { const s = sum[near(p, mid)[0]]; s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; s[3]++ } mid = mid.map((q, i) => sum[i][3] ? sum[i].slice(0, 3).map(v => v / sum[i][3]) : q); size = sum.map(s => s[3] / px.length) }
    let l = mid.map((p, i) => ({ p, s: Math.sqrt(size[i]) * (.012 + vivid(p)) })).filter((t, i) => size[i] > .003 && t.p[0] > .13).sort((a, b) => b.s - a.s), keep = []
    for (const t of l) if (keep.length < 8 && keep.every(k => far(k.p, t.p) > .0011)) keep.push(t)
    const out = []; while (keep.length) { const last = out.at(-1), k = last ? keep.reduce((a, t) => far(t.p, last.p) * (.02 + t.s) > far(a.p, last.p) * (.02 + a.s) ? t : a) : keep[0]; out.push(k); keep = keep.filter(t => t !== k) }
    return out.map(({ p }) => ({ l: +Math.max(.46, Math.min(.76, p[0])).toFixed(3), c: +Math.max(.035, Math.min(.16, vivid(p) * 1.35)).toFixed(3), h: Math.round((Math.atan2(p[2], p[1]) * 180 / Math.PI + 360) % 360) }))
  }
  let tintsOf = ''
  const pickTints = async url => { if (tintsOf === url) return; tintsOf = url; try { const t = await readTints(url); if (tintsOf !== url) return; const old = JSON.stringify(LOOK.tints); put('bgTints', t); LOOK.tints = t; if (JSON.stringify(t) !== old) dispatchEvent(new Event('pocket-tints')) } catch {} }
  async function applyBg(p) {
    if (!document.body) return addEventListener('DOMContentLoaded', () => applyBg(palette()), { once: true })
    if (!layer) { layer = document.createElement('div'); layer.id = 'bg'; pic = document.createElement('i'); dim = document.createElement('i'); dim.className = 'dim'; layer.append(pic, dim); document.body.prepend(layer) }
    const b = { ...BG, ...get('bg', {}) }, run = ++imgRun
    // Modern can be light or dark, so its veil is the page's own colour and never thinner than the text needs.
    dim.style.opacity = p.app ? (b.kind === 'image' ? (p.dark ? .16 + b.dim / 100 * .7 : .4 + b.dim / 100 * .55) : p.dark ? .2 : .4) : b.kind === 'image' ? b.dim / 100 : 0; dim.style.background = p.app ? p.bg : ''
    pic.className = b.kind === 'image' ? 'img' : 'glow'
    pic.style.filter = b.kind === 'image' && b.blur ? `blur(${b.blur}px)` : ''
    pic.style.inset = b.kind === 'image' && b.blur ? `-${b.blur * 2}px` : ''
    const g = b.kind === 'glows' ? b.glows : b.kind === 'theme' ? p.glow : []
    if (b.kind === 'color') layer.style.background = b.color; else layer.style.background = ''
    if (b.kind !== 'image') { pic.style.backgroundImage = g.length ? [[12, 8, 60, 50], [95, 30, 55, 50], [70, 105, 60, 45], [5, 95, 45, 40]].slice(0, g.length).map(([x, y, w, h], i) => `radial-gradient(${w}vmax ${h}vmax at ${x}% ${y}%,${g[i]},transparent 70%)`).join(',') : 'none'; return }
    if (!imgUrl) { let blob; try { blob = await idb.get('bg-image') } catch {} if (run !== imgRun) return; if (!blob) { pic.style.backgroundImage = 'none'; return } imgUrl = URL.createObjectURL(blob) }
    pic.style.backgroundImage = `url("${imgUrl}")`; pickTints(imgUrl)
  }
  async function setImage(file) {
    const u = URL.createObjectURL(file), im = new Image(); im.src = u
    try { await im.decode() } finally { URL.revokeObjectURL(u) }       // fails when it is not a picture
    await idb.set('bg-image', file); if (imgUrl) URL.revokeObjectURL(imgUrl); imgUrl = ''
    put('bg', { ...BG, ...get('bg', {}), kind: 'image', name: file.name.slice(0, 60) }); applyTheme()
  }

  const VARS = ['--acc', '--on', '--ink', '--dim', '--bg', '--side', '--card', '--user', '--line', '--base', '--gt', '--ga', '--gb', '--gs', '--gr', '--R', '--sans', '--serif', '--mono', '--tz', '--cz', '--cw', '--uz', '--gl']
  window.applyTheme = () => {
    const r = document.documentElement, p = palette(), c = p.custom, v = { '--acc': p.accent, '--on': p.on }
    if (ok(c.text)) { v['--ink'] = c.text; v['--dim'] = mix(c.text, 66, p.dark ? '#000' : '#fff') }
    if (p.glass) {
      const g = { ...GLASS, ...get('glass', {}) }
      Object.assign(v, { '--base': p.base, '--gt': p.tint, '--ga': g.alpha + '%', '--gb': g.blur + 'px', '--gs': g.sat + '%', '--gr': g.rim + '%', '--R': g.radius + 'px' })
    } else for (const k of ['bg', 'side', 'card', 'user', 'line']) v['--' + k] = p[k]
    const fs = get('fonts', {}), d = fontDefaults(p.glass || p.app)
    for (const [slot, css] of [['ui', '--sans'], ['read', '--serif'], ['code', '--mono']]) v[css] = family(slot, fs[slot], d[slot])
    // Sizes: replies and prompts, code, the whole interface, and how wide the chat column is.
    const pick = (k, table, d) => table[get(k, d)] ?? table[d], uz = pick('uiSize', SIZES.ui, 'm')
    v['--tz'] = pick('textSize', SIZES.text, 'm'); v['--cz'] = pick('codeSize', SIZES.code, 'm'); v['--cw'] = pick('chatWidth', SIZES.width, 'm'); v['--uz'] = uz
    r.style.zoom = uz === '1' ? '' : uz
    // Glass in Modern: on by itself with a background of your own, otherwise your choice.
    const frost = p.app && get('mglass', (get('bg', {}).kind || 'theme') !== 'theme'); if (frost) { const g = { ...GLASS, ...get('glass', {}) }; Object.assign(v, { '--ga': g.alpha + '%', '--gb': g.blur + 'px', '--gs': g.sat + '%', '--gr': g.rim + '%' })
      // The glass is lighter than a black page, or there would be nothing to see; everything on it is a thin wash of the text colour.
      const ink = p.text, wash = n => `color-mix(in srgb,${ink} ${n}%,transparent)`; Object.assign(v, { '--gl': ok(p.custom.tint) ? p.custom.tint : p.dark ? (p.oled ? '#3c3d46' : '#484a54') : '#ffffff', '--side': wash(p.dark ? 8 : 6), '--card': wash(p.dark ? 7 : 5), '--line': wash(p.dark ? 13 : 12), '--user': `color-mix(in srgb,${p.user} 58%,transparent)` }) }
    for (const k of VARS) r.style.removeProperty(k)
    for (const k in v) r.style.setProperty(k, v[k])
    r.dataset.theme = p.oled ? 'oled' : p.dark ? 'dark' : 'light'; r.dataset.style = p.glass ? 'r1ytm' : p.app ? 'app' : 'claude'
    r.classList.toggle('focus', get('focus', false)); r.classList.toggle('all', ['all', 'edits'].includes(get('detail', ''))); r.classList.toggle('still', still()); r.classList.toggle('centre', get('centre', false)); r.classList.toggle('slim', get('slim', false) || !!window.tuck); r.dataset.sbar = ['shadow', 'glass', 'clear'].includes(get('sbar', 'shadow')) ? get('sbar', 'shadow') : 'shadow'; r.classList.toggle('mob', p.glass || p.app); r.classList.toggle('noshade', get('shade', true) === false); r.classList.toggle('notabs', get('tabBar', true) === false); r.classList.toggle('nopin', get('pinPrompt', true) === false)
    // Android colours its status bar (tab or installed app) with this colour; it cannot be see-through, so Shadow makes it a darker band.
    const bar = p.oled ? '#000000' : ok(p.base) ? p.base : p.dark ? '#262624' : '#faf9f5', dark = (h, f) => '#' + [1, 3, 5].map(k => Math.round(parseInt(h.slice(k, k + 2), 16) * f).toString(16).padStart(2, '0')).join('')
    document.querySelector('meta[name=theme-color]').content = r.dataset.sbar === 'shadow' && /^#[0-9a-f]{6}$/i.test(bar) ? dark(bar, .62) : bar
    const pic = p.app && (get('bg', {}).kind || 'theme') !== 'theme'; if (pic) r.dataset.pic = ''; else delete r.dataset.pic
    if (frost) r.dataset.glass = ''; else delete r.dataset.glass
    if (p.glass || pic) applyBg(p)
    if (window.LOOK?.tints && !((p.glass || pic) && get('bg', {}).kind === 'image')) { tintsOf = ''; LOOK.tints = null; dispatchEvent(new Event('pocket-tints')) }
    tell()
  }
  window.still = () => { const m = get('motion', 'auto'); return m === 'off' || m === 'auto' && less.matches }
  window.LOOK = { SIZES, COLOURS, GLASS, BG, GOOGLE, GOOGLE_CODE, status, palette, hsl, onIt, setFont, setImage, idb, tints: (get('bg', {}).kind === 'image' && get('style', 'app') !== 'claude') ? get('bgTints', null) : null }
  sys.addEventListener('change', window.applyTheme); less.addEventListener('change', window.applyTheme); window.applyTheme()
})()
// The page stays out of sight until it is complete, but never longer than this.
document.documentElement.classList.add('booting')
window.showPage = () => { const c = document.documentElement.classList; if (!c.contains('booting')) return; c.remove('booting'); c.add('booted'); setTimeout(() => c.remove('booted'), 700) }
setTimeout(() => showPage(), 1600)
// If the main script cannot start, say so instead of leaving buttons that do nothing.
addEventListener('error', e => {
  showPage()
  if (window.pocketStarted) return
  // Often an old copy of a script in a cache: fetch them all again, once.
  let again; try { again = !sessionStorage.getItem('pocket.repair'); sessionStorage.setItem('pocket.repair', 1) } catch {}
  if (again) return void Promise.all([...document.scripts].map(s => s.src).filter(Boolean).concat('app.css', 'more.js', 'term.html').map(u => fetch(u, { cache: 'reload' }).catch(() => {}))).then(() => location.reload())
  const n = document.getElementById('net'); if (n) { n.hidden = false; n.textContent = 'Pocket could not start. Reload the page. ' + (e.message || '') }
}, true)
