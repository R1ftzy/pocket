// app.js hands share.js what it needs. A name that is missing on either side only shows when somebody opens Share chat.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { HERE } from './help.mjs'

test('share.js takes everything app.js gives it, and nothing else', () => {
  const read = f => fs.readFileSync(path.join(HERE, 'public', f), 'utf8')
  const given = /import\('\.\/share\.js'\)\)\.default\(\{(.*?)\}\)/s.exec(read('app.js'))[1], taken = /export default function share\(\{(.*?)\}\)/s.exec(read('share.js'))[1]
  const names = s => s.split(',').map(x => x.split(':')[0].trim()).filter(Boolean).sort()
  assert.deepEqual(names(taken), names(given))
})
