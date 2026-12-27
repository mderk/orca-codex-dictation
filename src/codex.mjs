import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

const endpoint = 'https://chatgpt.com/backend-api/transcribe'

// Only these messages may leave the worker. Never forward child output or HTTP errors.
export class DictationError extends Error {
  constructor(message, status = 502) {
    super(message)
    this.status = status
  }
}

function codexBinary() {
  // Finder-launched apps may have a minimal PATH. Avoid shell resolution in a workspace.
  const paths = ['/opt/homebrew/bin/codex', '/usr/local/bin/codex',
    join(homedir(), '.local/bin/codex'), join(homedir(), '.codex/bin/codex')]
  return paths.find(existsSync) ?? 'codex'
}

export async function chatgptSession(signal, refresh = false, launch = spawn) {
  const child = launch(codexBinary(), ['app-server'], {
    cwd: homedir(), stdio: ['pipe', 'pipe', 'ignore'],
    signal: AbortSignal.any([signal, AbortSignal.timeout(12000)])
  })
  const lines = createInterface({ input: child.stdout })
  const failed = () => lines.close()
  child.on('error', failed)
  child.stdin.on('error', failed)
  const send = message => child.stdin.write(JSON.stringify(message) + '\n')
  try {
    send({ id: 1, method: 'initialize', params: {
      clientInfo: { name: 'codex_dictation', title: 'Codex Dictation', version: '0.4.0' }
    } })
    for await (const line of lines) {
      const { id, result, error } = JSON.parse(line)
      if (error) break
      if (id === 1) {
        send({ method: 'initialized' })
        send({ id: 2, method: 'getAuthStatus', params: { includeToken: true, refreshToken: refresh } })
      }
      if (id === 2) {
        if (result?.authMethod !== 'chatgpt' || !result.authToken) {
          throw new DictationError('Run codex login and sign in with ChatGPT.', 401)
        }
        return result.authToken
      }
    }
  } finally {
    lines.close()
    child.stdin.end()
    child.kill()
  }
  throw new DictationError('Cannot reach Codex. Check the CLI installation and sign-in.', 503)
}

export async function transcribe(file, language, signal, session = chatgptSession, request = fetch) {
  const form = new FormData()
  form.append('file', file, 'audio.wav')
  if (language) form.append('language', language)
  for (const refresh of [false, true]) {
    const token = await session(signal, refresh)
    const response = await request(endpoint, {
      method: 'POST', body: form, signal, redirect: 'error',
      headers: { Authorization: 'Bearer ' + token }
    })
    if (!response.ok) {
      await response.body?.cancel()
      if (response.status === 401 && !refresh) continue
      if (response.status === 401) throw new DictationError('Sign in again with codex login.', 401)
      if (response.status === 403) throw new DictationError('ChatGPT refused transcription for this session.', 403)
      if (response.status === 429) throw new DictationError('ChatGPT rate limit reached. Try again later.', 429)
      throw new DictationError('ChatGPT transcription failed (HTTP ' + response.status + ').')
    }
    const result = await response.json()
    if (typeof result?.text !== 'string') throw new DictationError('Unexpected transcription response.')
    return result.text.trim()
  }
}
