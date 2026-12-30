// What is running right now: every chat at work, its subagents, theirs, and background commands. For the Agents map (public/map.js).
import fs from 'node:fs'
import path from 'node:path'

const END = 96 << 10, KEYS = ['description', 'command', 'file_path', 'notebook_path', 'path', 'pattern', 'query', 'url', 'skill']
const brief = (name, input = {}) => ({ name, input: Object.fromEntries(KEYS.filter(k => typeof input?.[k] === 'string').map(k => [k, input[k].slice(0, 160)])) })
// The last thing a transcript says was done. Only its end is read, and only when it changed.
const seen = new Map()
export function lastStep(file) {
  try {
    const s = fs.statSync(file), was = seen.get(file); if (was?.key === s.size + ':' + s.mtimeMs) return was.step
    const n = Math.min(s.size, END), b = Buffer.alloc(n), fd = fs.openSync(file, 'r'); try { fs.readSync(fd, b, 0, n, s.size - n) } finally { fs.closeSync(fd) }
    const lines = b.toString('utf8').split('\n'); if (n < s.size) lines.shift()
    let step = null
    for (let i = lines.length - 1; i >= 0 && !step; i--) {
      if (!lines[i].includes('"assistant"')) continue
      let m; try { m = JSON.parse(lines[i]) } catch { continue }
      if (m.type !== 'assistant' || !Array.isArray(m.message?.content)) continue
      const t = m.message.content.findLast(x => x.type === 'tool_use'); step = t ? brief(t.name, t.input) : m.message.content.some(x => x.type === 'text') ? { say: 'Writing' } : { say: 'Thinking' }
    }
    if (seen.size > 300) seen.clear(); seen.set(file, { key: s.size + ':' + s.mtimeMs, step }); return step
  } catch { return null }
}
// An agent started by another agent: that is the one whose transcript has the call. Found once, then known.
const parents = new Map()
export function parentOf(dir, a, others) {
  const k = path.join(dir, a.id); if (parents.has(k)) return parents.get(k)
  for (const o of others) if (o.id !== a.id) try { if (a.tool && fs.readFileSync(path.join(dir, `agent-${o.id}.jsonl`), 'utf8').includes(`"${a.tool}"`)) { parents.set(k, o.id); return o.id } } catch {}
  return null
}
export const makeMap = ({ lives, openElsewhere, transcript, diskJobs }) => () => {
  const out = [], other = openElsewhere()
  const dirOf = id => { const f = transcript(id); return f ? path.join(f.slice(0, -6), 'subagents') : null }
  const subs = (id, jobs, all) => { const dir = dirOf(id); return jobs.map(j => ({ id: j.id, kind: j.type === 'local_agent' ? 'agent' : 'command', type: j.agent, about: j.about, started: j.started, parent: dir && j.depth > 1 ? parentOf(dir, j, all) : null, step: j.type === 'local_agent' && dir ? lastStep(path.join(dir, `agent-${j.id}.jsonl`)) : null })) }
  for (const l of lives.values()) {
    const own = [...l.jobs.values()].filter(j => j.status === 'running'); if (!l.busy && !own.length && !l.asks.size) continue
    // Agents that an agent started are not reported to Pocket, only written to disk.
    const disk = own.length ? diskJobs(l.id, true) : [], deep = disk.filter(d => d.status === 'running' && d.depth > 1 && !l.jobs.has(d.id)), t = l.items.findLast(i => i.k === 'tool')
    out.push({ id: l.id, busy: l.busy, ask: l.asks.size > 0, live: true, step: !l.busy ? null : l.partial ? { say: l.partial.k === 'think' ? 'Thinking' : 'Writing' } : t ? brief(t.name, t.input) : { say: 'Thinking' }, subs: subs(l.id, [...own, ...deep], disk) })
  }
  for (const [id, o] of other) {
    const disk = diskJobs(id, true), on = disk.filter(d => d.status === 'running'); if (!o.busy && !o.waiting && !on.length) continue
    const f = transcript(id); out.push({ id, busy: !!o.busy, ask: !!o.waiting, live: false, where: o.where, step: o.busy && f ? lastStep(f) : null, subs: subs(id, on, disk) })
  }
  return out
}
