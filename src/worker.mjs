import { randomBytes } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { chatgptSession, DictationError } from './codex.mjs'
import { setupPanel } from './setup.mjs'
import { createAdapter, host } from './server.mjs'

const states = {
  idle: ['Dictation', 'neutral'],
  busy: ['Transcribing…', 'accent'],
  ready: ['Dictation', 'success'],
  error: ['Dictation !', 'warning']
}

let stop

function writeClipboard(value) {
  const result = spawnSync('/usr/bin/pbcopy', [], { input: value, timeout: 2000 })
  return result.status === 0
}

function copy(value, message) {
  return writeClipboard(value) ? message : 'Could not copy to the clipboard. This command requires macOS.'
}

export default async function activate(orca) {
  let server
  let key
  let warning
  let pending = Promise.resolve()
  const baseUrl = () => 'http://' + host + ':' + server.address().port + '/v1'
  const status = (state, tooltip) => {
    const [text, tone] = states[warning ? 'error' : state]
    void orca.host.call('statusBar.update', {
      id: 'dictation', text, tone, tooltip: warning || tooltip
    }).catch(() => {})
  }
  const register = (id, command) => orca.commands.register(id, async () => {
    await pending
    if (!server?.listening) return warning || 'Dictation is starting. Try again shortly.'
    return command(baseUrl())
  })
  const panel = setupPanel(writeClipboard, () => {
    status('error', 'Setup requires Swift on macOS. The palette copy commands are still available.')
  }, undefined, () => orca.log('Voice setup window is visible.'))
  register('dictation.setup', url => {
    panel.show(url, key)
    return 'Open Settings → Voice → OpenAI-compatible. The setup window stays on top.'
  })
  register('dictation.copyUrl', url =>
    copy(url, 'Copied ' + url + '. Save this URL and the local API key in Voice.'))
  register('dictation.copyKey', url =>
    copy(key, 'Local key copied. In Voice select OpenAI-compatible, ' + url + ', model codex-dictation.'))
  register('dictation.check', async url => {
    try {
      await chatgptSession(AbortSignal.timeout(12000))
      status('ready', 'Signed in with ChatGPT · ' + url)
      return 'Signed in with ChatGPT. Listening at ' + url
    } catch (error) {
      const message = error instanceof DictationError ? error.message : 'Check codex login status.'
      status('error', message)
      return message
    }
  })

  async function listen() {
    let port
    try {
      port = (await orca.settings.get('port')) ?? 18765
      if (!Number.isInteger(port) || port < 1024 || port > 65535) {
        throw new RangeError('Invalid port')
      }
      if (!key) {
        key = await orca.secrets.get('local-api-key')
        if (!key) {
          const generated = randomBytes(32).toString('base64url')
          await orca.secrets.set('local-api-key', generated)
          key = generated
        }
      }
      if (server?.address()?.port !== port) {
        // Bind first so an occupied port never takes down the working adapter.
        const next = createAdapter(key, (state, tooltip) => {
          if (server === next) status(state, tooltip)
        })
        next.listen(port, host)
        await once(next, 'listening')
        server?.close() // let active uploads finish on the previous port
        server = next
        panel.update(baseUrl())
      }
      warning = undefined
      status('idle', 'Listening at ' + baseUrl() + ' · Click to set up Voice')
    } catch (error) {
      if (error.code === 'EADDRINUSE') warning = 'Port ' + port + ' is in use.'
      else if (error instanceof RangeError) warning = 'Choose a port from 1024 to 65535.'
      else warning = 'Unable to start dictation. Check keychain and network permissions.'
      if (server?.listening) warning += ' Still listening at ' + baseUrl()
      status('error', warning)
    }
  }

  // A settings field can emit several changes before the first listen completes.
  const reload = () => { pending = pending.then(listen) }
  const subscription = orca.settings.onDidChange(({ key }) => {
    if (key === 'port') reload()
  })
  stop = async () => {
    subscription.dispose()
    panel.close()
    await pending
    if (!server?.listening) return
    const closed = once(server, 'close')
    server.close()
    server.closeAllConnections()
    await closed
  }
  reload()
  await pending
}

export async function deactivate() {
  await stop?.()
  stop = undefined
}
