// The agents, and the devices that may open Pocket from outside.
// Both pages are made of shapes cut into cells (`pp`: a shape, `pr`: a row of it). What a cell does or is, it says itself.
export default P => {
  const { face, el, btn, h3, req, toast, copyText, ago, ph, icon, still, thick, clock, tint, buzz } = P
  const say = t => el('p', { className: 'hint', textContent: t }), pp = (...r) => el('div', { className: 'pp' }, ...r.filter(Boolean)), pr = (...c) => el('div', { className: 'pr' }, ...c.filter(Boolean))
  const cell = (pic, t, d) => el('div', { className: 'pc' }, pic, el('span', {}, el('b', { textContent: t }), d ? el('small', { textContent: d }) : null))
  const push = (pic, t, f, cls = '') => { const b = el('button', { className: 'pb ' + cls, onclick: f }, pic ? pic === 'plus' ? icon('M12 5v14M5 12h14') : ph(pic) : null, t ? el('span', { textContent: t }) : null); return b }
  const field = (label, props) => { const i = el('input', { autocapitalize: 'off', spellcheck: false, autocomplete: 'off', placeholder: label, ...props }); i.setAttribute('aria-label', label); return i }
  // A page that loads by itself and can be drawn again.
  const live = draw => { const box = el('div', { className: 'agp' }, say('Loading…')), put = (...k) => box.replaceChildren(...k.flat(2).filter(Boolean)); draw(put).catch(e => put(say(e.message))); return [box] }
  const busy = async (b, text, f) => { const s = b.querySelector('span') || b, t = s.textContent; b.disabled = true; s.textContent = text; try { await f() } catch (e) { toast(e.message) } finally { b.disabled = false; s.textContent = t } }

  const out = (t, url) => { const a = el('a', { className: 'pb wide go1', href: url, target: '_blank', rel: 'noopener noreferrer' }, icon('M14 5h5v5M19 5l-8 8M10 6H6a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1v-4'), el('span', { textContent: t })); return a }
  const models = n => `${n} model${n === 1 ? '' : 's'}`, tok = n => n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n)
  // A tap that takes something away asks for a second one.
  const sure = (label, text, f) => { const b = push('x', '', async () => { if (!b.classList.contains('red')) { b.classList.add('red'); b.replaceChildren(text); return } b.disabled = true; try { await f() } catch (e) { toast(e.message); b.disabled = false } }); b.setAttribute('aria-label', label); return b }
  // Tiles, two or three next to each other: a picture and a word, and what stands under it.
  const tiles = (...k) => el('div', { className: 'agt' }, ...k.filter(Boolean)), tile = (pic, t, d, f, cls = '') => el('button', { className: 'agb ' + cls, onclick: f }, typeof pic === 'string' ? ph(pic) : pic, el('span', {}, el('b', { textContent: t }), d ? el('small', { textContent: d }) : null))

  // ---------- the settings of an agent ----------
  const PIC = { 'permission.edit': 'note-pencil', 'permission.bash': 'terminal', 'permission.webfetch': 'magnifying-glass', 'permission.external_directory': 'folder', share: 'share-network', 'compaction.auto': 'arrows-in', snapshot: 'clock-counter-clockwise', autoupdate: 'arrow-clockwise', web_search: 'magnifying-glass', 'sandbox_workspace_write.network_access': 'plugs-connected', model_verbosity: 'text-aa', model_reasoning_summary: 'chat-circle-dots', service_tier: 'lightning', mode: 'shield-check' }, pic = k => PIC[k] || 'gear-six'
  // What goes from less to more is a thick slider: its fill is the amount. A switch is a tile that fills. Everything else is a list to choose from.
  const slider = (s, save) => { let now = s.value; const b = thick(s.name, s.choices, () => now, v => { now = v; save(v) }, 'hot1', pic(s.key)); if (s.say) b.title = s.say; return b }
  function flip(s, save) {
    const b = el('button', { className: 'bt sw1', onclick: async () => { const v = b.getAttribute('aria-checked') !== 'true'; buzz(12); b.setAttribute('aria-checked', v); if (!await save(v)) b.setAttribute('aria-checked', !v) } }, ph(pic(s.key)), el('span', {}, el('b', { textContent: s.name }), s.say ? el('small', { textContent: s.say }) : null))
    b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', !!s.value); return b
  }
  function list(s, save) {
    const c = cell(ph(pic(s.key)), s.name, ' '), about = c.querySelector('small'), tell = () => { about.textContent = s.choices.find(c => c[0] === l.value)?.[2] || s.say || ''; about.hidden = !about.textContent }
    const l = el('select', { className: 'psel', onchange: () => { tell(); save(l.value) } }, ...s.choices.map(c => el('option', { value: c[0], textContent: c[1] }))); l.value = s.value; l.setAttribute('aria-label', s.name); tell(); return pr(c, l)
  }
  function options(l, save) {
    const mine = l.filter(s => !s.odd), S = mine.filter(s => s.choices && s.ramp), T = mine.filter(s => !s.choices), R = mine.filter(s => s.choices && !s.ramp), O = l.filter(s => s.odd)
    return [S.length ? el('div', { className: 'agst' }, ...S.map(s => slider(s, save(s.key)))) : null, T.length ? el('div', { className: 'agt' }, ...T.map(s => flip(s, save(s.key)))) : null, R.length || O.length ? pp(...R.map(s => list(s, save(s.key))), ...O.map(s => pr(cell(ph(pic(s.key)), s.name, 'You have rules of your own for this')))) : null]
  }

  // ---------- the providers of opencode ----------
  const FIRST = ['anthropic', 'openai', 'google', 'openrouter', 'github-copilot', 'deepseek', 'groq', 'xai', 'mistral', 'zai-coding-plan']
  // The ways to connect one provider: a key, or a sign-in on its own page. What a way asks for first (an account, an address) comes with it.
  function connect(p, back, done) {
    const box = el('div', { className: 'agp' }), sorted = [...p.ways].sort((a, b) => /headless|device/i.test(b.label) - /headless|device/i.test(a.label))
    const ask = w => {
      const v = {}, rows = w.prompts.map(q => { const i = q.type === 'select' ? el('select', { className: 'psel wide' }, ...q.options.map(o => el('option', { value: o.value, textContent: o.label }))) : field(q.message, { placeholder: q.placeholder || q.message }); i.setAttribute('aria-label', q.message); const r = el('div', { className: 'pask' }, el('p', { className: 'hint', textContent: q.message }), pp(pr(i))); r.q = q; r.i = i; i.oninput = () => see(); return r })
      const see = () => { for (const k of Object.keys(v)) delete v[k]; for (const r of rows) { const c = r.q.when, on = !c || (c.op === 'neq' ? v[c.key] !== c.value : v[c.key] === c.value); r.hidden = !on; if (on && r.i.value.trim()) v[r.q.key] = r.i.value.trim() } }; see(); return { rows, v }
    }
    const parts = sorted.map(w => {
      const { rows, v } = ask(w)
      if (w.type === 'api') { const k = field(w.label, { type: 'password', placeholder: 'Paste the key' }), b = push('', 'Connect', () => busy(b, 'Saving…', async () => { await req('provider', { op: 'key', id: p.id, key: k.value, extra: v }); toast(`${p.name}: key saved`); await done() })); k.onkeydown = e => { if (e.key === 'Enter') b.click() }; return el('div', {}, h3(w.label), ...rows, pp(pr(k, b))) }
      const b = push('', 'Sign in', () => busy(b, 'One moment…', async () => {
        const r = await req('provider', { op: 'start', id: p.id, method: w.i, extra: v }), code = r.instructions?.match(/\b[A-Z0-9]{4,5}-[A-Z0-9]{4,5}\b/)?.[0], tell = say(r.here ? 'This sign-in ends on the machine where Pocket runs, so open the page in a browser there.' : code ? 'Open the page and enter this code:' : r.instructions || '')
        const end = async c => { await req('provider', { op: 'finish', id: p.id, method: w.i, code: c }); if (!box.isConnected) return; toast(`${p.name} is connected`); await done() }
        const f = field('Code from the page'), ok = push('', 'Connect', () => busy(ok, 'Checking…', () => end(f.value)))
        part.replaceChildren(h3(w.label), tell, pp(code ? pr(el('code', { className: 'pcode', textContent: code })) : null, pr(out('Open the page', r.url)), r.method === 'code' ? pr(f, ok) : null), r.method === 'code' ? '' : say('Waiting for you to sign in…'))
        if (r.method !== 'code') end().catch(e => { if (box.isConnected) { toast(e.message); part.replaceWith(part = make()) } })
      }), 'wide'), make = () => el('div', {}, h3(w.label.replace(/\s*\((headless|browser)\)/i, (_, x) => /head/i.test(x) ? ', with a code' : ', in this machine’s browser')), ...rows, pp(pr(b)))
      let part = make(); return part
    })
    box.append(pp(pr(back, cell(null, p.name, models(p.n)))), ...parts); return box
  }
  function own(back, done) {
    const n = field('Name, such as LM Studio'), u = field('Address, such as http://127.0.0.1:1234/v1', { inputMode: 'url' }), k = field('Key, if it has one', { type: 'password' }), m = field('Models, if it does not tell them itself'), b = push('', 'Connect', () => busy(b, 'Trying…', async () => { await req('provider', { op: 'own', name: n.value, url: u.value, key: k.value, models: m.value }); toast('Connected'); await done() }), 'wide go1')
    return el('div', { className: 'agp' }, pp(pr(back, cell(null, 'Your own server', 'LM Studio, Ollama, vLLM and others'))), h3('Where it is'), pp(pr(n), pr(u), pr(k), pr(m), pr(b)))
  }
  function adding(all, back, done) {
    const f = field(`Search ${all.length} providers`, { type: 'search' }), list = el('div', { className: 'plist' }), box = el('div', { className: 'agp' }), home = [pp(pr(back, f)), list]
    const again = () => { const go = () => { stepBack = first; box.replaceChildren(...home); if (matchMedia('(hover:hover)').matches) f.focus({ preventScroll: true }) }, b = push('caret-left', '', go), first = stepBack; stepBack = go; b.setAttribute('aria-label', 'Back to the providers'); return b }
    const draw = () => { const q = f.value.trim().toLowerCase(), l = q ? all.filter(p => `${p.name} ${p.id}`.toLowerCase().includes(q)).sort((a, b) => b.name.toLowerCase().startsWith(q) - a.name.toLowerCase().startsWith(q)) : FIRST.map(k => all.find(p => p.id === k)).filter(Boolean)
      list.replaceChildren(tiles(...l.slice(0, 40).map(p => tile('', p.name, models(p.n), () => box.replaceChildren(connect(p, again(), done)))), tile('', 'Your own server', 'LM Studio, Ollama…', () => box.replaceChildren(own(again(), done))))) }
    f.oninput = draw; draw(); box.append(...home); return box
  }

  // ---------- the page of one agent ----------
  // The mascots along the top are the way from one agent to the next. Below them is the page of the chosen one, in its colour.
  let shown = '', add = false, root = null, pane = null, tabs = null, stepBack = null
  const up = () => { if (!stepBack || !root?.isConnected) return false; const f = stepBack; stepBack = null; f(); return true }
  // What the chosen one is, how to use it, and how much it was used.
  function hero(a, sub, act) {
    const pet = el('button', { className: 'agpet', tabIndex: -1, onclick: () => { buzz(16); if (still()) return; pet.animate([{ transform: 'none' }, { transform: 'translateY(-16px) scale(.96,1.06)', easing: 'ease-in' }, { transform: 'scale(1.08,.92)' }, { transform: 'none' }], { duration: 520, easing: P.curve }) } }, face(a.id, 'stand')); pet.setAttribute('aria-hidden', 'true')
    const on = a.id === P.now(), used = el('button', { className: 'aguse', hidden: true, onclick: () => P.stats(a.id) }), h = el('div', { className: 'aghero' }, el('div', { className: 'agsay' }, el('b', { textContent: a.name }), el('small', { textContent: sub || ' ' })), el('div', { className: 'agact' }, act || (on ? el('span', { className: 'agon' }, icon('M5 12.5l4.500 4.500L19 7.500'), 'In use') : el('button', { className: 'aggo', textContent: 'Use for new chats', onclick: () => P.use(a.id) })), used), pet)
    h.say = t => { h.querySelector('small').textContent = t }
    req('stats', {}).then(u => { const n = u.models.filter(m => m.agent === a.id).reduce((x, m) => x + m.tmonth, 0); if (n) { used.textContent = `${tok(n)} tokens`; used.title = 'In the last 30 days'; used.hidden = false } }).catch(() => {}); return h
  }
  async function one(put, a) {
    const id = a.id, redraw = () => pane.k === id ? one(put, a) : 0, save = key => async value => { try { await req('agentSet', { agent: id, key, value }); return true } catch (e) { toast(e.message); return false } }
    if (id === 'claude') { const l = P.limits(); return put(hero(a, 'Claude Code'), l.length ? [h3('Limits'), pp(...l.map(limit))] : null, h3('More'), tiles(...P.claude.map(([n, pic, f]) => tile(pic, n, '', f)))) }
    if (id === 'llama' || id === 'deepseek') return linked(put, a)
    const top = hero(a, a.signedOut ? 'Not signed in' : a.models.length ? models(a.models.length) : '', a.signedOut ? id === 'codex' ? el('span') : el('button', { className: 'aggo', textContent: 'Sign in', onclick: () => P.open(id, 'login') }) : null)
    if (!put.had) put(top, el('div', { className: 'agwait' }, el('i'), el('i'), el('i')))
    const r = await req('agentPage', { agent: id }), kids = [r.signedOut === !!a.signedOut ? top : hero({ ...a, signedOut: r.signedOut }, r.signedOut ? 'Not signed in' : models(a.models.length), r.signedOut && id !== 'codex' ? el('button', { className: 'aggo', textContent: 'Sign in', onclick: () => P.open(id, 'login') }) : r.signedOut ? el('span') : null)]; put.had = true
    if (id === 'codex') {
      if (r.account) { kids[0].say([r.account.plan ? `ChatGPT ${r.account.plan[0].toUpperCase() + r.account.plan.slice(1)}` : '', models(a.models.length)].filter(Boolean).join(' · ')); kids.push(h3('Account'), pp(pr(cell(ph('user-circle'), r.account.name), sure('Sign out', 'Sign out', async () => { await req('agentLogout', { agent: id }); a = { ...a, signedOut: true }; await redraw() })), ...(r.limits || []).map(limit))) }
      else {
        const k = field('Or paste an OpenAI API key', { type: 'password' }), kb = push('', 'Save', () => busy(kb, 'Saving…', async () => { if (!k.value.trim()) throw new Error('Paste your key first'); await req('agentLogin', { agent: id, key: k.value }); await redraw() })), rows = el('div')
        const b = push('', 'Sign in with ChatGPT', () => busy(b, 'One moment…', async () => { const s = await req('agentLogin', { agent: id }); rows.replaceChildren(say('Open the page and enter this code:'), pp(pr(el('code', { className: 'pcode', textContent: s.code })), pr(out('Open the page', s.url))), say('Waiting for you to sign in…')); req('agentWait').then(() => { if (rows.isConnected) { toast('Signed in'); return redraw() } }).catch(e => { if (rows.isConnected) { toast(e.message); redraw().catch(() => {}) } }) }), 'wide go1')
        rows.append(pp(pr(b), pr(k, kb))); kids.push(h3('Account'), rows)
      }
    }
    if (r.on) {
      const spot = el('div', { className: 'agp' }), home = () => { stepBack = null; spot.replaceChildren(pp(...r.on.map(p => pr(cell(null, p.name, [models(p.n), p.env.length ? `key from ${p.env[0]}` : p.off === 'config' ? 'from opencode.json' : ''].filter(Boolean).join(' · ')), p.off === 'key' ? sure(`Disconnect ${p.name}`, 'Disconnect', async () => { await req('provider', { op: 'off', id: p.id }); await redraw() }) : null)), pr(push('plus', 'Add a provider', more, 'wide')))) }
      const more = () => { const b = push('caret-left', '', home); b.setAttribute('aria-label', 'Back'); stepBack = home; spot.replaceChildren(adding(r.all, b, redraw)); spot.scrollIntoView({ block: 'nearest', behavior: still() ? 'auto' : 'smooth' }); if (matchMedia('(hover:hover)').matches) spot.querySelector('input').focus({ preventScroll: true }) }
      kids.push(h3('Providers'), spot); add ? more() : home(); add = false
    }
    const sets = [...r.options, ...r.settings]; if (sets.length) kids.push(h3('Options'), ...options(sets, save))
    if (r.keys.length) {
      const l = r.keys.map(k => { const i = field(k.n, { type: k.secret ? 'password' : 'text', placeholder: k.secret && k.has ? `${k.n}: saved` : k.eg ? `${k.n}, ${k.eg}` : k.n, value: k.value }); i.k = k; return i }), has = r.keys.some(k => k.has)
      const b = push('', 'Save', () => busy(b, 'Saving…', async () => { await req('agentKeys', { agent: id, values: Object.fromEntries(l.map(i => [i.k.v, i.value.trim() || (i.k.secret ? '' : null)])) }); toast('Saved'); await redraw() }), l.length > 1 ? 'wide' : '')
      const forget = has ? sure('Forget the key', 'Forget', async () => { await req('agentKeys', { agent: id, values: Object.fromEntries(r.keys.map(k => [k.v, null])) }); await redraw() }) : null
      kids.push(h3(r.keys.length > 1 ? 'Your own model service' : 'Key'), l.length > 1 ? pp(...l.map(i => pr(i)), pr(b, forget)) : pp(pr(l[0], b, forget)))
    }
    if (r.tools.length) kids.push(h3('In the terminal'), tiles(...r.tools.map(([k, n]) => { const [pic, t] = TOOL[k] || ['terminal', n], b = tile(pic, t, '', () => P.open(id, k)); b.title = n; b.setAttribute('aria-label', n); return b })))
    put(kids)
  }
  const TOOL = { mcp: ['plugs-connected', 'MCP servers'], mcpadd: ['plus', 'Add MCP'], agent: ['pen-nib', 'New agent'], usage: ['chart-bar', 'Usage'], update: ['arrow-clockwise', 'Update'], plugin: ['stack', 'Plugins'], doctor: ['gauge', 'Check-up'], login: ['lock-key', 'Sign in'], logout: ['x', 'Sign out'], status: ['user-circle', 'Account'], local: ['cpu', 'Local models'] }
  const limit = l => { const i = el('i', { className: 'plfill' + (l.percent >= 80 ? ' high' : '') }); i.style.width = Math.min(100, l.percent) + '%'; return pr(el('div', { className: 'pc plim' }, i, el('span', {}, el('b', { textContent: l.name }), l.resets ? el('small', { textContent: `Resets ${clock(l.resets)}` }) : null), el('b', { className: 'num', textContent: `${Math.round(l.percent)}%` }))) }
  // llama.cpp and DeepSeek have no program of their own here: an address, or a key.
  async function linked(put, a) {
    const r = await req('agents'), local = a.id === 'llama', key = field(local ? 'API key, if it has one' : 'sk-…', { type: 'password' }), url = field('http://127.0.0.1:8080', { value: r.llama.url, inputMode: 'url' }), env = !local && r.deepseek.env, has = local ? r.llama.key : r.deepseek.key; url.setAttribute('aria-label', 'Address of llama-server'); key.setAttribute('aria-label', local ? 'Key of llama-server' : 'DeepSeek key')
    if (has) key.placeholder = 'A key is saved. Leave empty to remove it'
    const b = push('', 'Save', () => busy(b, local ? 'Saving…' : 'Trying…', async () => { local ? await req('llama', { url: url.value, key: key.value }) : await req('deepseek', { key: key.value }); toast('Saved'); fresh() }), 'go1')
    put(hero(a, a.gone ? local ? 'Models on your own machine' : 'Needs a key' : models(a.models.length), a.gone ? el('span') : null), h3(local ? 'Server' : 'Key'), env ? null : pp(local ? pr(url) : null, pr(key, b)), say(local ? 'The address of llama-server. Start it with --jinja, so the model can use tools.' : env ? 'The key comes from DEEPSEEK_API_KEY on this machine.' : 'A key from platform.deepseek.com. Your messages, and the files DeepSeek reads for you, go to DeepSeek’s servers.'))
  }
  // Those that are not here yet.
  const shop = () => [h3('Add an agent'), tiles(...P.missing().map(a => { const b = tile(face(a.id), a.name, a.state, () => a.needs ? show(a.id, 1) : P.need(a), 'agnew'); b.style.setProperty('--ag', tint(a.id)); return b }))]
  const all = () => P.here(), get = id => all().find(a => a.id === id) || P.missing().find(a => a.id === id)
  // `way`: the side the new page comes from.
  function show(id, way = 0) {
    shown = id; stepBack = null; const a = id === 'add' ? null : get(id), box = el('div', { className: 'agp' }), put = (...k) => { if (pane === box) box.replaceChildren(...k.flat(3).filter(Boolean)) }; box.k = id; pane?.remove(); pane = box; root.append(box)
    const c = a ? tint(a.id) : ''; for (const n of [box]) if (c) { n.style.setProperty('--ag', c); n.style.setProperty('--acc', c); n.style.setProperty('--on', LOOK.onIt(c.startsWith('#') ? c : '#888888')) }
    for (const b of tabs.children) { const on = b.k === id || b.k === 'add' && !all().some(x => x.id === id); b.setAttribute('aria-selected', on); if (on) b.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }
    a ? one(put, a).catch(e => put(hero(a, e.message))) : put(shop()); if (way && !still()) box.animate([{ opacity: 0, transform: `translateX(${way * 28}px)` }, { opacity: 1, transform: 'none' }], { duration: 250, easing: P.curve })
  }
  function strip() {
    const go = k => () => { if (k === shown) return; buzz(10); const l = [...tabs.children].map(b => b.k), i = x => { const n = l.indexOf(x); return n < 0 ? l.length : n }; show(k, i(k) > i(shown) ? 1 : -1); root.closest('.pane')?.scrollTo({ top: 0 }) }
    const one = (k, n, pic) => { const b = el('button', { className: 'agtab', title: n, onclick: go(k) }, pic); b.k = k; b.setAttribute('role', 'tab'); b.setAttribute('aria-label', n); if (k !== 'add') b.style.setProperty('--ag', tint(k)); return b }
    tabs = el('div', { className: 'agtabs' }, ...all().map(a => one(a.id, a.name, face(a.id))), P.missing().length ? one('add', 'Add an agent', icon('M12 5v14M5 12h14')) : null); tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', 'Agents')
    tabs.onkeydown = e => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key], l = [...tabs.children], b = d && l[(l.indexOf(document.activeElement) + d + l.length) % l.length]; if (b) { e.preventDefault(); b.focus(); b.click() } }
  }
  // It stays on an agent while it is drawn anew. From elsewhere it starts with the agent in use.
  function agents() {
    const keep = agents.to || root?.isConnected && shown, id = keep && (keep === 'add' || get(keep)) ? keep : all().some(a => a.id === P.now()) ? P.now() : all()[0]?.id || 'add'; agents.to = ''; root = el('div', { className: 'agroot' }); pane = null; strip(); root.append(tabs); show(id); return [root]
  }
  // An agent came or went, or signed in, while the page is open.
  let sig = ''; const fresh = () => { const s = JSON.stringify([all().map(a => [a.id, a.signedOut]), P.missing().map(a => a.id)]); if (s === sig) return; sig = s; if (!root?.isConnected || stepBack) return; const old = tabs; strip(); old.replaceWith(tabs); show(shown === 'add' || get(shown) ? shown : 'add') }
  const at = (id, more) => { agents.to = id; add = !!more }

  // ---------- devices ----------
  const KINDS = [['off', 'Off', 'lock-key', 'Pocket opens only on this machine, and in what you set up yourself.'], ['cloudflare', 'Cloudflare', 'plugs-connected', 'Works anywhere, without an account. The address changes when Pocket restarts; devices then pair again.'], ['tailscale', 'Tailscale', 'share-network', 'Always the same address. Each device needs the Tailscale app.']]
  const devices = () => live(async function draw(put, g) {
    g ||= await req('gate'); const again = x => draw(put, x), note = say(''), tell = t => { note.textContent = t }
    const own = g.kind === 'own' || g.kind === 'cloudflare' && g.name
    // A tap that would cut off devices, or download something, asks for a second one.
    const turn = async (kind, b) => {
      if (kind === g.kind) return
      const ask = g.kind !== 'off' && g.devices.length ? 'Devices that use the present address lose their connection. Tap again to change.' : kind === 'cloudflare' && !g.have.cloudflared ? 'This needs the program cloudflared, about 40 MB from github.com/cloudflare. Tap again to download it.' : ''
      if (ask && !b.classList.contains('sure')) { for (const x of b.parentNode.children) x.classList.remove('sure'); b.classList.add('sure'); return tell(ask) }
      b.classList.remove('sure'); b.classList.add('busy')
      try { if (kind === 'cloudflare' && !g.have.cloudflared) { tell('Downloading cloudflared…'); await req('tunnel', { kind: 'get' }) } tell(kind === 'off' ? 'Closing…' : 'Opening the way in…'); again(await req('tunnel', { kind })) } catch (e) { toast(e.message); again(await req('gate')) }
    }
    const tile = ([k, n, pic]) => { const b = el('button', { className: 'pt', onclick: () => turn(k, b).catch(e => { toast(e.message); again() }) }, ph(pic), n); b.setAttribute('aria-pressed', g.kind === k); return b }
    // The button turns into the code it makes.
    const show = push('plus', 'Pair a device', () => busy(show, 'Making a code…', async () => {
      const o = await req('pair'), left = el('small'), pic = el('img', { alt: 'QR code to pair a device', src: 'data:image/svg+xml,' + encodeURIComponent(o.svg) })
      const code = el('div', { className: 'pq' }, pic, el('div', {}, el('p', { textContent: 'Point the camera of the other device at this. Or open the address above there, and type:' }), el('code', { textContent: o.code }), left, btn('mini', 'Copy the link', () => copyText(o.url))))
      const tick = () => { if (!code.isConnected) return clearInterval(t); const s = Math.round((o.until - Date.now()) / 1000); if (s <= 0) { clearInterval(t); code.replaceWith(show) } else left.textContent = `Works once, for ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }, t = setInterval(tick, 1000)
      show.replaceWith(code); tick(); if (!still()) code.animate([{ opacity: 0, transform: 'scale(.97)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: P.curve })
    }), 'wide go1')
    const off = d => { const b = push('x', '', async () => { if (!b.classList.contains('red')) { b.classList.add('red'); b.replaceChildren('Remove'); return } try { again(await req('unpair', { device: d.id })) } catch (e) { toast(e.message) } }); b.setAttribute('aria-label', `Remove ${d.name}`); return b }
    const copy = push('copy', '', () => copyText(g.url)); copy.setAttribute('aria-label', 'Copy the address')
    tell(g.error ? `The way in has a problem: ${g.error}` : own ? 'Pocket is open at your own address.' : KINDS.find(x => x[0] === g.kind)?.[3] || '')
    put(h3('Open Pocket from anywhere'), pp(pr(...KINDS.map(tile)), g.up ? pr(cell(null, 'Address', g.url), copy) : null, g.up ? pr(show) : null), note,
      g.devices.length || g.up ? h3('Paired devices') : null, g.devices.length ? pp(...g.devices.map(d => pr(cell(null, d.name, d.on ? 'Connected now' : `Last here: ${ago(d.seen)}`), off(d)))) : null,
      g.devices.length || g.up ? say(`${g.devices.length ? '' : 'None yet. '}Only paired devices get in. A paired device can do anything your user can do on this machine.`) : null)
  })
  return { agents, devices, at, up, fresh }
}
