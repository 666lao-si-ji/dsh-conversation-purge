import test from 'node:test'
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { apply } from '../index.js'

const OWN = 'http://127.0.0.1:2949'
const owner = { principal: { kind: 'owner' } }

async function bridge(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-purge-bridge-'))
  const routes = new Map()
  const disposers = []
  t.after(async () => {
    for (const dispose of disposers.reverse()) { try { dispose() } catch {} }
    await fs.rm(root, { recursive: true, force: true })
  })
  const webServer = {
    getOrigin: () => OWN,
    register({ path: route, handler }) { routes.set(route, handler); return () => routes.delete(route) },
  }
  const ctx = {
    webServer, logger: { warn() {} }, get() { return undefined },
    inject(_deps, callback) { callback(ctx) },
    effect(callback) { const dispose = callback(); if (typeof dispose === 'function') disposers.push(dispose); return dispose },
  }
  const config = {
    dshHome: root, sessionsRoot: path.join(root, 'sessions'), storageRoot: path.join(root, 'storages'),
    attachmentsRoot: path.join(root, 'attachments'), imageCacheRoot: path.join(root, 'images'),
    contextCacheRoot: path.join(root, 'context'), dataDir: path.join(root, 'purge'), spillRoots: [path.join(root, 'spill')],
  }
  apply(ctx, { config })
  await new Promise((resolve) => setImmediate(resolve))
  return { routes, root }
}

async function invoke(route, { method = 'POST', headers = {}, body = '', peer = owner } = {}) {
  const request = Readable.from(body === '' ? [] : [Buffer.from(body)])
  // Reproduce the desktop renderer's real shape by default: no Origin and no
  // Fetch Metadata. Browser-origin cases add those headers explicitly below.
  Object.assign(request, { method, headers: { ...headers } })
  let resolveResult
  const result = new Promise((resolve) => { resolveResult = resolve })
  const response = {
    writeHead(status, responseHeaders) { this.status = status; this.headers = Object.fromEntries(Object.entries(responseHeaders).map(([k, v]) => [k.toLowerCase(), v])) },
    end(payload) { resolveResult({ status: this.status, headers: this.headers || {}, body: payload ? JSON.parse(payload) : undefined }) },
  }
  await route(request, response, peer)
  return result
}

test('installed bridge rejects unauthenticated, cross-site, and foreign-origin destructive requests', async (t) => {
  const { routes } = await bridge(t)
  const handler = routes.get('/dsh-conversation-purge/batch/delete')
  assert.equal(typeof handler, 'function')
  for (const [opts, label] of [
    [{ peer: null }, 'missing principal'],
    [{ peer: { principal: { kind: 'guest' } } }, 'non-owner'],
    [{ headers: { 'sec-fetch-site': 'cross-site' } }, 'cross-site'],
    [{ headers: { origin: 'https://evil.example' } }, 'foreign origin'],
    [{ headers: { origin: 'not a url' } }, 'malformed origin'],
  ]) {
    const result = await invoke(handler, { headers: { 'content-type': 'application/json' }, body: '{"confirm":true}', ...opts })
    assert.equal(result.status, 403, label)
    assert.equal(result.body.ok, false, label)
  }
})

test('desktop requests without Origin reach validation instead of being rejected as 403', async (t) => {
  const { routes } = await bridge(t)
  const handler = routes.get('/dsh-conversation-purge/bin/settings')
  const plain = await invoke(handler, { headers: { 'content-type': 'text/plain' }, body: 'not json' })
  assert.equal(plain.status, 415)
  const sameSite = await invoke(handler, { headers: { 'content-type': 'text/plain', 'sec-fetch-site': 'same-site' }, body: 'not json' })
  assert.equal(sameSite.status, 415)
  const browser = await invoke(handler, { headers: { origin: OWN, 'sec-fetch-site': 'same-origin', 'content-type': 'text/plain' }, body: 'not json' })
  assert.equal(browser.status, 415)
  await new Promise((resolve) => setImmediate(resolve))
})

test('bridge rejects declared oversized JSON before reading the body and sends hardened headers', async (t) => {
  const { routes } = await bridge(t)
  const handler = routes.get('/dsh-conversation-purge/batch/inspect')
  const result = await invoke(handler, { headers: { 'content-type': 'application/json; charset=utf-8', 'content-length': String(64 * 1024 + 1) } })
  assert.equal(result.status, 413)
  assert.equal(result.body.ok, false)
  assert.equal(result.body.code, 'body-too-large')
  assert.deepEqual({
    cache: result.headers['cache-control'], type: result.headers['x-content-type-options'], frame: result.headers['x-frame-options'],
    referrer: result.headers['referrer-policy'], resource: result.headers['cross-origin-resource-policy'],
  }, { cache: 'no-store', type: 'nosniff', frame: 'DENY', referrer: 'no-referrer', resource: 'same-origin' })
})

test('bridge rejects non-JSON and malformed JSON without touching session storage', async (t) => {
  const { routes } = await bridge(t)
  const handler = routes.get('/dsh-conversation-purge/bin/settings')
  const wrongType = await invoke(handler, { headers: { 'content-type': 'text/plain' }, body: 'retentionValue=1' })
  assert.equal(wrongType.status, 415)
  const malformed = await invoke(handler, { headers: { 'content-type': 'application/json' }, body: '{not json' })
  assert.equal(malformed.status, 400)
  assert.equal(malformed.body.code, 'invalid-json')
  await new Promise((resolve) => setImmediate(resolve))
})
