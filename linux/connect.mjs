// Bundle against the Orca checkout. Only this one-time setup helper needs Orca sources.
import { execFileSync } from 'node:child_process'
import { isDeepStrictEqual } from 'node:util'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { lstatSync } from 'node:fs'
import { RuntimeClient } from 'orca-src/cli/runtime/client'
import { createOrcadSecretStore } from 'orca-src/main/orcad/credentials/orcad-secret-store'
import { orcadSecretStatePath } from 'orca-src/main/orcad/credentials/orcad-secret-key-resolution'
import { readStoredRecord } from 'orca-src/main/orcad/credentials/orcad-secret-key-record'
import { setSecretStore } from 'orca-src/shared/secure-storage/secret-store'
import {
  openAiCompatibleSpeechProviderEnvelopeFile,
  readOpenAiCompatibleSpeechProvider,
  saveOpenAiCompatibleSpeechProvider
} from 'orca-src/main/speech/openai-compatible-speech-provider-store'
import { localKey, port } from './key.mjs'

const root = join(homedir(), '.orca')
const modelId = 'openai-compatible'
const cli = new RuntimeClient(root, 15000, null, null)
const catalog = async () => (await cli.call('speech.models.list', {})).result
const ready = state => state.models.some(m => m.id === modelId && m.status === 'ready')
class SetupError extends Error {}
function requireSetup(ok, message) {
  if (!ok) throw new SetupError(message)
}
function listenerReady() {
  const options = { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'pipe'] }
  const pid = Number(execFileSync('/usr/bin/systemctl',
    ['--user', 'show', '-p', 'MainPID', '--value', 'orca-codex-dictation.service'], options))
  const sockets = execFileSync('ss', ['-H', '-ltnp', 'sport = :' + port], options)
  return pid > 1 && sockets.split('\n').some(line =>
    line.includes('127.0.0.1:' + port + ' ') && line.includes('pid=' + pid + ','))
}

async function setup() {
  const mode = process.argv[2]
  requireSetup(process.platform === 'linux' && process.getuid() !== 0 &&
    ['--check', '--configure'].includes(mode), 'Run with --check or --configure as the Orca user.')
  const state = await catalog()
  requireSetup(!state.selectedModelId || state.selectedModelId === modelId,
    'Another voice model is selected. Keep it or explicitly deselect it in Orca first.')
  const options = { keyDir: root, userDataPath: root }
  const record = readStoredRecord(orcadSecretStatePath(options))
  requireSetup(record.kind === 'record' && record.stored.backend === 'host-file',
    'An existing Orca host-file store is required.')
  const store = createOrcadSecretStore(() => {})
  requireSetup(await store.prepare(options), 'Existing Orca secret store is unavailable.')
  setSecretStore(store)
  const path = openAiCompatibleSpeechProviderEnvelopeFile().path
  const existing = lstatSync(path, { throwIfNoEntry: false })
  requireSetup(!existing || existing.isFile(), 'Unexpected Voice provider file.')
  if (mode === '--check' && !existing) {
    console.log('Orca is reachable. Host store ready. No existing compatible provider.')
    return
  }
  const provider = {
    baseUrl: 'http://127.0.0.1:' + port + '/v1',
    model: 'codex-dictation',
    apiKey: localKey()
  }
  requireSetup(listenerReady(), 'The local adapter must own the loopback listener.')
  if (existing) {
    requireSetup(isDeepStrictEqual(await readOpenAiCompatibleSpeechProvider(), provider),
      'An existing provider differs. No change made.')
  }
  if (mode === '--configure') {
    if (!existing) await saveOpenAiCompatibleSpeechProvider(provider)
    requireSetup(ready(await catalog()), 'Orca has not recognized the saved provider. Model unchanged.')
    if (!state.enabled || state.selectedModelId !== modelId) {
      await cli.call('speech.dictation.setup', { enabled: true, modelId })
    }
  }
  const final = await catalog()
  requireSetup(final.enabled && final.selectedModelId === modelId && ready(final),
    'Orca has not enabled the local compatible provider.')
  console.log('Orca Voice ready with codex-dictation on this host.')
}

setup().catch(error => {
  console.error(error instanceof SetupError ? error.message :
    'Setup failed. Check the running Orca server, profile and local service.')
  process.exitCode = 1
})
