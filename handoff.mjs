// Takes a chat along to another agent. The new agent gets the talk so far in front of its first message, and the path of a file with all of it.
// The old chat is only read, so it can go on as if nothing happened.
import fs from 'node:fs'
import path from 'node:path'

const TAG = '<pocket-handoff>', FENCE = '</pocket-handoff>'
const cut = (s, n) => { s = String(s ?? '').trim(); return s.length > n ? s.slice(0, n) + ' […]' : s }
const flat = s => String(s ?? '').replace(/\s+/g, ' ').trim()
// The first line of a reply that says something, without its markdown.
export const lineOf = t => cut(flat(String(t || '').replace(/```[\s\S]*?(```|$)/g, '').split('\n').map(l => l.replace(/^[\s#>*+-]+|^\s*\d+[.)]\s+/g, '').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\*+|`+|__/g, '')).find(l => l.trim().length > 3) || ''), 200)
const step = i => `${i.name}${(x => x ? ': ' + cut(flat(x), 160) : '')(i.input?.file_path || i.input?.notebook_path || i.input?.command || i.input?.description || i.input?.pattern || i.input?.query)}`
const changed = items => { const bad = new Set(items.filter(i => i.k === 'result' && i.err).map(i => i.id)); return [...new Set(items.filter(i => i.k === 'tool' && /^(Edit|MultiEdit|Write|NotebookEdit)$/.test(i.name) && !bad.has(i.id)).map(i => i.input?.file_path || i.input?.notebook_path).filter(Boolean))] }

// `items` may hold a hand-over itself; `said` turns every part into [who, text].
function turns(items, name) {
  const out = []; let by = name
  for (const i of items) {
    if (i.k === 'hand') { by = i.next || by; continue }
    if (i.k === 'user') out.push({ who: 'User', text: [i.text, i.images ? `[${i.images} photo${i.images > 1 ? 's' : ''}, not passed on]` : ''].filter(Boolean).join('\n'), steps: [] })
    else if (i.k === 'text' && i.text?.trim()) out.push({ who: i.by || by, text: i.text, steps: [] })
    else if (i.k === 'tool') { const s = step(i), l = out.at(-1); l ? l.steps.push(s) : out.push({ who: i.by || by, text: '', steps: [s] }) }
    else if (i.k === 'note' && i.old) out.push({ who: 'Note', text: i.text, steps: [] })
  }
  return out
}
// The newest turns count most, so they are taken first. From what does not fit, the user's own words stay, in short.
function brief(items, { name, title, cwd, file, busy, room }) {
  const all = turns(items, name), files = changed(items), kept = []; let left = room
  for (let n = all.length - 1; n >= 0; n--) {
    const t = all[n], s = `### ${t.who}\n${cut(t.text, Math.min(8000, room / 3))}${t.steps.length ? `\n(then: ${cut([...new Set(t.steps)].slice(-12).join(' · '), 900)})` : ''}`
    if (s.length > left && kept.length) break; kept.unshift(s); left -= s.length
  }
  const old = all.slice(0, all.length - kept.length).filter(t => t.who === 'User'), few = []; let more = room / 4
  for (const t of [old[0], ...old.slice(1).reverse()].filter(Boolean)) { const s = `- ${cut(flat(t.text), 500)}`; if (s.length > more) break; more -= s.length; few.push(s) }
  const early = few.length ? [few[0], ...few.slice(1).reverse()] : []
  return [`This conversation started with ${name} and now goes on with you. Below is what was said and done so far. Take it as your own work up to here: do not start over and do not repeat it. The user's next message comes after it.`,
    `Title: ${flat(title)}\nFolder: ${cwd}\nAll of it, with the output of the tools: ${file} (read it when you need something that is missing here)`,
    busy ? `${name} was still working when the user switched. It may still change files in this folder, so look at a file again before you edit it.` : '',
    files.length ? `## Files changed so far\n${files.slice(-60).map(f => '- ' + f).join('\n')}` : '',
    early.length ? `## What the user asked earlier (${old.length > early.length ? `${early.length} of ${old.length} messages, ` : ''}shortened)\n${early.join('\n')}` : '',
    `## The conversation${early.length ? ', newest part' : ''}\n${kept.join('\n\n')}`].filter(Boolean).join('\n\n')
}
const full = (items, name, title) => { let by = name; return `# ${flat(title)}\n\n` + items.map(i => { if (i.k === 'hand') { by = i.next || by; return '' }
  return i.k === 'user' ? `## User\n\n${i.text}` : i.k === 'text' ? `## ${i.by || by}\n\n${i.text}` : i.k === 'tool' ? `> ${i.name} ${JSON.stringify(i.input ?? {})}` : i.k === 'result' ? `\`\`\`\n${i.text}\n\`\`\`` : i.k === 'note' ? `(${i.text})` : '' }).filter(Boolean).join('\n\n') + '\n' }

export function makeHandoff({ STATE, read, info, nameOf }) {
  const DIR = path.join(STATE, 'handoffs'), file = (id, x) => path.join(DIR, `${id}.${x}`)
  // A chat that was itself taken over begins with the part before it, up to the moment of the switch.
  async function whole(id, before = Infinity, seen = new Set()) {
    if (seen.has(id) || seen.size > 20) return []; seen.add(id)
    const l = (await read(id)).filter(i => !(i.at > before)), h = l.find(i => i.k === 'hand'); if (!h) return l
    const up = await whole(h.from, h.at, seen).catch(() => [])
    return [...(up.length ? up.map(i => i.by || !['text', 'tool'].includes(i.k) ? i : { ...i, by: h.name }) : [{ k: 'note', old: true, text: `What came before this is in ${file(id, 'md')}` }]), ...l]
  }
  return {
    // Gives the item that the new chat shows, and the text that its agent gets.
    async make(from, id, { room = 60000, busy = false, next = '' } = {}) {
      const at = Date.now(), items = await whole(from), i = await info(from), name = nameOf(from), title = cut(flat(i?.customTitle || i?.summary || items.find(x => x.k === 'user')?.text || 'Chat'), 120)
      if (!items.some(x => x.k === 'user' || x.k === 'text')) throw new Error('There is nothing in that chat to take along')
      const line = lineOf(items.findLast(x => x.k === 'text' && x.text?.trim())?.text || items.findLast(x => x.k === 'user')?.text)
      const text = brief(items, { name, title, cwd: i?.cwd || '', file: file(id, 'md'), busy, room })
      fs.mkdirSync(DIR, { recursive: true, mode: 0o700 }); fs.writeFileSync(file(id, 'md'), full(items, name, title), { mode: 0o600 }); fs.writeFileSync(file(id, 'txt'), text, { mode: 0o600 })
      return { item: { k: 'hand', from, agent: i?.agent || 'claude', name, next, title, line, at }, text }
    },
    text: id => { try { return fs.readFileSync(file(id, 'txt'), 'utf8') } catch { return '' } },
    remove: id => { for (const x of ['md', 'txt']) fs.rmSync(file(id, x), { force: true }) },
  }
}
// Claude Code keeps the chat itself, so there the item travels in front of the text and is read back from the transcript.
export const wrap = h => `${TAG}${JSON.stringify(h.item).replaceAll('<', '\\u003c')}\n${h.text}\n${FENCE}`
export function unwrap(t) {
  if (!t.startsWith(TAG)) return null
  try { const i = JSON.parse(t.slice(TAG.length, t.indexOf('\n'))); return i.k === 'hand' ? i : null } catch { return null }
}
// The same in front of what you typed, for the other agents.
export const before = (text, typed) => text ? `${TAG}\n${text}\n${FENCE}\n\n${typed}` : typed
