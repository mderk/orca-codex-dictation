import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mockHost, mountWorker } from 'orca/testing'
import { createAdapter, host } from './server.mjs'
import * as worker from './worker.mjs'

test('Orca starts the worker and registers its status item', async () => {
  const instance = await mountWorker(worker)
  try {
    assert.deepEqual(instance.refusals, [])
    const update = instance.host.calls.find(c => c.method === 'statusBar.update')
    assert.match(update.params.tooltip, /Listening at|Port 18765 is in use/)
  } finally {
    await instance.deactivate()
  }
})

async function reservePort(t) {
  const listener = createAdapter('reserved', () => {})
  listener.listen(0, host)
  await once(listener, 'listening')
  t.after(() => listener.close())
  return listener
}

async function release(listener) {
  const port = listener.address().port
  const closed = once(listener, 'close')
  listener.close()
  await closed
  return port
}

test('live port changes keep the key and recover after an occupied port', { timeout: 5000 }, async t => {
  const first = await reservePort(t)
  const second = await reservePort(t)
  const secondPort = second.address().port
  const firstPort = await release(first)
  let settings
  const instance = await mountWorker({
    default(orca) {
      settings = orca.settings
      return worker.default(orca)
    },
    deactivate: worker.deactivate
  }, { host: mockHost({ settings: { port: firstPort } }) })
  const key = instance.host.data().secrets['local-api-key']
  const url = port => 'http://127.0.0.1:' + port + '/v1'
  const probe = async port => {
    // Valid local key, invalid body. A 415 proves routing without a real transcription.
    const response = await fetch(url(port) + '/audio/transcriptions', {
      method: 'POST', headers: { authorization: 'Bearer ' + key }, body: 'probe'
    })
    await response.body.cancel()
    return response.status
  }
  const tooltip = () => instance.host.callsOf('statusBar.update').at(-1)?.tooltip
  const waitFor = async text => {
    for (let i = 0; i < 80; i++) {
      if (tooltip()?.includes(text)) return
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    assert.fail('Expected ' + text + ', got ' + tooltip())
  }
  try {
    await waitFor(url(firstPort))
    assert.equal(await probe(firstPort), 415)
    await settings.set('port', secondPort)
    await waitFor('Port ' + secondPort + ' is in use')
    assert.ok(tooltip().includes(url(firstPort)))
    assert.equal(await probe(firstPort), 415)
    await settings.set('port', firstPort)
    await waitFor('Listening at ' + url(firstPort))
    await release(second)
    await settings.set('port', secondPort)
    await waitFor(url(secondPort))
    assert.equal(await probe(secondPort), 415)
    assert.equal(instance.host.data().secrets['local-api-key'], key)
    await assert.rejects(probe(firstPort), /fetch failed/)
    assert.deepEqual(instance.refusals, [])
  } finally {
    await instance.deactivate()
  }
  await assert.rejects(probe(secondPort), /fetch failed/)
})

test('port outside the allowed range cannot open a listener', async () => {
  const instance = await mountWorker(worker, { host: mockHost({ settings: { port: 65536 } }) })
  try {
    assert.match(await instance.command('dictation.copyUrl'), /1024 to 65535/)
  } finally {
    await instance.deactivate()
  }
})
