// How to install an agent on this machine. Pocket only types the command into a terminal; you read it and press Enter.
import fs from 'node:fs'

// What the choice depends on. `have` says if a program is there.
export function machine(have) {
  let ids = []; try { ids = [...fs.readFileSync('/etc/os-release', 'utf8').matchAll(/^ID(?:_LIKE)?="?([^"\n]+)/gm)].flatMap(m => m[1].toLowerCase().split(/\s+/)) } catch {}
  return { os: process.platform, arch: process.arch, musl: process.platform === 'linux' && !process.report?.getReport().header.glibcVersionRuntime, ids, have }
}
// The package manager of each family of Linux. A distribution names its relatives, so Mint counts as Ubuntu and Rocky as Fedora.
const PACK = [[['debian', 'ubuntu'], 'sudo apt install -y'], [['fedora', 'rhel', 'centos'], 'sudo dnf install -y'], [['arch'], 'sudo pacman -S --needed'], [['suse', 'opensuse', 'opensuse-tumbleweed', 'opensuse-leap'], 'sudo zypper install -y'], [['alpine'], 'sudo apk add']]
const pack = m => m.os === 'darwin' ? 'brew install' : PACK.find(([ids]) => ids.some(i => m.ids.includes(i)))?.[1]
// {cmd}: what to run. {no}: why there is nothing to run here.
export function how(k, m) {
  const win = m.os === 'win32', need = (l, cmd) => { const p = pack(m), gone = l.filter(x => !m.have(x)); return !gone.length ? { cmd } : p ? { cmd: `${p} ${gone.join(' ')} && ${cmd}` } : { no: `Install ${gone.join(' and ')} first, then come back here.` } }
  if (k.npm) return win ? { cmd: `npm install -g ${k.npm}` } : need(['npm'], `mkdir -p ~/.local && npm install -g --prefix ~/.local ${k.npm}`)
  if (!k.script) return { no: '' }
  if (!['x64', 'arm64'].includes(m.arch)) return { no: `There is no ${k.name} for this kind of processor (${m.arch}).` }
  if (win) return { cmd: `irm '${k.script.win}' | iex` }
  if (m.musl && k.script.glibc) return { no: `${k.name} does not run on this Linux: it needs glibc, and this one uses musl, as Alpine does.` }
  const run = `${k.script.env ? k.script.env + ' ' : ''}bash`
  return !m.have('curl') && m.have('wget') ? need(['bash'], `wget -qO- ${k.script.sh} | ${run}`) : need(['curl', 'bash'], `curl -fsSL ${k.script.sh} | ${run}`)
}
