import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter, once } from 'node:events'
import { PassThrough } from 'node:stream'
import { createAdapter, host } from './server.mjs'
import { chatgptSession, checkSignIn, transcribe } from './codex.mjs'

const dummy = new Blob(['RIFF', '0000', 'WAVE', new Uint8Array(100)], { type: 'audio/wav' })
const headers = { authorization: 'Bearer fixture' }

function recording(model = 'codex-dictation', file = dummy) {
  const form = new FormData()
  form.append('file', file, 'dictation.wav')
  form.append('model', model)
  form.append('language', 'ru')
  return form
}

async function setup(t, recognize, onState = () => {}) {
  const server = createAdapter('fixture', onState, recognize)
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
    for (const includeToken of [false, true]) {
      const child = Object.assign(new EventEmitter(), {
        stdin: new PassThrough(), stdout: new PassThrough(), kill() { this.killed = true }
      })
      let request
      child.stdin.on('data', chunk => {
        const { id, method, params } = JSON.parse(chunk)
        if (method === 'initialized') return
        if (id === 2) request = { method, params }
        const result = id === 1 ? {} : { authMethod, authToken: params.includeToken ? 'session' : null }
        queueMicrotask(() => child.stdout.write(JSON.stringify({ id, result }) + '\n'))
      })
      const signal = new AbortController().signal
      const launch = () => child
      const session = includeToken ? chatgptSession(signal, false, launch) : checkSignIn(signal, launch)
      if (authMethod === 'chatgpt') assert.equal(await session, includeToken ? 'session' : undefined)
      else await assert.rejects(session, /codex login/)
      assert.deepEqual(request, { method: 'getAuthStatus', params: { includeToken, refreshToken: false } })
      assert.equal(child.killed, true)
    }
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

test('a bad model is reported for that upload without a stale warning', async t => {
  const states = []
  const post = await setup(t, async () => 'ok', (...args) => states.push(args))
  const rejected = await post({ body: recording('other') })
  assert.equal(rejected.status, 400)
  assert.match((await rejected.json()).error.message, /codex-dictation/)
  assert.equal(states[0][0], 'idle')
  assert.match(states[0][1], /Last upload rejected.*codex-dictation/)
  assert.equal((await post()).status, 200)
  assert.deepEqual(states.map(([state]) => state), ['idle', 'busy', 'ready'])
})

test('service refusals remain visible without retrying or leaking the response', async t => {
  for (const status of [403, 429]) {
    const states = []
    let calls = 0
    const post = await setup(t, (file, lang, signal) =>
      transcribe(file, lang, signal, async () => 'session', async () => {
        calls++
        return new Response('private response', { status })
      }), (...args) => states.push(args))
    const result = await post()
    assert.equal(result.status, status)
    assert.equal(calls, 1)
    assert.equal(states.at(-1)[0], 'error')
    assert.doesNotMatch(JSON.stringify(states) + await result.text(), /private response/)
  }
})

test('the adapter returns single-line plain text without terminal control characters', async () => {
  const text = await transcribe(dummy, null, new AbortController().signal, async () => 'session',
    async () => Response.json({ text: 'Привет\r\nмир\t🌍\u001b\u009b\u007f!\u2028ok' }))
  assert.equal(text, 'Привет мир 🌍 ! ok')
})

test('unknown paths, browser preflight and foreign host headers are rejected before recognition', async t => {
  let requests = 0
  const server = createAdapter('fixture', () => {}, () => { requests++ })
  server.listen(0, host)
  await once(server, 'listening')
  t.after(() => { server.close(); server.closeAllConnections() })
  const { request } = await import('node:http')
  function status(method, path, authority) {
    return new Promise((resolve, reject) => {
      const req = request({ host, port: server.address().port, method, path,
        headers: { ...headers, host: authority } }, response => {
        response.resume()
        resolve(response.statusCode)
      })
      req.on('error', reject)
      req.end()
    })
  }
  const route = '/v1/audio/transcriptions'
  const local = host + ':' + server.address().port
  assert.equal(await status('OPTIONS', route, local), 404)
  assert.equal(await status('GET', route, local), 404)
  assert.equal(await status('POST', '/v1/other', local), 404)
  assert.equal(await status('POST', route, 'example.org'), 403)
  assert.equal(requests, 0)
})
