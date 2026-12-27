import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter, once } from 'node:events'
import { PassThrough } from 'node:stream'
import { mockHost, mountWorker } from 'orca/testing'
import { createAdapter, host } from './server.mjs'
import { chatgptSession, transcribe } from './codex.mjs'
import * as worker from './worker.mjs'

const dummy = new Blob(['RIFF', '0000', 'WAVE', new Uint8Array(100)], { type: 'audio/wav' })
const headers = { authorization: 'Bearer fixture' }

function recording(model = 'codex-dictation', file = dummy) {
  const form = new FormData()
  form.append('file', file, 'dictation.wav')
  form.append('model', model)
  form.append('language', 'ru')
  return form
}

async function setup(t, recognize) {
  const server = createAdapter('fixture', () => {}, recognize)
  server.listen(0, host)
  await once(server, 'listening')
  t.after(() => { server.close(); server.closeAllConnections() })
  const url = 'http://' + host + ':' + server.address().port + '/v1/audio/transcriptions'
  return (options = {}) => fetch(url, { method: 'POST', headers, body: recording(), ...options })
}

test('forwards only the WAV and language to the fixed destination with the session credential', async t => {
  let called = false
  const post = await setup(t, (file, lang, signal) =>
    transcribe(file, lang, signal, async () => 'session', async (url, opts) => {
      assert.equal(url, 'https://chatgpt.com/backend-api/transcribe')
      assert.equal(opts.headers.Authorization, 'Bearer session')
      assert.equal(opts.redirect, 'error')
      assert.deepEqual([...opts.body.keys()], ['file', 'language'])
      assert.equal(opts.body.get('language'), 'ru')
      assert.equal(opts.body.get('file').size, dummy.size)
      called = true
      return Response.json({ text: ' Проверка. ' })
    }))
  const response = await post()
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { text: 'Проверка.' })
  assert.ok(called)
})

test('rejects unauthenticated, browser, invalid format and wrong model requests locally', async t => {
  let calls = 0
  const post = await setup(t, () => { calls++ })
  assert.equal((await post({ headers: {} })).status, 401)
  assert.equal((await post({ headers: { authorization: 'Bearer invalid' } })).status, 401)
  assert.equal((await post({ headers: { ...headers, origin: 'https://example.org' } })).status, 403)
  assert.equal((await post({ body: 'text' })).status, 415)
  assert.equal((await post({ body: recording('other') })).status, 400)
  assert.equal((await post({ body: recording(undefined, new Blob(['oops'])) })).status, 400)
  assert.equal(calls, 0)
})

test('refreshes only once after a 401 and never returns upstream diagnostics', async t => {
  const refreshes = []
  const post = await setup(t, (file, lang, signal) => transcribe(file, lang, signal,
    async (_, refresh) => { refreshes.push(refresh); return 'session' },
    async () => new Response('private response', { status: 401 })))
  const response = await post()
  assert.equal(response.status, 401)
  assert.deepEqual(refreshes, [false, true])
  assert.doesNotMatch(await response.text(), /private response/)
})

test('cancelling the client aborts recognition and a second recording cannot overlap', { timeout: 5000 }, async t => {
  const started = Promise.withResolvers()
  const stopped = Promise.withResolvers()
  const post = await setup(t, async (_, __, signal) => {
    started.resolve()
    await once(signal, 'abort')
    stopped.resolve()
    signal.throwIfAborted()
  })
  const controller = new AbortController()
  const first = post({ signal: controller.signal }).catch(e => e.name)
  await started.promise
  assert.equal((await post()).status, 429)
  controller.abort()
  assert.equal(await first, 'AbortError')
  await stopped.promise
})

test('Codex stdio uses ChatGPT only and closes the subprocess', { timeout: 5000 }, async () => {
  for (const authMethod of ['chatgpt', 'apikey']) {
    const child = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(), stdout: new PassThrough(), kill() { this.killed = true }
    })
    child.stdin.on('data', chunk => {
      const { id, method } = JSON.parse(chunk)
      if (method === 'initialized') return
      const result = id === 1 ? {} : { authMethod, authToken: 'session' }
      queueMicrotask(() => child.stdout.write(JSON.stringify({ id, result }) + '\n'))
    })
    const session = chatgptSession(new AbortController().signal, false, () => child)
    if (authMethod === 'chatgpt') assert.equal(await session, 'session')
    else await assert.rejects(session, /codex login/)
    assert.equal(child.killed, true)
  }
})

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

test('accepts a streamed multipart recording with no declared length', async t => {
  const post = await setup(t, async file => String(file.size))
  const request = new Request('http://localhost', { method: 'POST', body: recording() })
  const response = await post({
    body: request.body, duplex: 'half',
    headers: { ...headers, origin: 'null', 'content-type': request.headers.get('content-type') }
  })
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { text: String(dummy.size) })
})

test('no tokens or raw exceptions in client-facing errors', async t => {
  const post = await setup(t, async () => { throw new Error('confidential') })
  const response = await post()
  assert.equal(response.status, 502)
  assert.doesNotMatch(await response.text(), /confidential/)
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
