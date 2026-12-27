import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, statSync } from 'node:fs'

const file = path => new URL('../' + path, import.meta.url)
const read = path => readFileSync(file(path), 'utf8')
const manifest = JSON.parse(read('orca-plugin.json'))
const guides = ['README.md', 'README.ru.md']

test('both setup guides match the published commands, settings and grants', () => {
  const port = manifest.contributes.settings.find(setting => setting.key === 'port')
  const owner = new URL(manifest.repository).pathname.split('/')[1]
  const id = owner + '.' + manifest.id
  for (const guide of guides) {
    const text = read(guide)
    for (const term of [
      ...manifest.contributes.commands.map(command => command.title),
      ...manifest.capabilities.map(capability => capability.kind),
      manifest.execution, manifest.repository, manifest.engines.orca.slice(2),
      port.title, port.minimum + '–' + port.maximum, 'http://127.0.0.1:' + port.default + '/v1',
      '`' + manifest.id + '`', 'orca plugin update ' + id, 'orca plugin uninstall ' + id,
      'https://chatgpt.com/backend-api/transcribe'
    ]) assert.ok(text.includes(term), guide + ' missing ' + term)
  }
})

test('repository links resolve and both guides refer to the same external resources', () => {
  const external = []
  for (const doc of [...guides, 'CONTRIBUTING.md', 'CHANGELOG.md']) {
    const urls = []
    for (const match of read(doc).matchAll(/(?:\]\(|src=")([^")]+)[")]/g)) {
      const target = match[1]
      if (target.startsWith('https://')) urls.push(target)
      else assert.ok(statSync(file(target.split('#')[0])).isFile(), doc + ' links to ' + target)
    }
    if (guides.includes(doc)) external.push(urls.sort())
  }
  assert.deepEqual(external[0], external[1])
})

test('release metadata matches the Codex client, changelog, license and artwork', () => {
  assert.ok(read('src/codex.mjs').includes("version: '" + manifest.version + "'"))
  assert.ok(read('CHANGELOG.md').includes('## ' + manifest.version + '\n'))
  assert.ok(read('LICENSE').startsWith(manifest.license + ' License'))
  if (process.env.GITHUB_REF_TYPE === 'tag') {
    assert.equal(process.env.GITHUB_REF_NAME, 'v' + manifest.version)
  }
  for (const image of [manifest.icon, manifest.cover.path, ...manifest.screenshots.map(s => s.path)]) {
    assert.ok(statSync(file(image)).size > 0)
  }
})
