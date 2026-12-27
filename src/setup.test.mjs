import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { setupPanel } from './setup.mjs'

test('one setup panel handles all three copy buttons without receiving the secret', () => {
  const commands = []
  const clipboard = []
  const updates = []
  const helper = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(), stdout: new PassThrough(), kill() { this.killed = true }
  })
  helper.stdin.on('data', line => updates.push(JSON.parse(line)))
  let shown = 0
  const panel = setupPanel(value => { clipboard.push(value); return true }, assert.fail,
    (binary, args) => { commands.push([binary, ...args]); return helper }, () => shown++)
  const url = 'http://127.0.0.1:18765/v1'
  const changed = 'http://127.0.0.1:20808/v1'
  const key = 'private-test-value'
  panel.show(url, key)
  panel.show(url, key)
  assert.equal(commands.length, 1)
  assert.match(commands[0][1], /Setup\.swift$/)
  assert.deepEqual(updates.at(-1), { url, show: true })
  helper.stdout.write('visible\n')
  assert.equal(shown, 1)
  assert.deepEqual(clipboard, [])
  helper.stdout.write('url\nmodel\nkey\nunknown\n')
  assert.deepEqual(clipboard, [url, 'codex-dictation', key])
  assert.deepEqual(updates.at(-1), { field: 'key', copied: true })
  panel.update(changed)
  assert.deepEqual(updates.at(-1), { url: changed })
  helper.stdout.write('url\n')
  assert.equal(clipboard.at(-1), changed)
  assert.equal(JSON.stringify([commands, updates]).includes(key), false)
  panel.close()
  assert.equal(helper.killed, true)
  helper.stdout.write('key\n')
  assert.equal(clipboard.length, 4)
})

test('setup reports failed launches and can open again after closing', () => {
  let failures = 0
  let child
  const panel = setupPanel(() => false, () => failures++, () => {
    child = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(), stdout: new PassThrough(), kill() {}
    })
    return child
  })
  panel.show('local', 'secret')
  child.emit('error', new Error('unavailable'))
  child.emit('exit', 1)
  assert.equal(failures, 1)
  panel.show('local', 'secret')
  const opened = child
  child.emit('exit', 0)
  panel.show('local', 'secret')
  assert.notEqual(opened, child)
  assert.equal(failures, 1)
  panel.close()
})
