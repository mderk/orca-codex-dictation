import { randomBytes } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { chatgptSession, DictationError } from './codex.mjs'
import { baseUrl, createAdapter, host, port } from './server.mjs'

const states = {
  idle: ['Dictation', 'neutral'],
  busy: ['Transcribing…', 'accent'],
  ready: ['Dictation', 'success'],
  error: ['Dictation !', 'warning']
}

let server

export default async function activate(orca) {
  const status = (state, tooltip) => {
    const [text, tone] = states[state]
    void orca.host.call('statusBar.update', { id: 'dictation', text, tone, tooltip }).catch(() => {})
  }
  let key
  let startupError
  orca.commands.register('dictation.copyKey', () => {
    if (startupError) return startupError
    if (!key || !server?.listening) return 'Dictation is starting. Try again shortly.'
    const copy = spawnSync('/usr/bin/pbcopy', [], { input: key, timeout: 2000 })
    return copy.status === 0
      ? 'Local key copied. In Voice select OpenAI Compatible, ' + baseUrl + ', model codex-dictation.'
      : 'Could not copy the local key. This command requires macOS.'
  })
  orca.commands.register('dictation.check', async () => {
    if (startupError) return startupError
    if (!server?.listening) return 'Dictation is starting.'
    try {
      await chatgptSession(AbortSignal.timeout(12000))
      status('ready', 'Signed in with ChatGPT · ' + baseUrl)
      return 'Signed in with ChatGPT. Listening at ' + baseUrl
    } catch (error) {
      const message = error instanceof DictationError ? error.message : 'Check codex login status.'
      status('error', message)
      return message
    }
  })
  try {
    key = await orca.secrets.get('local-api-key')
    if (!key) {
      key = randomBytes(32).toString('base64url')
      await orca.secrets.set('local-api-key', key)
    }
    server = createAdapter(key, status)
    server.listen(port, host)
    await once(server, 'listening')
    status('idle', 'Listening at ' + baseUrl + ' · Click to check Codex sign-in')
  } catch (error) {
    startupError = error.code === 'EADDRINUSE'
      ? 'Port ' + port + ' is in use. Stop the conflicting service and restart the plugin.'
      : 'Could not start dictation. Check the OS keychain and local network permissions.'
    status('error', startupError)
  }
}

export async function deactivate() {
  if (!server?.listening) return
  const closed = once(server, 'close')
  server.close()
  server.closeAllConnections()
  await closed
}
