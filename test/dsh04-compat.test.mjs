import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))

test('DSH 0.4 compatibility manifest targets the current desktop host', () => {
  assert.equal(pkg.name, 'dsh-conversation-purge')
  assert.equal(pkg.version, '2.2.0')
  assert.equal(pkg.engines.dsh, '>=0.4.0-rc.2 <0.5.0')
  assert.equal(pkg.engines.node, '>=24.22.3')
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
  assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-api-session-controller'))
  assert.ok(pkg.files.includes('purge.js') && pkg.files.includes('client.js'))
})
