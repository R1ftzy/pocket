// The code comes in the part of the address after #, which browsers do not send anywhere. It is used only when you press Pair,
// so an app that looks at the link for a preview does not use it up.
const $ = id => document.getElementById(id), ua = navigator.userAgent
const code = location.pathname.endsWith('/pair') ? decodeURIComponent(location.hash.slice(1)).replace(/[^0-9a-z]/gi, '') : ''
$('name').value = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android phone' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows computer' : 'Computer'
if (code) { $('code').value = code.replace(/(.{4})(?=.)/g, '$1-'); $('cl').hidden = true; history.replaceState(null, '', location.pathname) }
$('f').onsubmit = async e => {
  e.preventDefault(); $('go').disabled = true; $('say').textContent = ''
  try {
    const r = await fetch('pair', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: $('code').value, name: $('name').value }) }), m = await r.json()
    if (!r.ok) { $('cl').hidden = false; throw new Error(m.error) }
    location.replace('./')
  } catch (x) { $('say').textContent = x.message || 'That did not work. Try again'; $('go').disabled = false }
}
