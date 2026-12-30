import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, isAbsolute, join } from 'node:path'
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

// The sign-in command needs only the auth method. Request a credential
// exclusively when sending a recording to the fixed ChatGPT endpoint.
export async function checkSignIn(signal, launch = spawn) {
  await authStatus(signal, false, false, launch)
}

export function chatgptSession(signal, refresh = false, launch = spawn) {
  return authStatus(signal, true, refresh, launch)
}

async function authStatus(signal, includeToken, refresh, launch) {
  // A relative PATH entry also affects the interpreter of a CLI installed via npm.
  const path = (process.env.PATH ?? '/usr/bin:/bin').split(delimiter).filter(isAbsolute)
  if (!path.length) throw new DictationError('Check the CLI installation and PATH.', 503)
  const child = launch(codexBinary(), ['app-server'], {
    cwd: homedir(), env: { ...process.env, PATH: path.join(delimiter) },
    stdio: ['pipe', 'pipe', 'ignore'],
    signal: AbortSignal.any([signal, AbortSignal.timeout(12000)])
  })
  const lines = createInterface({ input: child.stdout })
  const failed = () => lines.close()
  child.on('error', failed)
  child.stdin.on('error', failed)
  const send = message => child.stdin.write(JSON.stringify(message) + '\n')
  try {
    send({ id: 1, method: 'initialize', params: {
      clientInfo: { name: 'codex_dictation', title: 'Codex Dictation', version: '0.5.0' }
    } })
    for await (const line of lines) {
      const { id, result, error } = JSON.parse(line)
      if (error) break
      if (id === 1) {
        send({ method: 'initialized' })
        send({ id: 2, method: 'getAuthStatus', params: { includeToken, refreshToken: refresh } })
      }
      if (id === 2) {
        if (result?.authMethod !== 'chatgpt' || (includeToken && !result.authToken)) {
          throw new DictationError('Run codex login and sign in with ChatGPT.', 401)
        }
        return includeToken ? result.authToken : undefined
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
    // Treat cloud output as plain text even in terminals without bracketed paste.
    return result.text.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/gu, ' ').trim()
  }
}
