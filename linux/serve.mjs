import { once } from 'node:events'
import { checkSignIn, DictationError } from '../src/codex.mjs'
import { createAdapter, host } from '../src/server.mjs'
import { localKey, port } from './key.mjs'

async function run() {
  if (process.platform !== 'linux' || process.getuid() === 0) {
    throw new DictationError('Run under the Linux account that owns Orca and Codex.')
  }
  process.umask(0o077)
  if (process.argv[2] === '--init') {
    await checkSignIn(AbortSignal.timeout(15000))
    localKey(true)
    console.log('Codex is signed in. Local key ready.')
    return
  }
  if (process.argv.length !== 2) throw new DictationError('Usage: node serve.mjs [--init]')
  const server = createAdapter(localKey(), state => {
    if (state === 'error') console.error('Transcription failed. Check Codex sign-in and network access.')
  })
  server.listen(port, host)
  await once(server, 'listening')
  console.log('Codex Dictation ready on loopback.')
  function stop() {
    server.close()
    server.closeAllConnections()
  }
  process.once('SIGTERM', stop)
  process.once('SIGINT', stop)
}

run().catch(error => {
  console.error(error instanceof DictationError ? error.message :
    error.code === 'EADDRINUSE' ? 'Local port 18765 is already in use.' :
    'Cannot start Codex Dictation. Check Node, Codex and private key permissions.')
  process.exitCode = 1
})
