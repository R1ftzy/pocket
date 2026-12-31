// Chats that nobody opened: an agent ran `claude -p` in its shell, or a script asked for the plan limits. The page keeps these apart.
import fs from 'node:fs'

const HEAD = 128 << 10, known = new Map()
// The id of the chat that started this one, '' when that is not known, null for a chat of your own.
export function madeBy(id, file, size) {
  const old = known.get(id); if (old && (old.done || old.size === size)) return old.by
  let by = null, done = size > HEAD
  try {
    const b = Buffer.alloc(Math.min(size, HEAD)), fd = fs.openSync(file, 'r'); let n; try { n = fs.readSync(fd, b, 0, b.length, 0) } finally { fs.closeSync(fd) }
    const text = b.toString('utf8', 0, n), rows = []; for (const l of text.split('\n')) try { if (l) rows.push(JSON.parse(l)) } catch {}
    // Claude Code writes this near the top. A fork copies it, but there it still names the chat it was copied from.
    const from = rows.filter(r => r.type === 'derived-from').flatMap(r => r.sessions || []).find(s => s.via === 'subprocess' && s.started === id)
    if (from) { by = String(from.id || ''); done = true }
    // Only a command such as /usage, and never a word from the model: there is no chat in it.
    else if (!done && rows.some(r => r.type === 'system' && r.subtype === 'local_command') && !rows.some(r => r.type === 'assistant') && rows.every(r => r.type !== 'user' || r.isMeta || /^\s*<(command-name|command-message|local-command)/.test(typeof r.message?.content === 'string' ? r.message.content : ''))) by = ''
  } catch { return null }
  known.set(id, { by, size, done }); return by
}
