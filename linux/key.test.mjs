import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('Linux setup reuses the private key and refuses exposed or redirected keys', {
  skip: process.platform === 'win32'
}, t => {
  const home = mkdtempSync(join(tmpdir(), 'dictation-key-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const file = join(home, '.config/orca-codex-dictation/key')
  const moduleUrl = new URL('./key.mjs', import.meta.url).href
  const init = () => spawnSync(process.execPath, ['--input-type=module', '-e',
    'import { localKey } from ' + JSON.stringify(moduleUrl) + '; localKey(true)'],
    { env: { HOME: home } }).status
  assert.equal(init(), 0)
  const key = readFileSync(file, 'utf8')
  assert.ok(/^[0-9a-f]{64}$/.test(key))
  assert.equal(statSync(file).mode & 0o077, 0)
  assert.equal(init(), 0)
  assert.ok(readFileSync(file, 'utf8') === key)
  chmodSync(file, 0o644)
  assert.equal(init(), 1)
  unlinkSync(file)
  symlinkSync(join(home, 'elsewhere'), file)
  assert.equal(init(), 1)
})
