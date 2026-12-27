import { timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import { DictationError, transcribe } from './codex.mjs'

export const host = '127.0.0.1'
const maxBytes = 20 * 1024 * 1024 // Orca sends at most ten minutes of 16 kHz mono PCM16.

async function readRecording(req) {
  const type = req.headers['content-type'] ?? ''
  if (!/^multipart\/form-data;/i.test(type)) throw new DictationError('Expected multipart audio.', 415)
  // Electron may stream multipart bodies without a Content-Length header.
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > maxBytes) throw new DictationError('Recording is too large.', 413)
    chunks.push(chunk)
  }
  const form = await new Response(Buffer.concat(chunks), {
    headers: { 'Content-Type': type }
  }).formData().catch(() => null)
  const file = form?.get('file')
  const language = form?.get('language')
  if (form?.get('model') !== 'codex-dictation') {
    throw new DictationError('Set the Voice model to codex-dictation.', 400)
  }
  if (!(file instanceof Blob) || file.type !== 'audio/wav' || file.size <= 44 ||
      await file.slice(0, 4).text() !== 'RIFF' || await file.slice(8, 12).text() !== 'WAVE') {
    throw new DictationError('Expected a WAV file from Orca Voice.', 400)
  }
  if (language && (typeof language !== 'string' || !/^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(language))) {
    throw new DictationError('Invalid dictation language.', 400)
  }
  return { file, language }
}

export function createAdapter(key, onState, recognize = transcribe) {
  if (!key) throw new Error('Missing local key')
  const expected = Buffer.from('Bearer ' + key)
  let active
  const server = createServer({ requestTimeout: 15000, headersTimeout: 5000 }, async (req, res) => {
    const reply = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      res.end(JSON.stringify(body))
    }
    const fail = (status, message) => reply(status, { error: { message } })
    if (req.method !== 'POST' || req.url !== '/v1/audio/transcriptions') return fail(404, 'Not found.')
    if (req.headers.host !== host + ':' + req.socket.localPort ||
        (req.headers.origin && req.headers.origin !== 'null')) {
      return fail(403, 'Local Orca clients only.')
    }
    const supplied = Buffer.from(req.headers.authorization ?? '')
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
      return fail(401, 'Copy the local API key from Codex Dictation and save it in Voice.')
    }
    if (active) return fail(429, 'Dictation is already in progress.')
    const controller = new AbortController()
    active = controller
    res.once('close', () => controller.abort())
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(60000)])
    try {
      const { file, language } = await readRecording(req)
      signal.throwIfAborted()
      onState('busy', 'Transcribing with ChatGPT')
      const text = await recognize(file, language, signal)
      reply(200, { text })
      onState('ready', 'Last transcription succeeded')
    } catch (error) {
      if (controller.signal.aborted) {
        onState('idle', 'Dictation cancelled')
        return
      }
      const safe = error instanceof DictationError ? error :
        new DictationError(signal.aborted ? 'Transcription timed out.' : 'Check Codex sign-in and network access.')
      // Voice settings are private to Orca. A rejected upload says nothing
      // about the current settings once the user edits them.
      if ([400, 413, 415].includes(safe.status)) {
        onState('idle', 'Last upload rejected: ' + safe.message)
      } else {
        onState('error', safe.message)
      }
      fail(safe.status, safe.message)
    } finally {
      active = undefined
    }
  })
  server.on('close', () => active?.abort())
  return server
}
