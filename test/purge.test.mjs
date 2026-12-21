import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createPurgeManager, collectAttachmentRefs, PurgeError } from '../purge.js'

const PROJECT = '--D-ConversationPurge-Test--'

function digest(character) {
  return character.repeat(64)
}

function imageRef(character) {
  const sha = digest(character)
  return {
    attachmentId: `sha256:${sha}`,
    mediaType: 'image/png',
    bytes: 111,
    width: 10,
    height: 10,
    name: `${character}.png`,
  }
}

function fileRef(character, name = 'notes.txt') {
  return { attachmentId: `sha256:${digest(character)}`, name, bytes: 222 }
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

async function createFixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-conversation-purge-test-'))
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
    ]),
    global: { archivedSessionIds: [], pinnedSessionIds: [] },
    live: new Set(),
    running: new Set(),
    activities: new Map(),
    unreadable: new Set(),
    contextEntries: [],
    emitted: [],
  }

  async function addSession({ id, title = id, parentSession, events = [], logBytes = 600, projection = true, workspace = true }) {
    const sessionDir = path.join(roots.sessionsRoot, PROJECT, id)
    const logPath = path.join(sessionDir, 'session.v4.jsonl.zstd')
    await writeFile(logPath, Buffer.alloc(logBytes, id.charCodeAt(0)))
    const header = { id, title, cwd: 'D:\\Example', ...(parentSession === undefined ? {} : { parentSession }) }
    state.events.set(id, events)
    state.titles.set(id, title)
    state.snapshots.set(id, {
      header,
      location: { kind: 'jsonl', path: logPath },
      sizeBytes: logBytes,
    })
    if (projection) {
      const record = { sessions: [{ title }] }
      state.projectionRecords.set(id, record)
      await writeFile(path.join(roots.storageRoot, 'session_projcache', 'sessions', `${id}.json`), JSON.stringify(record))
    }
    if (workspace) {
      const record = state.workspaceRecords.get('workspace-1')
      record.sessionIds.push(id)
    }
    const spillDir = path.join(roots.spillRoots[0], `session-${createHash('sha256').update(id).digest('hex').slice(0, 12)}`)
    await writeFile(path.join(spillDir, 'large-tool-output.txt'), Buffer.alloc(321, 97))
  }

  const workspaces = [{
    id: 'workspace-1',
    path: 'D:\\Example',
    title: 'Example',
    get sessionIds() { return [...state.workspaceRecords.get('workspace-1').sessionIds] },
    async detachSession(id) {
      const record = state.workspaceRecords.get('workspace-1')
      record.sessionIds = record.sessionIds.filter((entry) => entry !== id)
    },
    async attachSession(id) {
      const record = state.workspaceRecords.get('workspace-1')
      if (!record.sessionIds.includes(id)) record.sessionIds.push(id)
    },
  }]

  const services = {
    sessionPersistence: {
      async list() {
        const snapshots = []
        for (const [id, snapshot] of state.snapshots) {
          if (await exists(snapshot.location.path)) snapshots.push(snapshot)
        }
        return snapshots
      },
      async open(id) {
        if (state.unreadable.has(id)) throw new Error(`unreadable ${id}`)
        if (!state.events.has(id)) throw new Error(`missing events ${id}`)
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
                  await writeFile(
                    path.join(roots.storageRoot, 'session_projcache', 'sessions', `${id}.json`),
                    JSON.stringify({ version: 7, record }),
                  )
                  return record
                },
                async delete(id) {
                  if (!state.projectionRecords.has(id)) return false
                  state.projectionRecords.delete(id)
                  await fs.rm(path.join(roots.storageRoot, 'session_projcache', 'sessions', `${id}.json`), { force: true })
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
        state.global = {
          ...state.global,
          archivedSessionIds: state.global.archivedSessionIds.filter((entry) => entry !== id),
        }
      },
      async unpinSession(id) {
        state.global = {
          ...state.global,
          pinnedSessionIds: state.global.pinnedSessionIds.filter((entry) => entry !== id),
        }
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
      if (event === 'workspace/session-activity') {
        return state.activities.get(payload?.sessionId) ?? fallback()
      }
      return fallback()
    },
  }

  async function addAttachment(ref, bytes, { cache = false } = {}) {
    const sha = ref.attachmentId.slice('sha256:'.length)
    if (ref.mediaType !== undefined) {
      await writeFile(path.join(roots.attachmentsRoot, 'objects', sha.slice(0, 2), sha), bytes)
      if (cache) {
        const cacheHash = createHash('sha256').update(`cache:${sha}`).digest('hex')
        await writeFile(path.join(roots.imageCacheRoot, cacheHash.slice(0, 2), cacheHash), Buffer.alloc(bytes.length, 99))
      }
    } else {
      const object = path.join(roots.attachmentsRoot, 'file-objects', sha.slice(0, 2), sha)
      const alias = path.join(roots.attachmentsRoot, 'files', sha.slice(0, 2), sha, ref.name)
      await writeFile(object, bytes)
      await fs.mkdir(path.dirname(alias), { recursive: true })
      await fs.copyFile(object, alias)
    }
  }

  return { root, roots, state, ctx, addSession, addAttachment, workspaces }
}

function makeManager(fixture) {
  return createPurgeManager(fixture.ctx, { roots: fixture.roots })
}

async function seedRichConversation(t) {
  const fixture = await createFixture(t)
  const sharedImage = imageRef('b')
  const sharedFile = fileRef('d', 'shared.txt')
  const rootImage = imageRef('a')
  const childImage = imageRef('e')
  const rootFile = fileRef('c', 'report.txt')
  const grandFile = fileRef('f', 'deep.txt')

  const rootId = 'session-root-0001'
  const childId = 'session-child-0002'
  const grandId = 'session-grand-0003'
  const otherId = 'session-other-0004'
  await fixture.addSession({
    id: rootId, title: 'Root conversation',
    events: [
      { type: 'user/message', data: { content: [{ type: 'image', attachment: rootImage }, { type: 'image', attachment: sharedImage }] } },
      { type: 'user/message', data: { content: [{ type: 'file', attachment: rootFile }, { type: 'file', attachment: sharedFile }] } },
    ],
  })
  await fixture.addSession({
    id: childId, title: 'Child subagent', parentSession: rootId,
    events: [{ type: 'tool/result', data: { content: [{ type: 'image', attachment: childImage }] } }],
  })
  await fixture.addSession({
    id: grandId, title: 'Grandchild subagent', parentSession: childId,
    events: [{ type: 'tool/result', data: { content: [{ type: 'file', attachment: grandFile }] } }],
  })
  await fixture.addSession({
    id: otherId, title: 'Keep me',
    events: [
      { type: 'user/message', data: { content: [{ type: 'image', attachment: sharedImage }] } },
      { type: 'user/message', data: { content: [{ type: 'file', attachment: sharedFile }] } },
    ],
  })

  await fixture.addAttachment(rootImage, Buffer.alloc(1000, 1), { cache: true })
  await fixture.addAttachment(childImage, Buffer.alloc(1100, 2), { cache: true })
  await fixture.addAttachment(sharedImage, Buffer.alloc(1200, 3))
  await fixture.addAttachment(rootFile, Buffer.alloc(1300, 4))
  await fixture.addAttachment(grandFile, Buffer.alloc(1400, 5))
  await fixture.addAttachment(sharedFile, Buffer.alloc(1500, 6))

  fixture.state.global.archivedSessionIds.push(rootId)
  fixture.state.global.pinnedSessionIds.push(childId, otherId)
  for (const id of [rootId, childId, grandId, otherId]) {
    fixture.state.contextEntries.push({
      materialization: { facts: { id }, values: { title: fixture.state.titles.get(id), summary: 'x'.repeat(160) } },
    })
  }
  await writeFile(
    path.join(fixture.roots.contextCacheRoot, 'shard-42.json'),
    JSON.stringify({ format: 3, savedAt: 123456789, sessions: fixture.state.contextEntries }),
  )
  return {
    fixture, rootId, childId, grandId, otherId,
    sharedImage, rootImage, childImage, sharedFile, rootFile, grandFile,
  }
}

function attachmentPath(fixture, ref) {
  const sha = ref.attachmentId.slice('sha256:'.length)
  if (ref.mediaType !== undefined) return path.join(fixture.roots.attachmentsRoot, 'objects', sha.slice(0, 2), sha)
  return path.join(fixture.roots.attachmentsRoot, 'file-objects', sha.slice(0, 2), sha)
}

test('collectAttachmentRefs finds image and file refs at any depth', () => {
  const refs = collectAttachmentRefs({ a: [{ attachment: imageRef('a') }, { nested: { attachment: fileRef('b') } }] })
  assert.equal(refs.size, 2)
  assert.equal(refs.get(`image:${digest('a')}`).kind, 'image')
  assert.equal(refs.get(`file:${digest('b')}`).kind, 'file')
})

test('inspect reports conversation family, caches and only unshared attachments', async (t) => {
  const seeded = await seedRichConversation(t)
  const manager = makeManager(seeded.fixture)
  const plan = await manager.inspect(seeded.rootId, true)
  assert.equal(plan.root.title, 'Root conversation')
  assert.equal(plan.selectedCount, 3)
  assert.deepEqual(plan.descendants.map((entry) => entry.id).sort(), [seeded.childId, seeded.grandId].sort())
  assert.equal(plan.descendants.find((entry) => entry.id === seeded.childId).title, 'Child subagent')
  assert.equal(plan.canDelete, true)
  assert.equal(plan.breakdown.logs.sessions, 3)
  assert.equal(plan.breakdown.logs.files, 3)
  assert.equal(plan.breakdown.projection.records, 3)
  assert.equal(plan.breakdown.contextCache.entries, 3)
  assert.equal(plan.breakdown.spill.directories, 3)
  assert.equal(plan.breakdown.attachments.objects, 4)
  assert.equal(plan.breakdown.attachments.images, 2)
  assert.equal(plan.breakdown.attachments.files, 2)
  assert.equal(plan.breakdown.attachments.shared, 2)
  assert.equal(plan.breakdown.metadata.workspaces, 3)
  assert.equal(plan.breakdown.metadata.archiveAndPin, 2)
  assert.equal(plan.breakdown.imageCache.objects, 2)
  assert.ok(plan.breakdown.imageCache.bytes > 0)
  assert.ok(plan.totalBytes > 0)

  const withoutChildren = await manager.inspect(seeded.rootId, false)
  assert.equal(withoutChildren.selectedCount, 1)
  assert.equal(withoutChildren.descendants.length, 2)
  assert.equal(withoutChildren.breakdown.attachments.objects, 2)
  assert.equal(withoutChildren.breakdown.attachments.shared, 2)
  assert.ok(withoutChildren.totalBytes < plan.totalBytes)
})

test('delete purges family, unique attachments, caches, spill and memberships; shared data stays', async (t) => {
  const seeded = await seedRichConversation(t)
  const { fixture, rootId, childId, grandId, otherId } = seeded
  const manager = makeManager(fixture)
  // An idle Agent stays resident after the conversation was viewed. Its log is
  // still deletable: only unfinished work blocks a purge.
  fixture.state.live.add(rootId)
  const result = await manager.delete(rootId, true)
  assert.equal(result.ok, true)
  assert.equal(result.complete, true, JSON.stringify({ warnings: result.warnings, residual: result.residual }))
  assert.deepEqual(result.deletedIds.sort(), [rootId, childId, grandId].sort())
  assert.ok(result.freedBytes > 0)
  assert.ok(result.breakdown.attachments >= 4800)
  assert.ok(result.breakdown.imageCache > 0)
  assert.equal(await exists(path.join(fixture.roots.dataDir, 'pending.json')), false)
  assert.deepEqual([...(await manager.getHiddenIds())], [rootId])
  assert.equal(await exists(path.join(fixture.roots.dataDir, 'hidden.json')), true)

  for (const id of [rootId, childId, grandId]) {
    assert.equal(await exists(path.join(fixture.roots.sessionsRoot, PROJECT, id)), false)
    assert.equal(await exists(path.join(fixture.roots.storageRoot, 'session_projcache', 'sessions', `${id}.json`)), false)
    assert.equal(fixture.state.projectionRecords.has(id), false)
    assert.equal(await exists(path.join(fixture.roots.spillRoots[0], `session-${createHash('sha256').update(id).digest('hex').slice(0, 12)}`)), false)
  }
  assert.equal(await exists(path.join(fixture.roots.sessionsRoot, PROJECT, otherId)), true)
  assert.equal(fixture.state.projectionRecords.has(otherId), true)
  assert.deepEqual(fixture.state.workspaceRecords.get('workspace-1').sessionIds, [otherId])
  assert.deepEqual(fixture.state.global.archivedSessionIds, [])
  assert.deepEqual(fixture.state.global.pinnedSessionIds, [otherId])

  for (const ref of [seeded.rootImage, seeded.childImage, seeded.rootFile, seeded.grandFile]) {
    assert.equal(await exists(attachmentPath(fixture, ref)), false)
  }
  for (const ref of [seeded.sharedImage, seeded.sharedFile]) {
    assert.equal(await exists(attachmentPath(fixture, ref)), true)
  }
  assert.equal(await exists(path.join(fixture.roots.attachmentsRoot, 'files', digest('d').slice(0, 2), digest('d'), 'shared.txt')), true)
  assert.equal(await exists(fixture.roots.imageCacheRoot), false)

  const context = JSON.parse(await fs.readFile(path.join(fixture.roots.contextCacheRoot, 'shard-42.json'), 'utf8'))
  assert.deepEqual(context.sessions.map((entry) => entry.materialization.facts.id), [otherId])
  const remainingIds = (await fixture.ctx.get('sessionPersistence').list()).map((snapshot) => snapshot.header.id)
  assert.deepEqual(remainingIds, [otherId])
  assert.equal(fixture.state.emitted.some(([event, id]) => event === 'api-session/removed' && id === rootId), true)

  const second = await manager.inspect(rootId, true)
  assert.equal(second.exists, false)
  assert.equal(second.canDelete, false)
})

test('running or active conversations are refused before anything is removed', async (t) => {
  const seeded = await seedRichConversation(t)
  const { fixture, rootId } = seeded
  const manager = makeManager(fixture)

  fixture.state.activities.set(rootId, [{ kind: 'job', items: [{ id: 'job-1', label: 'Running build' }] }])
  const plan = await manager.inspect(rootId, true)
  assert.equal(plan.canDelete, false)
  assert.equal(plan.blockers[0].reason, 'active')
  assert.deepEqual(plan.blockers[0].detail, ['Running build'])
  await assert.rejects(() => manager.delete(rootId, true), (error) => {
    assert.ok(error instanceof PurgeError)
    assert.equal(error.code, 'session-active')
    return true
  })
  assert.equal(await exists(path.join(fixture.roots.sessionsRoot, PROJECT, rootId)), true)
  assert.equal(await exists(attachmentPath(fixture, seeded.rootImage)), true)
  assert.equal(await exists(path.join(fixture.roots.dataDir, 'pending.json')), false)

  fixture.state.activities.delete(rootId)
  fixture.state.running.add(rootId)
  const runningPlan = await manager.inspect(rootId, true)
  assert.equal(runningPlan.blockers[0].reason, 'running')
  await assert.rejects(() => manager.delete(rootId, true), (error) => error.code === 'session-running')
})

test('unreadable remaining log fails closed and preserves every byte', async (t) => {
  const seeded = await seedRichConversation(t)
  const { fixture, rootId, otherId } = seeded
  fixture.state.unreadable.add(otherId)
  const manager = makeManager(fixture)
  const plan = await manager.inspect(rootId, true)
  assert.equal(plan.canDelete, false)
  assert.equal(plan.issues.some((issue) => issue.code === 'remaining-log-unreadable'), true)
  await assert.rejects(() => manager.delete(rootId, true), (error) => error.code === 'attachment-scan-failed')
  assert.equal(await exists(path.join(fixture.roots.sessionsRoot, PROJECT, rootId)), true)
  assert.equal(await exists(attachmentPath(fixture, seeded.rootImage)), true)
  assert.equal(await exists(attachmentPath(fixture, seeded.childImage)), true)
  assert.equal(await exists(path.join(fixture.roots.dataDir, 'pending.json')), false)
})

test('pending journal resumes a cleanup and then removes itself', async (t) => {
  const fixture = await createFixture(t)
  const id = 'session-pending-0001'
  const ref = imageRef('a')
  await fixture.addSession({ id, title: 'Pending', events: [{ attachment: ref }] })
  await fixture.addAttachment(ref, Buffer.alloc(777, 7), { cache: true })
  fixture.state.global.archivedSessionIds.push(id)
  const entry = {
    id: 'pending-entry-1',
    rootId: id,
    ids: [id],
    candidateRefs: [{ kind: 'image', ref }],
    clearImageCache: true,
    imageCacheRoot: fixture.roots.imageCacheRoot,
    createdAt: new Date().toISOString(),
  }
  await writeFile(path.join(fixture.roots.dataDir, 'pending.json'), JSON.stringify({ version: 1, entries: [entry] }))
  const manager = makeManager(fixture)
  const retry = await manager.retryPending()
  assert.deepEqual(retry, { entries: 1, cleaned: 1, remaining: 0 })
  assert.equal(await exists(path.join(fixture.roots.sessionsRoot, PROJECT, id)), false)
  assert.equal(await exists(attachmentPath(fixture, ref)), false)
  assert.equal(await exists(path.join(fixture.roots.dataDir, 'pending.json')), false)
  assert.deepEqual(fixture.state.global.archivedSessionIds, [])
})

test('binned conversations can be restored with logs, cache, workspace and archive/pin state', async (t) => {
  const seeded = await seedRichConversation(t)
  const { fixture, rootId, childId, grandId, otherId } = seeded
  const manager = makeManager(fixture)
  const settings = await manager.updateSettings({ retentionValue: 3, retentionUnit: 'days' })
  assert.equal(settings.retentionMs, 3 * 24 * 60 * 60 * 1000)
  // DSH can keep the idle Session object resident after its files move out.
  // Restoring the files must still work for that in-process conversation.
  fixture.state.live.add(rootId)

  const binned = await manager.deleteToBin(rootId, true)
  assert.equal(binned.ok, true)
  assert.equal(binned.mode, 'bin')
  assert.equal(binned.complete, true, JSON.stringify(binned.warnings))
  assert.equal(binned.items.length, 3)
  assert.deepEqual(binned.deletedIds, [rootId, childId, grandId])

  for (const id of [rootId, childId, grandId]) {
    assert.equal(await exists(path.join(fixture.roots.sessionsRoot, PROJECT, id)), false)
    assert.equal(await exists(path.join(fixture.roots.storageRoot, 'session_projcache', 'sessions', `${id}.json`)), false)
    assert.equal(fixture.state.projectionRecords.has(id), false)
    const spill = path.join(fixture.roots.spillRoots[0], `session-${createHash('sha256').update(id).digest('hex').slice(0, 12)}`)
    assert.equal(await exists(spill), true)
  }
  assert.deepEqual(fixture.state.workspaceRecords.get('workspace-1').sessionIds, [otherId])
  assert.deepEqual(fixture.state.global.archivedSessionIds, [])
  assert.deepEqual(fixture.state.global.pinnedSessionIds, [otherId])
  for (const ref of [seeded.rootImage, seeded.childImage, seeded.sharedImage, seeded.rootFile, seeded.grandFile, seeded.sharedFile]) {
    assert.equal(await exists(attachmentPath(fixture, ref)), true)
  }
  const context = JSON.parse(await fs.readFile(path.join(fixture.roots.contextCacheRoot, 'shard-42.json'), 'utf8'))
  assert.deepEqual(context.sessions.map((entry) => entry.materialization.facts.id), [otherId])

  const listing = await manager.listBin()
  assert.equal(listing.items.length, 3)
  for (const item of listing.items) {
    assert.equal(item.expiresAt - item.deletedAt, 3 * 24 * 60 * 60 * 1000)
    assert.ok(item.sizeBytes > 0)
    assert.equal(item.expired, false)
  }
  assert.deepEqual(new Set(listing.items.map((item) => item.title)), new Set(['Root conversation', 'Child subagent', 'Grandchild subagent']))

  const childItem = listing.items.find((item) => item.sessionId === childId)
  const restoredChild = await manager.restoreBin(childItem.id)
  assert.equal(restoredChild.ok, true)
  assert.equal(restoredChild.sessionId, childId)
  assert.equal(await exists(path.join(fixture.roots.sessionsRoot, PROJECT, childId)), true)
  assert.equal(await exists(path.join(fixture.roots.storageRoot, 'session_projcache', 'sessions', `${childId}.json`)), true)
  assert.equal(fixture.state.projectionRecords.has(childId), true)
  assert.equal(fixture.state.workspaceRecords.get('workspace-1').sessionIds.includes(childId), true)
  assert.equal(fixture.state.global.pinnedSessionIds.includes(childId), true)

  const rootItem = listing.items.find((item) => item.sessionId === rootId)
  await manager.restoreBin(rootItem.id)
  assert.equal(await exists(path.join(fixture.roots.sessionsRoot, PROJECT, rootId)), true)
  assert.equal(fixture.state.global.archivedSessionIds.includes(rootId), true)
  assert.equal(fixture.state.workspaceRecords.get('workspace-1').sessionIds.includes(rootId), true)

  const grandItem = listing.items.find((item) => item.sessionId === grandId)
  await manager.restoreBin(grandItem.id)
  assert.equal(await exists(path.join(fixture.roots.sessionsRoot, PROJECT, grandId)), true)
  assert.equal((await manager.listBin()).items.length, 0)
  const restoredIds = (await fixture.ctx.get('sessionPersistence').list()).map((snapshot) => snapshot.header.id).sort()
  assert.deepEqual(restoredIds, [rootId, childId, grandId, otherId].sort())
})

test('expiry purges only expired items and keeps attachments shared with another bin item', async (t) => {
  const fixture = await createFixture(t)
  const manager = makeManager(fixture)
  const rootId = 'session-expiry-root'
  const childId = 'session-expiry-child'
  const imageA = imageRef('a')
  const imageX = imageRef('c')
  const rootFile = fileRef('b', 'root.txt')
  await fixture.addSession({ id: rootId, title: 'Expiring root', events: [{ attachment: imageA }, { attachment: imageX }, { attachment: rootFile }] })
  await fixture.addSession({ id: childId, title: 'Expiring child', parentSession: rootId, events: [{ attachment: imageA }] })
  await fixture.addAttachment(imageA, Buffer.alloc(1700, 1), { cache: true })
  await fixture.addAttachment(imageX, Buffer.alloc(1900, 2), { cache: true })
  await fixture.addAttachment(rootFile, Buffer.alloc(2100, 3))
  await manager.updateSettings({ retentionValue: 1, retentionUnit: 'hours' })
  await manager.deleteBatch([rootId], false, 'bin')
  await manager.deleteBatch([childId], false, 'bin')

  assert.equal(await exists(attachmentPath(fixture, imageA)), true)
  assert.equal(await exists(attachmentPath(fixture, imageX)), true)
  assert.equal(await exists(attachmentPath(fixture, rootFile)), true)

  const listing = await manager.listBin()
  assert.equal(listing.items.length, 2)
  const rootItem = listing.items.find((item) => item.sessionId === rootId)
  const childItem = listing.items.find((item) => item.sessionId === childId)
  const rootPurged = await manager.purgeBin(rootItem.id)
  assert.equal(rootPurged.complete, true, JSON.stringify(rootPurged.warnings))
  assert.equal(await exists(attachmentPath(fixture, imageX)), false)
  assert.equal(await exists(attachmentPath(fixture, rootFile)), false)
  assert.equal(await exists(attachmentPath(fixture, imageA)), true)
  assert.equal(await exists(path.join(fixture.roots.spillRoots[0], `session-${createHash('sha256').update(rootId).digest('hex').slice(0, 12)}`)), false)
  assert.equal(await exists(path.join(fixture.roots.spillRoots[0], `session-${createHash('sha256').update(childId).digest('hex').slice(0, 12)}`)), true)

  const childPurged = await manager.purgeBin(childItem.id)
  assert.equal(childPurged.complete, true, JSON.stringify(childPurged.warnings))
  assert.equal(await exists(attachmentPath(fixture, imageA)), false)
  assert.equal(await exists(fixture.roots.imageCacheRoot), false)
  assert.equal((await manager.listBin()).items.length, 0)
})

test('retention changes apply to new items, validate input, and listBin auto-purges expired items', async (t) => {
  const fixture = await createFixture(t)
  const manager = makeManager(fixture)
  const firstId = 'session-retention-first'
  const secondId = 'session-retention-second'
  await fixture.addSession({ id: firstId, title: 'First', events: [] })
  await manager.updateSettings({ retentionValue: 2, retentionUnit: 'hours' })
  const first = await manager.deleteToBin(firstId, false)
  assert.equal(first.items[0].expiresAt - first.items[0].deletedAt, 2 * 60 * 60 * 1000)

  await fixture.addSession({ id: secondId, title: 'Second', events: [] })
  const settings = await manager.updateSettings({ retentionValue: 1, retentionUnit: 'days' })
  assert.equal(settings.retentionMs, 24 * 60 * 60 * 1000)
  const afterUpdate = await manager.listBin()
  assert.equal(afterUpdate.settings.value, 1)
  assert.equal(afterUpdate.settings.unit, 'days')
  assert.equal(afterUpdate.items.find((item) => item.sessionId === firstId).expiresAt, first.items[0].expiresAt)
  const second = await manager.deleteToBin(secondId, false)
  assert.equal(second.items[0].expiresAt - second.items[0].deletedAt, 24 * 60 * 60 * 1000)

  await assert.rejects(() => manager.updateSettings({ retentionValue: 0, retentionUnit: 'hours' }), (error) => error instanceof PurgeError && error.code === 'invalid-retention')
  await assert.rejects(() => manager.updateSettings({ retentionValue: 2, retentionUnit: 'weeks' }), (error) => error instanceof PurgeError && error.code === 'invalid-retention')
  await assert.rejects(() => manager.updateSettings({ retentionValue: 8761, retentionUnit: 'hours' }), (error) => error instanceof PurgeError && error.code === 'invalid-retention')
  assert.equal((await manager.getSettings()).retentionMs, 24 * 60 * 60 * 1000)

  const afterExpiry = await manager.listBin(first.items[0].expiresAt + 1)
  assert.equal(afterExpiry.expiredPurged, 1)
  assert.equal(afterExpiry.items.length, 1)
  assert.equal(afterExpiry.items[0].sessionId, secondId)
  assert.equal(await exists(path.join(fixture.roots.sessionsRoot, PROJECT, firstId)), false)
  assert.equal(await exists(path.join(fixture.roots.sessionsRoot, PROJECT, secondId)), false)
})

test('batch inspect and permanent delete treat selected conversations as one attachment scope', async (t) => {
  const seeded = await seedRichConversation(t)
  const { fixture, rootId, otherId, childId, grandId } = seeded
  const manager = makeManager(fixture)
  const plan = await manager.inspectBatch([rootId, otherId], false)
  assert.deepEqual(plan.roots.map((entry) => entry.id), [rootId, otherId])
  assert.equal(plan.selectedCount, 2)
  assert.equal(plan.breakdown.logs.sessions, 2)
  assert.equal(plan.breakdown.attachments.objects, 4)
  assert.equal(plan.breakdown.attachments.shared, 0)
  assert.equal(plan.breakdown.attachments.images, 2)
  assert.equal(plan.breakdown.attachments.files, 2)
  assert.equal(plan.canDelete, true)

  const result = await manager.deleteBatch([rootId, otherId], false, 'permanent')
  assert.equal(result.complete, true, JSON.stringify({ warnings: result.warnings, residual: result.residual }))
  assert.equal(result.deletedIds.length, 2)
  for (const id of [rootId, otherId]) {
    assert.equal(await exists(path.join(fixture.roots.sessionsRoot, PROJECT, id)), false)
  }
  for (const id of [childId, grandId]) {
    assert.equal(await exists(path.join(fixture.roots.sessionsRoot, PROJECT, id)), true)
  }
  for (const ref of [seeded.rootImage, seeded.sharedImage, seeded.rootFile, seeded.sharedFile]) {
    assert.equal(await exists(attachmentPath(fixture, ref)), false)
  }
  for (const ref of [seeded.childImage, seeded.grandFile]) {
    assert.equal(await exists(attachmentPath(fixture, ref)), true)
  }
  assert.deepEqual(fixture.state.workspaceRecords.get('workspace-1').sessionIds.sort(), [childId, grandId].sort())
  assert.deepEqual((await fixture.ctx.get('sessionPersistence').list()).map((snapshot) => snapshot.header.id).sort(), [childId, grandId].sort())
})

test('batch bin creates one recoverable item per selected conversation', async (t) => {
  const fixture = await createFixture(t)
  const manager = makeManager(fixture)
  const firstId = 'session-batch-bin-one'
  const secondId = 'session-batch-bin-two'
  await fixture.addSession({ id: firstId, title: 'One', events: [] })
  await fixture.addSession({ id: secondId, title: 'Two', events: [] })
  const result = await manager.deleteBatch([firstId, secondId], false, 'bin')
  assert.equal(result.mode, 'bin')
  assert.equal(result.complete, true, JSON.stringify(result.warnings))
  assert.equal(result.binIds.length, 2)
  const listing = await manager.listBin()
  assert.deepEqual(new Set(listing.items.map((item) => item.sessionId)), new Set([firstId, secondId]))
  for (const item of listing.items) {
    const restored = await manager.restoreBin(item.id)
    assert.equal(restored.ok, true)
  }
  assert.equal((await manager.listBin()).items.length, 0)
  assert.deepEqual((await fixture.ctx.get('sessionPersistence').list()).map((snapshot) => snapshot.header.id).sort(), [firstId, secondId].sort())
})

test('restore refuses an occupied original path and expired items are purged before restore', async (t) => {
  const fixture = await createFixture(t)
  const manager = makeManager(fixture)
  const id = 'session-restore-guard'
  await fixture.addSession({ id, title: 'Guarded', events: [] })
  await manager.updateSettings({ retentionValue: 1, retentionUnit: 'hours' })
  const binned = await manager.deleteToBin(id, false)
  const item = binned.items[0]
  const original = path.join(fixture.roots.sessionsRoot, PROJECT, id)
  await writeFile(path.join(original, 'conflict.txt'), 'occupied')
  await assert.rejects(() => manager.restoreBin(item.id), (error) => error instanceof PurgeError && error.code === 'restore-conflict')
  assert.equal((await manager.listBin()).items.length, 1)
  await fs.rm(original, { recursive: true, force: true })

  const restored = await manager.restoreBin(item.id)
  assert.equal(restored.ok, true)
  const binnedAgain = await manager.deleteToBin(id, false)
  assert.equal(binnedAgain.complete, true, JSON.stringify(binnedAgain.warnings))
  const afterExpiry = await manager.listBin(binnedAgain.expiresAt + 1)
  assert.equal(afterExpiry.expiredPurged, 1)
  assert.equal(afterExpiry.items.length, 0)
  await assert.rejects(() => manager.restoreBin(binnedAgain.binIds[0]), (error) => error instanceof PurgeError && error.code === 'bin-item-not-found')
  assert.equal(await exists(original), false)
})

test('a published-but-unfinished bin move is reconciled without losing the recoverable copy', async (t) => {
  const fixture = await createFixture(t)
  const manager = makeManager(fixture)
  const id = 'session-crash-recover'
  const binId = 'crashed-bin-item-1'
  await fixture.addSession({ id, title: 'Crash recovery', events: [] })
  const original = path.join(fixture.roots.sessionsRoot, PROJECT, id)
  const binDirectory = path.join(fixture.roots.dataDir, 'bin', binId)
  await fs.mkdir(path.join(binDirectory, 'payload'), { recursive: true })
  await fs.mkdir(path.join(binDirectory, 'projection'), { recursive: true })
  await fs.cp(original, path.join(binDirectory, 'payload', id), { recursive: true })
  await fs.copyFile(
    path.join(fixture.roots.storageRoot, 'session_projcache', 'sessions', `${id}.json`),
    path.join(binDirectory, 'projection', `${id}.json`),
  )
  const now = Date.now()
  const manifest = {
    version: 1, id: binId, state: 'binned', sessionId: id, title: 'Crash recovery',
    deletedAt: now, expiresAt: now + 60 * 60 * 1000, sizeBytes: 600,
    originalDirectory: path.join(PROJECT, id), cwd: 'D:\\Example',
    workspaceIds: ['workspace-1'], archived: false, pinned: false,
    candidateRefs: [], projectionExisted: true, originalRemoved: false, metadataCleaned: false,
  }
  await writeFile(path.join(binDirectory, 'item.json'), JSON.stringify(manifest))

  const listed = await manager.listBin(now)
  assert.equal(listed.items.length, 1)
  assert.equal(await exists(original), false)
  assert.equal(fixture.state.workspaceRecords.get('workspace-1').sessionIds.includes(id), false)
  assert.equal(fixture.state.projectionRecords.has(id), false)
  const restored = await manager.restoreBin(binId)
  assert.equal(restored.ok, true)
  assert.equal(await exists(path.join(original, 'session.v4.jsonl.zstd')), true)
  assert.equal((await manager.listBin(now)).items.length, 0)
})

test('batch list returns settings and excludes subagent sessions', async (t) => {
  const fixture = await createFixture(t)
  const manager = makeManager(fixture)
  const parent = 'session-batch-parent'
  const child = 'session-batch-child'
  await fixture.addSession({ id: parent, title: 'Parent' })
  await fixture.addSession({ id: child, title: 'Child', parentSession: parent })
  fixture.state.snapshots.get(child).header.origin = 'subagent'
  await manager.updateSettings({ retentionValue: 12, retentionUnit: 'hours' })
  const listing = await manager.listForBatch()
  assert.deepEqual(listing.items.map((item) => item.id), [parent])
  assert.equal(listing.settings.value, 12)
  assert.equal(listing.settings.unit, 'hours')
  assert.equal(listing.settings.retentionMs, 12 * 60 * 60 * 1000)
})
