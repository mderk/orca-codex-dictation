import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('./Setup.swift', import.meta.url))

// The panel receives only the public address. Clipboard writes happen here so
// the key never appears in the helper's arguments, environment or UI.
export function setupPanel(copy, failed, launch = spawn, visible = () => {}) {
  let child
  let url
  const send = data => child?.stdin.write(JSON.stringify(data) + '\n')
  function show(address, key) {
    url = address
    if (child) {
      send({ url, show: true })
      return
    }
    const proc = launch('/usr/bin/swift', [script], { stdio: ['pipe', 'pipe', 'ignore'] })
    child = proc
    const finish = error => {
      if (child !== proc) return
      child = undefined
      if (error) failed()
    }
    proc.once('error', finish)
    proc.once('exit', code => finish(code !== 0))
    proc.stdin.on('error', () => finish(true))
    const lines = createInterface({ input: proc.stdout })
    lines.on('line', field => {
      if (child !== proc) return
      if (field === 'visible') return visible()
      const value = { url, model: 'codex-dictation', key }[field]
      if (typeof value === 'string') send({ field, copied: copy(value) })
    })
    send({ url, show: true })
  }
  return {
    show,
    update(address) {
      url = address
      send({ url })
    },
    close() {
      const proc = child
      child = undefined
      proc?.stdin.end()
      proc?.kill()
    }
  }
}
