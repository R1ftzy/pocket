import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { how } from '../agents/get.mjs'
import { steps } from '../agents/index.mjs'
import { Term } from '../term.mjs'

const all = () => true, pc = (o = {}) => ({ os: 'linux', arch: 'x64', musl: false, ids: ['ubuntu', 'debian'], have: all, ...o }), no = (...l) => x => !l.includes(x)
const npm = { name: 'Codex', npm: '@openai/codex' }, agy = { name: 'Antigravity CLI', script: { sh: 'https://a/i.sh', win: 'https://a/i.ps1', glibc: true } }
test('the install command fits the machine', () => {
  assert.equal(how(npm, pc()).cmd, 'mkdir -p ~/.local && npm install -g --prefix ~/.local @openai/codex')
  assert.equal(how(npm, pc({ os: 'win32' })).cmd, 'npm install -g @openai/codex')
  assert.equal(how(agy, pc()).cmd, 'curl -fsSL https://a/i.sh | bash'); assert.equal(how(agy, pc({ os: 'darwin', ids: [] })).cmd, 'curl -fsSL https://a/i.sh | bash')
  assert.equal(how(agy, pc({ os: 'win32', ids: [] })).cmd, "irm 'https://a/i.ps1' | iex")
  assert.equal(how(agy, pc({ have: no('curl') })).cmd, 'wget -qO- https://a/i.sh | bash')
})
test('what is missing comes from the package manager of the distribution', () => {
  const cmd = ids => how(npm, pc({ ids, have: no('npm') })).cmd?.split(' && ')[0]
  assert.equal(cmd(['linuxmint', 'ubuntu', 'debian']), 'sudo apt install -y npm'); assert.equal(cmd(['rocky', 'rhel', 'centos', 'fedora']), 'sudo dnf install -y npm'); assert.equal(cmd(['manjaro', 'arch']), 'sudo pacman -S --needed npm')
  assert.match(how(npm, pc({ ids: ['nixos'], have: no('npm') })).no, /Install npm first/)
})
test('an agent that cannot run here says why', () => { assert.match(how(agy, pc({ musl: true, ids: ['alpine'] })).no, /glibc/); assert.match(how(agy, pc({ arch: 'arm' })).no, /processor/) })
test('effort goes from least to most, and the default is not a step', () => {
  assert.deepEqual(steps(['low', 'high', 'max', 'default']), ['low', 'high', 'max']); assert.deepEqual(steps(['max', 'xhigh', 'low', 'minimal']), ['minimal', 'low', 'xhigh', 'max']); assert.deepEqual(steps(['warm', 'cold']), ['warm', 'cold'])
})
test('a command is typed into the terminal and waits for Enter', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pocket-type-')), f = path.join(d, 'ran'), t = new Term({ cwd: d, title: 'x', cmd: ['bash', '--norc'], env: { ...process.env, PS1: '$ ' }, type: `echo hi > ${f}\n`, cols: 200 }), out = () => Buffer.concat(t.buf).toString(), wait = async p => { for (let i = 0; i < 80 && !p(); i++) await new Promise(r => setTimeout(r, 50)) }
  try {
    await wait(() => out().includes('echo hi >')); await new Promise(r => setTimeout(r, 500)); assert.ok(out().includes('echo hi >')); assert.equal(fs.existsSync(f), false)
    t.p.stdin.write('\r'); await wait(() => fs.existsSync(f)); assert.equal(fs.existsSync(f), true)
  } finally { t.close(); await wait(() => t.over); fs.rmSync(d, { recursive: true, force: true }) }
})
