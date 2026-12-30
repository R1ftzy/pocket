// The agents other than Claude Code, and the devices that may open Pocket from outside.
export default P => {
  const { face, el, btn, card, h3, req, toast, toggle, sheet, opt, shut, close, copyText, ago } = P
  const say = t => el('p', { className: 'hint', textContent: t }), icon1 = (t, d) => el('span', { className: 'lbl' }, t, d ? el('small', { textContent: d }) : null)
  const field = (label, props) => { const i = el('input', { autocapitalize: 'off', spellcheck: false, autocomplete: 'off', placeholder: label, ...props }); i.setAttribute('aria-label', label); return i }
  // A page that loads by itself and can be drawn again.
  const live = draw => { const box = el('div', { className: 'agp' }, say('Loading…')), put = (...k) => box.replaceChildren(...k.flat().filter(Boolean)); draw(put).catch(e => put(say(e.message))); return [box] }
  const busy = async (b, text, f) => { const t = b.textContent; b.disabled = true; b.textContent = text; try { await f() } catch (e) { toast(e.message) } finally { b.disabled = false; b.textContent = t } }

  const agents = () => live(async function draw(put) {
    const r = await req('agents'), url = field('http://127.0.0.1:8080', { value: r.llama.url, inputMode: 'url' }), key = field('API key, if it has one', { type: 'password' }), deep = field('sk-…', { type: 'password' }); deep.setAttribute('aria-label', 'DeepSeek key')
    if (r.llama.key) key.placeholder = 'A key is saved. Leave empty to remove it'
    const keep = btn('mini', 'Save', () => busy(keep, 'Saving…', async () => { await req('llama', { url: url.value, key: key.value }); await draw(put); toast('Saved') }))
    if (r.deepseek.key) deep.placeholder = 'Leave empty to remove the key'
    const dkeep = btn('mini', 'Save', () => busy(dkeep, 'Trying…', async () => { await req('deepseek', { key: deep.value }); await draw(put); toast('Saved') }))
    put(h3('On this machine'), card(...(r.agents.length ? r.agents.map(a => el('div', { className: 'line' }, face(a.id), icon1(a.name, a.signedOut ? `Not signed in. Run in a terminal: ${a.login}` : a.models.length ? `${a.models.length} model${a.models.length > 1 ? 's' : ''}` : 'Ready'))) : [say('No agents other than Claude Code were found.')])),
      say('Install an agent and sign in to it in a terminal, then open this page again. Pocket also finds these by itself: Codex, Gemini CLI, opencode, Qwen Code, Copilot CLI, Cursor CLI and Goose.'),
      h3('llama.cpp'), card(url, key, el('div', { className: 'line' }, icon1('Address of llama-server', 'Start it with --jinja, so the model can use tools'), keep)),
      h3('DeepSeek'), card(r.deepseek.env ? say('The key comes from DEEPSEEK_API_KEY on this machine.') : deep, r.deepseek.env ? null : el('div', { className: 'line' }, icon1(r.deepseek.key ? 'A key is saved' : 'Key from platform.deepseek.com', 'Messages, and files it reads for you, go to DeepSeek’s servers'), dkeep)))
  })

  // ---------- devices ----------
  const KINDS = [['off', 'Off', 'Only this machine and what you set up yourself'], ['cloudflare', 'Cloudflare', 'Works anywhere, no account. The address changes when Pocket restarts, and devices then pair again'], ['tailscale', 'Tailscale', 'Always the same address. Each device needs the Tailscale app']]
  const devices = () => live(async function draw(put, g) {
    g ||= await req('gate'); const again = x => draw(put, x), code = el('div', { className: 'paircode' })
    const turn = async (kind, b) => {
      if (kind === g.kind) return
      if (g.kind !== 'off' && !b.sure) { b.sure = true; b.lastElementChild.lastElementChild.textContent = 'Devices that use the present address lose their connection. Tap again to change'; return }
      if (kind === 'cloudflare' && !g.have.cloudflared) { if (!b.sure) { b.sure = true; b.lastElementChild.lastElementChild.textContent = 'This needs the program cloudflared (about 40 MB) from github.com/cloudflare. Tap again to download it'; return } toast('Downloading cloudflared…'); g = await req('tunnel', { kind: 'get' }) }
      put(say('Starting…')); try { again(await req('tunnel', { kind })) } catch (e) { toast(e.message); again(await req('gate')) }
    }
    const row = ([k, n, d]) => { const b = el('button', { className: 'crow', onclick: () => turn(k, b).catch(e => { toast(e.message); again() }) }, el('i', { className: 'cdot ' + (g.kind === k ? k === 'off' || g.up ? 'connected' : 'pending' : 'disabled') }), icon1(n, d)); b.setAttribute('aria-pressed', g.kind === k); return b }
    const show = btn('pri', 'Pair a device', () => busy(show, 'Making a code…', async () => {
      const o = await req('pair'), left = el('small'), tick = () => { if (!code.isConnected) return clearInterval(t); const s = Math.round((o.until - Date.now()) / 1000); if (s <= 0) { clearInterval(t); code.replaceChildren(say('This code is too old. Make a new one.')) } else left.textContent = `Works once, for ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }, t = setInterval(tick, 1000)
      const pic = el('img', { alt: 'QR code to pair a device', src: 'data:image/svg+xml,' + encodeURIComponent(o.svg) })
      code.replaceChildren(pic, el('p', { textContent: 'Point the camera of the other device at this. Or open the address there and type the code.' }), el('code', { textContent: o.site }), el('code', { textContent: o.code }), left, btn('mini', 'Copy the link', () => copyText(o.url))); tick()
    }))
    const own = g.kind === 'own' || g.kind === 'cloudflare' && g.name
    put(h3('Open Pocket from anywhere'), card(...KINDS.map(row), own ? el('div', { className: 'line' }, icon1('Your own address', g.url)) : null), g.error ? say('The tunnel has a problem: ' + g.error) : null,
      g.up ? card(el('div', { className: 'line' }, icon1('Address', g.url), btn('mini', 'Copy', () => copyText(g.url))), code, show) : null,
      say('Only paired devices get in. A paired device can do anything your user can do on this machine.'),
      h3('Paired devices'), card(...(g.devices.length ? g.devices.map(d => { const b = btn('mini', 'Remove', async () => { if (!b.sure) { b.sure = true; b.textContent = 'Tap again'; return } try { again(await req('unpair', { device: d.id })) } catch (e) { toast(e.message) } }); return el('div', { className: 'line' }, icon1(d.name, d.on ? 'Connected now' : `Last here: ${ago(d.seen)}`), b) }) : [say('None yet.')])))
  })
  return { agents, devices }
}
