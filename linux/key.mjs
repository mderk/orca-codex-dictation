import { randomBytes } from 'node:crypto'
import { constants, lstatSync, mkdirSync, openSync, closeSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const folder = join(homedir(), '.config/orca-codex-dictation')
const path = join(folder, 'key')
export const port = 18765

export function localKey(initialize = false) {
  if (initialize) mkdirSync(folder, { recursive: true, mode: 0o700 })
  const dir = lstatSync(folder)
  if (!dir.isDirectory() || dir.uid !== process.getuid() || (dir.mode & 0o077)) {
    throw new Error('Unsafe key directory')
  }
  if (initialize) {
    try {
      writeFileSync(path, randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' })
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
    }
  }
  const stat = lstatSync(path)
  if (!stat.isFile() || stat.uid !== process.getuid() || stat.nlink !== 1 || (stat.mode & 0o077)) {
    throw new Error('Unsafe key file')
  }
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    const key = readFileSync(fd, 'utf8')
    if (!/^[0-9a-f]{64}$/.test(key)) throw new Error('Invalid key')
    return key
  } finally {
    closeSync(fd)
  }
}
