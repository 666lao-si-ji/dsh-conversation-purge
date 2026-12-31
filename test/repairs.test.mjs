import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { createPurgeManager, PurgeError, redactLocalPaths } from '../purge.js'
import { apply, ownerRequest, errorPayload } from '../index.js'

const PROJECT = '--D-ConversationPurge-Repair--'
const OWN = 'http://127.0.0.1:2949'
const DAY_MS = 24 * 60 * 60 * 1000
const HOUR_MS = 60 * 60 * 1000

function digest(character) {
  return character.repeat(64)
}

function imageRef(character) {
  const sha = digest(character)
  return {
    attachmentId: 'sha256:' + sha,
    mediaType: 'image/png',
    bytes: 111,
    width: 10,
    height: 10,
    name: character + '.png',
  }
}

async function exists(target) {
  try { await fs.lstat(target); return true } catch (error) {
    if (error?.code === 'ENOENT') return false
    throw error
  }
}

async function writeFile(target, data) {
  await fs.mkdir(path.dirname(target), { recursive: true })
  await fs.writeFile(target, data)
}

function sessionDir(fixture, id) {
  return path.join(fixture.roots.sessionsRoot, PROJECT, id)
}

function binDirectory(fixture, binId) {
  return path.join(fixture.roots.dataDir, 'bin', binId)
}

function attachmentPath(fixture, ref) {
  const sha = ref.attachmentId.slice('sha256:'.length)
  return path.join(fixture.roots.attachmentsRoot, 'objects', sha.slice(0, 2), sha)
}

async function createFixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-conversation-purge-repair-'))
  t.after(async () => { await fs.rm(root, { recursive: true, force: true }) })
  const roots = {
    dshHome: root,
    sessionsRoot: path.join(root, 'sessions'),
    storageRoot: path.join(root, 'storages'),
    attachmentsRoot: path.join(root, 'attachments', 'v1'),
    imageCacheRoot: path.join(root, 'cache', 'attachments', 'request-images'),
    contextCacheRoot: path.join(root, 'storages', 'dsh-context', 'overview-cache.v3'),
    dataDir: path.join(root, 'plugin-data', 'dsh-conversation-purge'),
    spillRoots: [path.join(root, 'spill')],
  }
  const state = {
    events: new Map(),
    snapshots: new Map(),
    titles: new Map(),
    projectionRecords: new Map(),
    workspaceRecords: new Map([
      ['workspace-1', { path: 'D:\\Example', title: 'Example', sessionIds: [] }],
      ['workspace-2', { path: 'D:\\Example', title: 'Example Two', sessionIds: [] }],
    ]),
    global: { archivedSessionIds: [], pinnedSessionIds: [] },
    live: new Set(),
    running: new Set(),
    activities: new Map(),
    unreadable: new Set(),
    emitted: [],
  }

  async function addSession({ id, title = id, parentSession, events = [], logBytes = 600, projection = true, workspaces = ['workspace-1'] }) {
    const directory = path.join(roots.sessionsRoot, PROJECT, id)
    const logPath = path.join(directory, 'session.v4.jsonl.zstd')
    await writeFile(logPath, Buffer.alloc(logBytes, id.charCodeAt(0)))
    const header = { id, title, cwd: 'D:\\Example', ...(parentSession === undefined ? {} : { parentSession }) }
    state.events.set(id, events)
    state.titles.set(id, title)
    state.snapshots.set(id, { header, location: { kind: 'jsonl', path: logPath }, sizeBytes: logBytes })
    if (projection) {
      const record = { sessions: [{ title }] }
      state.projectionRecords.set(id, record)
      await writeFile(path.join(roots.storageRoot, 'session_projcache', 'sessions', id + '.json'), JSON.stringify(record))
    }
    for (const workspaceId of workspaces) {
      const record = state.workspaceRecords.get(workspaceId)
      if (record !== undefined) record.sessionIds.push(id)
    }
    const spillDir = path.join(roots.spillRoots[0], 'session-' + createHash('sha256').update(id).digest('hex').slice(0, 12))
    await writeFile(path.join(spillDir, 'large-tool-output.txt'), Buffer.alloc(321, 97))
  }

  const workspaces = [...state.workspaceRecords.keys()].map((workspaceId) => ({
    id: workspaceId,
    get path() { return state.workspaceRecords.get(workspaceId).path },
    get title() { return state.workspaceRecords.get(workspaceId).title },
    get sessionIds() { return [...state.workspaceRecords.get(workspaceId).sessionIds] },
    async detachSession(id) {
      const record = state.workspaceRecords.get(workspaceId)
      record.sessionIds = record.sessionIds.filter((entry) => entry !== id)
    },
    async attachSession(id) {
      const record = state.workspaceRecords.get(workspaceId)
      if (!record.sessionIds.includes(id)) record.sessionIds.push(id)
    },
  }))

  const services = {
    sessionPersistence: {
      async list() {
        const snapshots = []
        for (const [, snapshot] of state.snapshots) {
          if (await exists(snapshot.location.path)) snapshots.push(snapshot)
        }
        return snapshots
      },
      async open(id) {
        if (state.unreadable.has(id)) throw new Error('unreadable ' + id)
        if (!state.events.has(id)) throw new Error('missing events ' + id)
        return {
          id,
          header: state.snapshots.get(id)?.header,
          async read() { return { events: state.events.get(id) ?? [] } },
          async close() {},
        }
      },
    },
    sessions: { get: (id) => (state.live.has(id) ? { id } : undefined) },
    agents: { get: (id) => (state.running.has(id) ? { id, status: 'running' } : undefined) },
    attachments: {
      imageHostPath(ref) {
        const sha = ref.attachmentId.slice('sha256:'.length)
        return path.join(roots.attachmentsRoot, 'objects', sha.slice(0, 2), sha)
      },
      fileHostPath(ref) {
        const sha = ref.attachmentId.slice('sha256:'.length)
        return path.join(roots.attachmentsRoot, 'files', sha.slice(0, 2), sha, ref.name)
      },
    },
    storageDomain: {
      get(name) {
        if (name === 'session_projcache') {
          return {
            table(tableName) {
              assert.equal(tableName, 'sessions')
              return {
                get: (id) => state.projectionRecords.get(id),
                async put(id, record) {
                  state.projectionRecords.set(id, record)
                  await writeFile(path.join(roots.storageRoot, 'session_projcache', 'sessions', id + '.json'), JSON.stringify({ version: 7, record }))
                  return record
                },
                async delete(id) {
                  if (!state.projectionRecords.has(id)) return false
                  state.projectionRecords.delete(id)
                  await fs.rm(path.join(roots.storageRoot, 'session_projcache', 'sessions', id + '.json'), { force: true })
                  return true
                },
              }
            },
          }
        }
        if (name === 'workspace') {
          return {
            global: {
              get: () => state.global,
              async set(value) { state.global = value },
            },
            table(tableName) {
              assert.equal(tableName, 'workspaces')
              return { entries: () => state.workspaceRecords.entries() }
            },
          }
        }
        return undefined
      },
    },
    workspaceRegistry: {
      list: () => workspaces,
      async unarchiveSession(id) {
        state.global = { ...state.global, archivedSessionIds: state.global.archivedSessionIds.filter((entry) => entry !== id) }
      },
      async unpinSession(id) {
        state.global = { ...state.global, pinnedSessionIds: state.global.pinnedSessionIds.filter((entry) => entry !== id) }
      },
      async archiveSession(id) {
        state.global = {
          ...state.global,
          archivedSessionIds: [...new Set([...state.global.archivedSessionIds, id])],
          pinnedSessionIds: state.global.pinnedSessionIds.filter((entry) => entry !== id),
        }
      },
      async pinSession(id) {
        state.global = {
          ...state.global,
          pinnedSessionIds: [id, ...state.global.pinnedSessionIds.filter((entry) => entry !== id)],
        }
      },
    },
    spillStore: { root: roots.spillRoots[0] },
    sessionQuery: {
      async readTitleSnapshots(ids) {
        return ids.map((id) => ({
          sessionId: id,
          status: 'fulfilled',
          value: { title: { title: state.titles.get(id) ?? id } },
        }))
      },
    },
    emit(event, id) { state.emitted.push([event, id]) },
  }

  const ctx = {
    get: (name) => services[name],
    emit: services.emit,
    async waterfall(event, payload, fallback) {
      if (event === 'workspace/session-activity') return state.activities.get(payload?.sessionId) ?? fallback()
      return fallback()
    },
  }

  async function addAttachment(ref, bytes) {
    const sha = ref.attachmentId.slice('sha256:'.length)
    await writeFile(path.join(roots.attachmentsRoot, 'objects', sha.slice(0, 2), sha), bytes)
  }

  return { root, roots, state, ctx, services, addSession, addAttachment, workspaces }
}

function makeManager(fixture, options = {}) {
  return createPurgeManager(fixture.ctx, { roots: fixture.roots, ...options })
}

async function createBridge(t, fixture, getOrigin = () => OWN) {
  const routes = new Map()
  const disposers = []
  const webServer = {
    getOrigin,
    register({ path: route, handler }) { routes.set(route, handler); return () => routes.delete(route) },
  }
  const bridgeCtx = {
    get: (name) => (name === 'webServer' ? webServer : fixture.services[name]),
    emit: fixture.services.emit,
    waterfall: fixture.ctx.waterfall,
    inject(_deps, callback) { callback(bridgeCtx) },
    effect(callback) { const dispose = callback(); if (typeof dispose === 'function') disposers.push(dispose); return dispose },
    logger: { warn() {} },
    webServer,
  }
  t.after(() => { for (const dispose of disposers.reverse()) { try { dispose() } catch {} } })
  const config = {
    dshHome: fixture.root,
    sessionsRoot: fixture.roots.sessionsRoot,
    storageRoot: fixture.roots.storageRoot,
    attachmentsRoot: fixture.roots.attachmentsRoot,
    imageCacheRoot: fixture.roots.imageCacheRoot,
    contextCacheRoot: fixture.roots.contextCacheRoot,
    dataDir: fixture.roots.dataDir,
    spillRoots: fixture.roots.spillRoots,
  }
  apply(bridgeCtx, { config })
  await new Promise((resolve) => setImmediate(resolve))
  return { routes }
}

async function invoke(route, { method = 'POST', headers = {}, body = '', peer = { principal: { kind: 'owner' } }, url } = {}) {
  const request = Readable.from(body === '' ? [] : [Buffer.from(body)])
  Object.assign(request, { method, headers: { ...headers }, url })
  let resolveResult
  const result = new Promise((resolve) => { resolveResult = resolve })
  const response = {
    writeHead(status, responseHeaders) {
      this.status = status
      this.headers = Object.fromEntries(Object.entries(responseHeaders).map(([k, v]) => [k.toLowerCase(), v]))
    },
    end(payload) { resolveResult({ status: this.status, headers: this.headers || {}, body: payload ? JSON.parse(payload) : undefined }) },
  }
  await route(request, response, peer)
  return result
}

test('P1 damaged bin manifest is quarantined, visible, never auto-deleted and does not block healthy entries', async (t) => {
  const fixture = await createFixture(t)
  const manager = makeManager(fixture)
  const aId = 'session-damaged-a'
  const cId = 'session-healthy-c'
  const dId = 'session-healthy-d'
  const eId = 'session-healthy-e'
  const refA = imageRef('a')
  const refC = imageRef('c')
  const refE = imageRef('e')
  await fixture.addSession({ id: aId, title: 'Damaged A', events: [{ attachment: refA }] })
  await fixture.addAttachment(refA, Buffer.alloc(1000, 1))
  const binA = await manager.deleteToBin(aId, false)
  assert.equal(binA.complete, true, JSON.stringify(binA.warnings))
  const binId = binA.binIds[0]
  const manifestPath = path.join(binDirectory(fixture, binId), 'item.json')
  const originalManifest = await fs.readFile(manifestPath, 'utf8')
  const corruptText = '{broken manifest'
  await fs.writeFile(manifestPath, corruptText)

  await fixture.addSession({ id: cId, title: 'Healthy C', events: [{ attachment: refC }] })
  await fixture.addAttachment(refC, Buffer.alloc(1200, 2))

  const listing = await manager.listBin()
  assert.equal(listing.items.length, 0)
  assert.equal(listing.damaged.length, 1)
  const damaged = listing.damaged[0]
  assert.equal(damaged.id, binId)
  assert.equal(damaged.damaged, true)
  assert.equal(damaged.code, 'bin-item-damaged')
  assert.equal(damaged.reason, 'manifest-invalid-json')
  assert.ok(damaged.sizeBytes > 0)
  assert.equal(JSON.stringify(listing).includes(fixture.root), false)
  assert.equal(await fs.readFile(manifestPath, 'utf8'), corruptText)
  assert.equal(await exists(path.join(binDirectory(fixture, binId), 'payload', aId)), true)

  await assert.rejects(() => manager.restoreBin(binId), (error) => {
    assert.ok(error instanceof PurgeError)
    assert.equal(error.code, 'bin-item-damaged')
    assert.equal(error.status, 409)
    assert.equal(error.message.includes(fixture.root), false)
    return true
  })
  await assert.rejects(() => manager.purgeBin(binId), (error) => error instanceof PurgeError && error.code === 'bin-item-damaged')

  const far = await manager.listBin(Date.now() + 4000 * DAY_MS)
  assert.equal(far.damaged.length, 1)
  assert.equal(far.damagedSkipped, 1)
  assert.equal(await fs.readFile(manifestPath, 'utf8'), corruptText)
  assert.equal(await exists(path.join(binDirectory(fixture, binId), 'payload', aId)), true)

  const binC = await manager.deleteToBin(cId, false)
  assert.equal(binC.complete, true, JSON.stringify(binC.warnings))
  const afterC = await manager.listBin()
  assert.equal(afterC.damaged.length, 1)
  assert.equal(afterC.items.length, 1)
  assert.equal(afterC.items[0].sessionId, cId)

  await fixture.addSession({ id: dId, title: 'Healthy D', events: [] })
  const binD = await manager.deleteToBin(dId, false)
  assert.equal(binD.complete, true, JSON.stringify(binD.warnings))
  const purgeD = await manager.purgeBin(binD.binIds[0])
  assert.equal(purgeD.complete, true, JSON.stringify(purgeD.warnings))
  assert.equal((await manager.listBin()).damaged.length, 1)

  await fixture.addSession({ id: eId, title: 'Healthy E', events: [{ attachment: refE }] })
  await fixture.addAttachment(refE, Buffer.alloc(1400, 3))
  const permE = await manager.deleteBatch([eId], false, 'permanent')
  assert.equal(permE.complete, false)
  const keepWarning = permE.warnings.find((warning) => warning.code === 'bin-item-damaged')
  assert.ok(keepWarning)
  assert.equal(keepWarning.step, 'bin-state')
  assert.equal(await exists(sessionDir(fixture, eId)), false)
  assert.equal(await exists(attachmentPath(fixture, refE)), true)
  const pendingPath = path.join(fixture.roots.dataDir, 'pending.json')
  let pending = JSON.parse(await fs.readFile(pendingPath, 'utf8'))
  assert.equal(pending.entries.length, 1)
  assert.deepEqual(pending.entries[0].ids, [eId])
  assert.equal(pending.entries[0].attempts, 1)

  await fs.writeFile(manifestPath, originalManifest)
  const retry = await manager.retryPending({ force: true })
  assert.equal(retry.cleaned, 1)
  assert.equal(retry.remaining, 0)
  assert.equal(await exists(attachmentPath(fixture, refE)), false)
  assert.equal(await exists(attachmentPath(fixture, refA)), true)
  assert.equal(await exists(pendingPath), false)
  const repaired = await manager.listBin()
  assert.equal(repaired.damaged.length, 0)
  assert.equal(repaired.items.length, 2)
})

test('P2 damaged pending journal is quarantined byte-for-byte and invalid schemas are never silently dropped', async (t) => {
  const fixture = await createFixture(t)
  const manager = makeManager(fixture)
  const aId = 'session-journal-a'
  await fixture.addSession({ id: aId, title: 'Journal A', events: [] })
  const pendingPath = path.join(fixture.roots.dataDir, 'pending.json')
  const corruptText = '{"version":1,"entries":[{"id":"old"}'
  await writeFile(pendingPath, corruptText)

  const result = await manager.deleteBatch([aId], false, 'permanent')
  assert.equal(result.complete, true, JSON.stringify(result.warnings))
  const warning = result.warnings.find((entry) => entry.code === 'journal-quarantined')
  assert.ok(warning)
  assert.match(warning.quarantineId, /^pending\.corrupt-/)
  const quarantinePath = path.join(fixture.roots.dataDir, 'quarantine', warning.quarantineId)
  assert.equal(await fs.readFile(quarantinePath, 'utf8'), corruptText)
  assert.equal(await exists(pendingPath), false)
  assert.equal(warning.message.includes(fixture.root), false)

  const invalidSchema = JSON.stringify({ version: 1, entries: [{ id: 'broken-entry', ids: 'not-an-array' }] })
  await writeFile(pendingPath, invalidSchema)
  const second = await manager.retryPending()
  assert.equal(second.entries, 0)
  assert.equal(second.cleaned, 0)
  const secondWarning = second.warnings?.find((entry) => entry.code === 'journal-quarantined')
  assert.ok(secondWarning)
  assert.equal(await fs.readFile(path.join(fixture.roots.dataDir, 'quarantine', secondWarning.quarantineId), 'utf8'), invalidSchema)
  assert.equal(await exists(pendingPath), false)
})

test('P2 unbackupable journal refuses permanent writeback while healthy bin moves still work', async (t) => {
  const fixture = await createFixture(t)
  const manager = makeManager(fixture)
  const aId = 'session-journal-blocked'
  await fixture.addSession({ id: aId, title: 'Blocked', events: [] })
  const pendingPath = path.join(fixture.roots.dataDir, 'pending.json')
  const corruptText = '{corrupt'
  await writeFile(pendingPath, corruptText)
  await writeFile(path.join(fixture.roots.dataDir, 'quarantine'), 'not a directory')

  await assert.rejects(() => manager.deleteBatch([aId], false, 'permanent'), (error) => {
    assert.ok(error instanceof PurgeError)
    assert.equal(error.code, 'journal-unreadable')
    assert.equal(error.message.includes(fixture.root), false)
    return true
  })
  assert.equal(await fs.readFile(pendingPath, 'utf8'), corruptText)
  assert.equal(await exists(sessionDir(fixture, aId)), true)

  const retry = await manager.retryPending()
  assert.equal(retry.journalError?.code, 'journal-unreadable')
  assert.equal(await fs.readFile(pendingPath, 'utf8'), corruptText)

  const binned = await manager.deleteToBin(aId, false)
  assert.equal(binned.complete, true, JSON.stringify(binned.warnings))
  assert.ok(binned.warnings.some((warning) => warning.code === 'journal-unreadable'))
  assert.equal(await fs.readFile(pendingPath, 'utf8'), corruptText)
})

test('P2 damaged retention settings are backed up, conservatively retained and never silently reset to 7 days', async (t) => {
  const fixture = await createFixture(t)
  const manager = makeManager(fixture)
  const aId = 'session-settings-a'
  await fixture.addSession({ id: aId, title: 'Settings', events: [] })
  const settingsPath = path.join(fixture.roots.dataDir, 'settings.json')
  const corrupt = '{"version":1,"value":0,"unit":"days"}'
  await writeFile(settingsPath, corrupt)

  const degraded = await manager.getSettings()
  assert.equal(degraded.degraded, true)
  assert.equal(degraded.value, 3650)
  assert.equal(degraded.unit, 'days')
  assert.equal(degraded.retentionMs, 3650 * DAY_MS)
  assert.equal(degraded.warning.code, 'settings-quarantined')
  assert.equal(degraded.warning.quarantineId.includes(fixture.root), false)
  const backup = path.join(fixture.roots.dataDir, 'quarantine', degraded.warning.quarantineId)
  assert.equal(await fs.readFile(backup, 'utf8'), corrupt)
  assert.equal(await fs.readFile(settingsPath, 'utf8'), corrupt)

  const listing = await manager.listBin()
  assert.equal(listing.settings.degraded, true)
  assert.ok(listing.warnings.some((warning) => warning.code === 'settings-quarantined'))

  const binned = await manager.deleteToBin(aId, false)
  assert.equal(binned.complete, true, JSON.stringify(binned.warnings))
  assert.equal(binned.items[0].expiresAt - binned.items[0].deletedAt, 3650 * DAY_MS)
  assert.equal(binned.retention.degraded, true)

  await manager.getSettings()
  const quarantined = await fs.readdir(path.join(fixture.roots.dataDir, 'quarantine'))
  assert.equal(quarantined.length, 1)

  const updated = await manager.updateSettings({ retentionValue: 30, retentionUnit: 'days' })
  assert.equal(updated.retentionMs, 30 * DAY_MS)
  assert.equal(updated.degraded, undefined)
  assert.equal(await fs.readFile(backup, 'utf8'), corrupt)
  const fresh = await manager.getSettings()
  assert.equal(fresh.value, 30)
  assert.equal(fresh.degraded, undefined)
  assert.equal(JSON.parse(await fs.readFile(settingsPath, 'utf8')).value, 30)
})

test('P2 damaged settings that cannot be backed up refuse overwrite and keep conservative retention', async (t) => {
  const fixture = await createFixture(t)
  const manager = makeManager(fixture)
  const settingsPath = path.join(fixture.roots.dataDir, 'settings.json')
  const corrupt = '{"version":1,"value":0,"unit":"days"}'
  await writeFile(settingsPath, corrupt)
  await writeFile(path.join(fixture.roots.dataDir, 'quarantine'), 'not a directory')

  const degraded = await manager.getSettings()
  assert.equal(degraded.degraded, true)
  assert.equal(degraded.retentionMs, 3650 * DAY_MS)
  assert.equal(degraded.warning.code, 'settings-backup-failed')
  await assert.rejects(() => manager.updateSettings({ retentionValue: 1, retentionUnit: 'days' }), (error) => {
    assert.ok(error instanceof PurgeError)
    assert.equal(error.code, 'settings-unreadable')
    assert.equal(error.message.includes(fixture.root), false)
    return true
  })
  assert.equal(await fs.readFile(settingsPath, 'utf8'), corrupt)
})

test('P3 reconcile removes only this plugin restore temp leftovers and normal restore still works', async (t) => {
  const fixture = await createFixture(t)
  const manager = makeManager(fixture)
  const aId = 'session-restore-temp-a'
  await fixture.addSession({ id: aId, title: 'Restore temp', events: [] })
  const binned = await manager.deleteToBin(aId, false)
  assert.equal(binned.complete, true, JSON.stringify(binned.warnings))

  const uuid = '12345678-1234-4234-8234-1234567890ab'
  const projectDir = path.join(fixture.roots.sessionsRoot, PROJECT)
  const orphanValid = path.join(projectDir, '.restore-session-orphan-1-' + uuid)
  const orphanTop = path.join(fixture.roots.sessionsRoot, '.restore-session-orphan-2-' + uuid)
  const foreign = path.join(projectDir, '.restore-not-ours')
  const malformed = path.join(projectDir, '.restore-session-orphan-3-not-a-uuid')
  const foreignRestore = path.join(projectDir, '.restore-' + uuid)
  for (const directory of [orphanValid, orphanTop, foreign, malformed, foreignRestore]) {
    await writeFile(path.join(directory, 'junk.txt'), 'x')
  }

  await manager.listBin()
  assert.equal(await exists(orphanValid), false)
  assert.equal(await exists(orphanTop), false)
  assert.equal(await exists(foreign), true)
  assert.equal(await exists(malformed), true)
  assert.equal(await exists(foreignRestore), true)

  const restored = await manager.restoreBin(binned.binIds[0])
  assert.equal(restored.ok, true)
  assert.deepEqual(restored.warnings, [])
  assert.equal(await exists(path.join(sessionDir(fixture, aId), 'session.v4.jsonl.zstd')), true)
  const leftovers = (await fs.readdir(projectDir)).filter((name) => name.startsWith('.restore-'))
  assert.deepEqual(leftovers.sort(), ['.restore-' + uuid, '.restore-not-ours', '.restore-session-orphan-3-not-a-uuid'].sort())
})

test('P4 maintenance retries pending permanent deletions with bounded backoff and never overlaps', async (t) => {
  const fixture = await createFixture(t)
  const aId = 'session-maintenance-a'
  await fixture.addSession({ id: aId, title: 'Maintenance', events: [] })
  const calls = []
  let active = 0
  let maxActive = 0
  let fail = true
  const manager = makeManager(fixture, {
    onSessionsForgotten: async (ids) => {
      active += 1
      maxActive = Math.max(maxActive, active)
      calls.push([...ids])
      await new Promise((resolve) => setTimeout(resolve, 15))
      active -= 1
      if (fail) throw new Error('memory ledger busy at ' + path.join(fixture.root, 'ledger.sqlite'))
    },
  })
  const pendingPath = path.join(fixture.roots.dataDir, 'pending.json')
  const first = await manager.deleteBatch([aId], false, 'permanent')
  assert.equal(first.complete, false)
  const hookWarning = first.warnings.find((warning) => warning.step === 'forget-session-hook' && warning.code === 'hook-failed')
  assert.ok(hookWarning)
  assert.equal(hookWarning.message.includes(fixture.root), false)
  assert.equal(calls.length, 1)
  assert.deepEqual(calls[0], [aId])
  assert.equal(await exists(sessionDir(fixture, aId)), false)

  let pending = JSON.parse(await fs.readFile(pendingPath, 'utf8'))
  assert.equal(pending.entries.length, 1)
  assert.equal(pending.entries[0].attempts, 1)
  assert.ok(pending.entries[0].nextAttemptAt > pending.entries[0].lastAttemptAt)

  const early = await manager.maintenance(pending.entries[0].lastAttemptAt)
  assert.equal(early.pending.cleaned, 0)
  assert.ok(early.pending.deferred >= 1)
  assert.equal(calls.length, 1)

  const now = pending.entries[0].nextAttemptAt
  const [r1, r2] = await Promise.all([manager.maintenance(now), manager.maintenance(now)])
  assert.equal(maxActive, 1)
  assert.equal(calls.length, 2)
  assert.equal((r1.pending.cleaned ?? 0) + (r2.pending.cleaned ?? 0), 0)
  pending = JSON.parse(await fs.readFile(pendingPath, 'utf8'))
  assert.equal(pending.entries[0].attempts, 2)

  while (true) {
    pending = JSON.parse(await fs.readFile(pendingPath, 'utf8'))
    const entry = pending.entries[0]
    if (entry.attempts >= 8) break
    await manager.maintenance(entry.nextAttemptAt)
  }
  pending = JSON.parse(await fs.readFile(pendingPath, 'utf8'))
  assert.equal(pending.entries[0].attempts, 8)
  const callCount = calls.length
  assert.equal(callCount, 8)

  const exhausted = await manager.maintenance(now + 365 * DAY_MS)
  assert.equal(exhausted.pending.cleaned, 0)
  assert.ok(exhausted.pending.deferred >= 1)
  assert.ok(exhausted.pending.exhausted >= 1)
  assert.equal(calls.length, callCount)
  assert.equal(JSON.parse(await fs.readFile(pendingPath, 'utf8')).entries[0].attempts, 8)

  fail = false
  const manual = await manager.retryPending({ force: true })
  assert.equal(manual.cleaned, 1)
  assert.equal(manual.remaining, 0)
  assert.equal(calls.length, callCount + 1)
  assert.equal(await exists(pendingPath), false)

  const bId = 'session-maintenance-expired'
  await fixture.addSession({ id: bId, title: 'Expired bin', events: [] })
  await manager.updateSettings({ retentionValue: 1, retentionUnit: 'hours' })
  const binned = await manager.deleteToBin(bId, false)
  const later = binned.items[0].expiresAt + 1
  const maintenance = await manager.maintenance(later)
  assert.equal(maintenance.expired.purged, 1)
  assert.equal(calls.length, callCount + 2)

  const indexSource = await fs.readFile(new URL('../index.js', import.meta.url), 'utf8')
  assert.match(indexSource, /manager\.maintenance\(\)/)
  assert.match(indexSource, /setInterval\(runMaintenance, AUTO_PURGE_INTERVAL_MS\)/)
  assert.doesNotMatch(indexSource, /setInterval\(runScheduledCleanup/)
})

test('P5 legacy single-item manager APIs preserve child sessions by default (includeDescendants=false)', async (t) => {
  const fixture = await createFixture(t)
  const manager = makeManager(fixture)
  const parent = 'session-legacy-parent'
  const child = 'session-legacy-child'
  await fixture.addSession({ id: parent, title: 'Parent' })
  await fixture.addSession({ id: child, title: 'Child', parentSession: parent })

  const plan = await manager.inspect(parent)
  assert.equal(plan.includeDescendants, false)
  assert.equal(plan.selectedCount, 1)
  assert.equal(plan.descendants.length, 1)
  assert.equal((await manager.inspect(parent, true)).selectedCount, 2)

  const deleted = await manager.delete(parent)
  assert.equal(deleted.complete, true, JSON.stringify(deleted.warnings))
  assert.deepEqual(deleted.deletedIds, [parent])
  assert.equal(await exists(sessionDir(fixture, parent)), false)
  assert.equal(await exists(sessionDir(fixture, child)), true)

  const parent2 = 'session-legacy-parent-2'
  const child2 = 'session-legacy-child-2'
  await fixture.addSession({ id: parent2, title: 'Parent Two' })
  await fixture.addSession({ id: child2, title: 'Child Two', parentSession: parent2 })
  const binned = await manager.deleteToBin(parent2)
  assert.equal(binned.complete, true, JSON.stringify(binned.warnings))
  assert.deepEqual(binned.deletedIds, [parent2])
  assert.equal(binned.items.length, 1)
  assert.equal(await exists(sessionDir(fixture, child2)), true)
})

test('P5 legacy HTTP routes preserve descendants only when explicitly requested', async (t) => {
  const fixture = await createFixture(t)
  const parent = 'session-http-parent'
  const child = 'session-http-child'
  await fixture.addSession({ id: parent, title: 'HTTP Parent' })
  await fixture.addSession({ id: child, title: 'HTTP Child', parentSession: parent })
  const { routes } = await createBridge(t, fixture)
  const inspectRoute = routes.get('/dsh-conversation-purge/inspect')
  assert.equal(typeof inspectRoute, 'function')

  const defaultInspect = await invoke(inspectRoute, { method: 'GET', url: '/dsh-conversation-purge/inspect?sessionId=' + parent })
  assert.equal(defaultInspect.status, 200)
  assert.equal(defaultInspect.body.includeDescendants, false)
  assert.equal(defaultInspect.body.selectedCount, 1)
  assert.equal(defaultInspect.body.descendants.length, 1)

  const explicitInspect = await invoke(inspectRoute, { method: 'GET', url: '/dsh-conversation-purge/inspect?sessionId=' + parent + '&includeDescendants=1' })
  assert.equal(explicitInspect.status, 200)
  assert.equal(explicitInspect.body.includeDescendants, true)
  assert.equal(explicitInspect.body.selectedCount, 2)

  const deleteRoute = routes.get('/dsh-conversation-purge/delete')
  const deleted = await invoke(deleteRoute, {
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sessionId: parent, confirm: true }),
  })
  assert.equal(deleted.status, 200)
  assert.equal(deleted.body.complete, true, JSON.stringify(deleted.body.warnings))
  assert.deepEqual(deleted.body.deletedIds, [parent])
  assert.equal(await exists(sessionDir(fixture, parent)), false)
  assert.equal(await exists(sessionDir(fixture, child)), true)
})

test('P6 requests carrying Origin fail closed when the host publishes no origin', () => {
  const owner = { principal: { kind: 'owner' } }
  const request = (headers = {}) => ({ headers })
  const hosts = [
    { webServer: { getOrigin: () => '' } },
    { webServer: { getOrigin: () => undefined } },
    { webServer: {} },
    {},
    { webServer: { getOrigin: () => { throw new Error('unavailable') } } },
  ]
  for (const host of hosts) {
    assert.equal(ownerRequest(host, request({ origin: OWN }), owner), false)
    assert.equal(ownerRequest(host, request({ origin: 'https://evil.example' }), owner), false)
    assert.equal(ownerRequest(host, request(), owner), true)
    assert.equal(ownerRequest(host, request({ 'sec-fetch-site': 'none' }), owner), true)
  }
  const known = { webServer: { getOrigin: () => OWN } }
  assert.equal(ownerRequest(known, request({ origin: OWN }), owner), true)
  assert.equal(ownerRequest(known, request({ origin: 'http://127.0.0.1:2950' }), owner), false)
})

test('P7 local absolute paths are redacted from errors, plans and responses while codes survive', async (t) => {
  const secret = path.join(os.tmpdir(), 'dsh-purge-secret-root')
  const samples = [
    "open '" + path.join(secret, 'dir with space', 'file.json') + "'",
    'stat ' + path.join(secret, 'plain.txt'),
    'boom at ' + path.join(secret, 'dir with space', 'plain.txt') + ' while cleaning',
    'boom at /home/user/secret dir/plain.txt while cleaning',
    'open "' + secret.replace(/\\/g, '/') + '/forward.txt"',
    'open \\\\fileserver\\share\\secret\\x',
    'copy /home/user/secret/file.txt failed',
    'open file:///home/user/secret/file.txt failed',
  ]
  for (const sample of samples) {
    const output = redactLocalPaths(sample)
    assert.equal(output.includes('secret-root'), false, output)
    assert.equal(output.includes('fileserver'), false, output)
    assert.equal(output.includes('/home/user'), false, output)
    assert.ok(output.includes('<path>'), output)
  }
  assert.equal(redactLocalPaths('Retention must be a positive whole number'), 'Retention must be a positive whole number')

  const error = new PurgeError(500, 'restore-copy-failed', "Could not copy '" + path.join(secret, 'a b', 'x') + "' to " + path.join(secret, 'c'))
  assert.equal(error.code, 'restore-copy-failed')
  assert.equal(error.message.includes('secret-root'), false)
  assert.ok(error.message.includes('<path>'))
  const payload = errorPayload(error)
  assert.equal(payload.code, 'restore-copy-failed')
  assert.equal(payload.message.includes('secret-root'), false)
  const generic = errorPayload(new Error('EACCES at ' + path.join(secret, 'x')))
  assert.equal(generic.code, 'internal-error')
  assert.equal(JSON.stringify(generic).includes('secret-root'), false)

  const fixture = await createFixture(t)
  const id = 'session-redact-a'
  const ref = imageRef('a')
  await fixture.addSession({ id, title: 'Redact', events: [{ attachment: ref }] })
  fixture.services.attachments.imageHostPath = () => { throw new Error('boom at ' + path.join(fixture.root, 'secret', 'object')) }
  const manager = makeManager(fixture)
  const plan = await manager.inspect(id)
  const issue = plan.issues.find((entry) => entry.code === 'attachment-path-unavailable')
  assert.ok(issue)
  assert.equal(issue.reason.includes(fixture.root), false)
  assert.ok(issue.reason.includes('boom at'))
  await assert.rejects(() => manager.delete(id), (err) => {
    assert.ok(err instanceof PurgeError)
    assert.equal(err.code, 'attachment-scan-failed')
    assert.equal(JSON.stringify(err.details).includes(fixture.root), false)
    return true
  })

  const { routes } = await createBridge(t, fixture)
  const inspectRoute = routes.get('/dsh-conversation-purge/inspect')
  const response = await invoke(inspectRoute, { method: 'GET', url: '/dsh-conversation-purge/inspect?sessionId=' + id })
  assert.equal(response.status, 200)
  assert.equal(JSON.stringify(response.body).includes(fixture.root), false)
  const deleteRoute = routes.get('/dsh-conversation-purge/delete')
  const failure = await invoke(deleteRoute, {
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sessionId: id, confirm: true }),
  })
  assert.equal(failure.status, 409)
  assert.equal(failure.body.code, 'attachment-scan-failed')
  assert.equal(JSON.stringify(failure.body).includes(fixture.root), false)
})

test('P8 restore reattaches every workspace and restores archived and pinned together', async (t) => {
  const fixture = await createFixture(t)
  const manager = makeManager(fixture)
  const id = 'session-multi-workspace'
  await fixture.addSession({ id, title: 'Multi workspace', workspaces: ['workspace-1', 'workspace-2'] })
  fixture.state.global.archivedSessionIds.push(id)
  fixture.state.global.pinnedSessionIds.push(id)
  const binned = await manager.deleteToBin(id, false)
  assert.equal(binned.complete, true, JSON.stringify(binned.warnings))
  for (const workspaceId of ['workspace-1', 'workspace-2']) {
    assert.equal(fixture.state.workspaceRecords.get(workspaceId).sessionIds.includes(id), false)
  }
  assert.deepEqual(fixture.state.global.archivedSessionIds, [])
  assert.deepEqual(fixture.state.global.pinnedSessionIds, [])

  const restored = await manager.restoreBin(binned.binIds[0])
  assert.equal(restored.ok, true)
  assert.deepEqual(restored.warnings, [], JSON.stringify(restored.warnings))
  for (const workspaceId of ['workspace-1', 'workspace-2']) {
    assert.equal(fixture.state.workspaceRecords.get(workspaceId).sessionIds.includes(id), true, workspaceId)
  }
  assert.equal(fixture.state.global.archivedSessionIds.includes(id), true)
  assert.equal(fixture.state.global.pinnedSessionIds.includes(id), true)
})

test('R4 forget hook receives exact permanently deleted ids and is skipped for bin moves and restores', async (t) => {
  const fixture = await createFixture(t)
  const calls = []
  const manager = makeManager(fixture, { onSessionsForgotten: async (ids) => { calls.push([...ids]) } })
  const parent = 'session-hook-parent'
  const child = 'session-hook-child'
  const other = 'session-hook-other'
  await fixture.addSession({ id: parent, title: 'Hook parent' })
  await fixture.addSession({ id: child, title: 'Hook child', parentSession: parent })
  await fixture.addSession({ id: other, title: 'Hook other' })

  const perm = await manager.deleteBatch([parent], true, 'permanent')
  assert.equal(perm.complete, true, JSON.stringify(perm.warnings))
  assert.deepEqual(perm.deletedIds, [parent, child])
  assert.deepEqual(calls, [[parent, child]])

  const binned = await manager.deleteToBin(other, false)
  assert.equal(binned.complete, true, JSON.stringify(binned.warnings))
  assert.equal(calls.length, 1)
  await manager.restoreBin(binned.binIds[0])
  assert.equal(calls.length, 1)

  const binnedAgain = await manager.deleteToBin(other, false)
  const purged = await manager.purgeBin(binnedAgain.binIds[0])
  assert.equal(purged.complete, true, JSON.stringify(purged.warnings))
  assert.deepEqual(calls[1], [other])

  await manager.updateSettings({ retentionValue: 1, retentionUnit: 'hours' })
  const expiring = 'session-hook-expiring'
  await fixture.addSession({ id: expiring, title: 'Hook expiring' })
  const expiringBin = await manager.deleteToBin(expiring, false)
  const listed = await manager.listBin(expiringBin.items[0].expiresAt + 1)
  assert.equal(listed.expiredPurged, 1)
  assert.deepEqual(calls[2], [expiring])
  assert.equal(calls.length, 3)
})

test('R4 forgetSessionHook module path from plugin config is loaded and receives ids', async (t) => {
  const fixture = await createFixture(t)
  const logPath = path.join(fixture.root, 'fake-memory-hook.log')
  const hookPath = path.join(fixture.root, 'fake-memory-hook.mjs')
  const hookSource = "import { appendFileSync } from 'node:fs'\nexport default async function forgetSessions(ids) { appendFileSync(" + JSON.stringify(logPath) + ", JSON.stringify(ids) + String.fromCharCode(10)) }\n"
  await writeFile(hookPath, hookSource)
  const manager = createPurgeManager(fixture.ctx, { roots: fixture.roots, config: { forgetSessionHook: hookPath } })
  const a = 'session-module-hook-a'
  const b = 'session-module-hook-b'
  await fixture.addSession({ id: a, title: 'Module A' })
  await fixture.addSession({ id: b, title: 'Module B' })
  const result = await manager.deleteBatch([a, b], false, 'permanent')
  assert.equal(result.complete, true, JSON.stringify(result.warnings))
  const lines = (await fs.readFile(logPath, 'utf8')).trim().split('\n')
  assert.equal(lines.length, 1)
  assert.deepEqual(JSON.parse(lines[0]), [a, b])
})

test('R4 purgeBin surfaces hook failure, keeps the bin entry retryable and finishes after the hook recovers', async (t) => {
  const fixture = await createFixture(t)
  let fail = true
  const calls = []
  const manager = makeManager(fixture, {
    onSessionsForgotten: async (ids) => {
      calls.push([...ids])
      if (fail) throw new Error('ledger locked at ' + path.join(fixture.root, 'ledger.sqlite'))
    },
  })
  const id = 'session-hook-bin'
  await fixture.addSession({ id, title: 'Hook bin', events: [] })
  const binned = await manager.deleteToBin(id, false)
  const binId = binned.binIds[0]
  const first = await manager.purgeBin(binId)
  assert.equal(first.complete, false)
  const warning = first.warnings.find((entry) => entry.step === 'forget-session-hook' && entry.code === 'hook-failed')
  assert.ok(warning)
  assert.equal(warning.message.includes(fixture.root), false)
  assert.deepEqual(calls, [[id]])

  const listing = await manager.listBin()
  assert.equal(listing.items.length, 1)
  assert.equal(listing.items[0].id, binId)
  assert.equal(await exists(path.join(binDirectory(fixture, binId), 'payload', id)), false)
  const manifest = JSON.parse(await fs.readFile(path.join(binDirectory(fixture, binId), 'item.json'), 'utf8'))
  assert.equal(manifest.purgeAttempts, 1)
  assert.ok(manifest.nextPurgeAttemptAt > manifest.lastPurgeAttemptAt)

  fail = false
  const second = await manager.purgeBin(binId)
  assert.equal(second.complete, true, JSON.stringify(second.warnings))
  assert.deepEqual(calls, [[id], [id]])
  assert.equal((await manager.listBin()).items.length, 0)
})

test('R4 a hanging forget hook times out, reports failure and keeps the pending entry', async (t) => {
  const fixture = await createFixture(t)
  let calls = 0
  const manager = makeManager(fixture, {
    hookTimeoutMs: 25,
    onSessionsForgotten: () => { calls += 1; return new Promise(() => {}) },
  })
  const id = 'session-hook-timeout'
  await fixture.addSession({ id, title: 'Hook timeout', events: [] })
  const result = await manager.deleteBatch([id], false, 'permanent')
  assert.equal(result.complete, false)
  const warning = result.warnings.find((entry) => entry.step === 'forget-session-hook')
  assert.ok(warning)
  assert.match(warning.message, /timed out/)
  assert.equal(calls, 1)
  const pending = JSON.parse(await fs.readFile(path.join(fixture.roots.dataDir, 'pending.json'), 'utf8'))
  assert.equal(pending.entries.length, 1)
  assert.deepEqual(pending.entries[0].ids, [id])
  assert.equal(pending.entries[0].attempts, 1)
})
