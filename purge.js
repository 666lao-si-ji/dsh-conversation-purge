/**
 * Conversation Purge — storage accounting and irreversible cleanup.
 *
 * The session log is the source of truth. Everything else handled here is
 * either a reference to that log (workspace membership, projection cache) or
 * a derivable/per-session artifact. Attachments are content-addressed and can
 * be shared between conversations, so they are removed only after every
 * remaining readable log has been checked.
 */
import { createHash, randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const SESSION_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/
const DIGEST_RE = /^sha256:([a-f0-9]{64})$/
const MAX_PENDING_ENTRIES = 100
const MAX_PENDING_AUTO_ATTEMPTS = 8
const RETRY_BASE_DELAY_MS = 30 * 1000
const RETRY_MAX_DELAY_MS = 30 * 60 * 1000
const FORGET_HOOK_TIMEOUT_MS = 15 * 1000

export class PurgeError extends Error {
  constructor(status, code, message, details = {}) {
    super(redactLocalPaths(String(message)))
    this.name = 'PurgeError'
    this.status = status
    this.code = code
    this.details = details
  }
}

function service(ctx, name) {
  try {
    return typeof ctx?.get === 'function' ? ctx.get(name) : ctx?.[name]
  } catch {
    return undefined
  }
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Remove host-local absolute paths from text that may be shown in the UI or
 * stored in API payloads. Error codes stay intact; only path fragments are
 * replaced with a neutral placeholder.
 */
export function redactLocalPaths(value) {
  if (typeof value !== 'string' || value.length === 0) return value
  let text = value
  // Quoted absolute paths may contain spaces.
  text = text.replace(/(['"`])((?:[A-Za-z]:[\\/]|\\\\|file:\/\/\/|\/)[^'"`\r\n]*)\1/g, '$1<path>$1')
  // Unquoted absolute paths may contain spaces, so redact through the end of
  // the line rather than guessing where the path stops. Error codes are kept
  // separately and are never passed through this function as diagnostics.
  text = text.replace(/file:\/\/\/[^\r\n]*/g, '<path>')
  text = text.replace(/[A-Za-z]:[\\/][^\r\n]*/g, '<path>')
  text = text.replace(/\\\\[^\r\n]*/g, '<path>')
  // Unquoted POSIX absolute paths, but not URL schemes such as https://.
  text = text.replace(/(^|[\s(=:,])(\/(?!\/)[^\r\n]*)/g, '$1<path>')
  return text
}

function describeError(error) {
  return redactLocalPaths(errorMessage(error))
}

function retryDelayMs(attempts) {
  return Math.min(RETRY_MAX_DELAY_MS, RETRY_BASE_DELAY_MS * 2 ** Math.max(0, attempts - 1))
}

function isResident(ctx, id) {
  try {
    return service(ctx, 'sessions')?.get?.(id) !== undefined
  } catch {}
  return false
}

function rowConfig(ctx, packageName) {
  try {
    const editor = service(ctx, 'configEditor')
    if (typeof editor?.configuration !== 'function') return {}
    let merged = {}
    for (const item of editor.configuration() ?? []) {
      const names = [item?.entry?.name, item?.entry?.id, item?.entry?.moduleName]
        .filter((value) => typeof value === 'string')
      if (!names.some((value) => value.includes(packageName))) continue
      merged = { ...merged, ...(item?.entry?.config ?? {}), ...(item?.inherited ?? {}), ...(item?.override ?? {}) }
    }
    return merged
  } catch {
    return {}
  }
}

async function discoverSpillRoots(ctx, configured) {
  if (Array.isArray(configured)) return [...new Set(configured.map((entry) => path.resolve(String(entry))))]
  const roots = new Set()
  const active = service(ctx, 'spillStore')?.root
  if (typeof active === 'string' && active.length > 0) roots.add(path.resolve(active))
  try {
    const base = os.tmpdir()
    for (const entry of await fs.readdir(base, { withFileTypes: true })) {
      if (entry.isDirectory() && entry.name.startsWith('dsh-spill-')) {
        roots.add(path.resolve(base, entry.name))
      }
    }
  } catch {
    // A missing temp directory simply means there is no default spill root.
  }
  return [...roots]
}

export async function defaultRoots(ctx, config = {}, snapshots = []) {
  const envHome = typeof process.env.DSH_HOME === 'string' && process.env.DSH_HOME.trim().length > 0
    ? process.env.DSH_HOME.trim()
    : undefined
  const home = path.resolve(String(config.dshHome ?? envHome ?? path.join(os.homedir(), '.dsh')))
  let discoveredSessionsRoot
  for (const snapshot of snapshots) {
    const logPath = snapshot?.location?.path
    const id = snapshot?.header?.id
    if (typeof logPath !== 'string' || typeof id !== 'string') continue
    const directory = path.dirname(logPath)
    if (path.basename(directory) === id) {
      discoveredSessionsRoot = path.dirname(path.dirname(directory))
      break
    }
  }
  const sessionsRoot = path.resolve(String(
    config.sessionsRoot
    ?? discoveredSessionsRoot
    ?? rowConfig(ctx, 'dsh-session-persistence-jsonl').root
    ?? path.join(home, 'sessions'),
  ))
  const storageRoot = path.resolve(String(
    config.storageRoot
    ?? rowConfig(ctx, 'dsh-storage-json').root
    ?? path.join(home, 'storages'),
  ))
  const attachmentHome = path.resolve(String(
    config.dshHome
    ?? rowConfig(ctx, 'dsh-attachment-local').dshHome
    ?? home,
  ))
  const attachmentsRoot = path.resolve(String(config.attachmentsRoot ?? path.join(attachmentHome, 'attachments', 'v1')))
  const imageCacheRoot = path.resolve(String(
    config.imageCacheRoot ?? path.join(attachmentHome, 'cache', 'attachments', 'request-images'),
  ))
  const contextCacheRoot = path.resolve(String(
    config.contextCacheRoot ?? path.join(storageRoot, 'dsh-context', 'overview-cache.v3'),
  ))
  const dataDir = path.resolve(String(
    config.dataDir ?? path.join(home, 'plugin-data', 'dsh-conversation-purge'),
  ))
  const spillRoots = await discoverSpillRoots(ctx, config.spillRoots)
  return {
    dshHome: home,
    sessionsRoot,
    storageRoot,
    attachmentsRoot,
    imageCacheRoot,
    contextCacheRoot,
    dataDir,
    spillRoots,
  }
}

async function listSnapshots(ctx) {
  const persistence = service(ctx, 'sessionPersistence')
  if (typeof persistence?.list !== 'function') {
    throw new PurgeError(500, 'persistence-unavailable', 'Session persistence is not available')
  }
  const snapshots = await persistence.list()
  return Array.isArray(snapshots) ? snapshots : []
}

function snapshotId(snapshot) {
  return snapshot?.header?.id
}

function snapshotMap(snapshots) {
  const map = new Map()
  for (const snapshot of snapshots) {
    const id = snapshotId(snapshot)
    if (typeof id === 'string') map.set(id, snapshot)
  }
  return map
}

function descendantsOf(snapshots, rootId) {
  const children = new Map()
  const order = new Map()
  snapshots.forEach((snapshot, index) => {
    const id = snapshotId(snapshot)
    const parent = snapshot?.header?.parentSession
    if (typeof id !== 'string' || typeof parent !== 'string' || parent === '' || parent === id) return
    if (!children.has(parent)) children.set(parent, [])
    children.get(parent).push(id)
    if (!order.has(id)) order.set(id, index)
  })
  const result = []
  const seen = new Set([rootId])
  const queue = [{ id: rootId, depth: 0 }]
  while (queue.length > 0) {
    const current = queue.shift()
    for (const child of children.get(current.id) ?? []) {
      if (seen.has(child)) continue
      seen.add(child)
      const next = { id: child, depth: current.depth + 1 }
      result.push(next)
      queue.push(next)
    }
  }
  result.sort((a, b) => a.depth - b.depth || (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
  return result
}

async function readTitles(ctx, ids) {
  const result = new Map()
  if (ids.length === 0) return result
  try {
    const query = service(ctx, 'sessionQuery')
    if (typeof query?.readTitleSnapshots !== 'function') return result
    const entries = await query.readTitleSnapshots(ids)
    if (!Array.isArray(entries)) return result
    for (const entry of entries) {
      if (entry?.status !== 'fulfilled' || typeof entry.sessionId !== 'string') continue
      const raw = entry.value?.title
      const title = typeof raw === 'string' ? raw : raw?.title
      if (typeof title === 'string' && title.trim().length > 0) result.set(entry.sessionId, title.trim())
    }
  } catch {
    // Titles are presentation only; ids remain readable when title lookup fails.
  }
  return result
}

function isInside(parent, child) {
  const relative = path.relative(path.resolve(parent), path.resolve(child))
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative)
}

async function pathExists(target) {
  try {
    await fs.lstat(target)
    return true
  } catch (error) {
    if (error?.code === 'ENOENT') return false
    throw error
  }
}

async function measurePath(target) {
  let stat
  try {
    stat = await fs.lstat(target)
  } catch (error) {
    if (error?.code === 'ENOENT') return { exists: false, bytes: 0, files: 0 }
    throw error
  }
  if (stat.isSymbolicLink()) return { exists: true, bytes: 0, files: 0 }
  if (stat.isFile()) return { exists: true, bytes: stat.size, files: 1 }
  if (!stat.isDirectory()) return { exists: true, bytes: 0, files: 0 }
  let bytes = 0
  let files = 0
  const stack = [target]
  while (stack.length > 0) {
    const current = stack.pop()
    let entries
    try {
      entries = await fs.readdir(current, { withFileTypes: true })
    } catch (error) {
      if (error?.code === 'ENOENT') continue
      throw error
    }
    for (const entry of entries) {
      const child = path.join(current, entry.name)
      if (entry.isSymbolicLink()) continue
      if (entry.isDirectory()) {
        stack.push(child)
      } else if (entry.isFile()) {
        try {
          bytes += (await fs.stat(child)).size
          files += 1
        } catch (error) {
          if (error?.code !== 'ENOENT') throw error
        }
      }
    }
  }
  return { exists: true, bytes, files }
}

async function removePath(target) {
  try {
    await fs.rm(target, { recursive: true, force: true, maxRetries: 4, retryDelay: 90 })
    return true
  } catch (error) {
    if (error?.code === 'ENOENT') return false
    throw error
  }
}

async function pruneEmptyParents(target, boundary) {
  let current = target
  while (isInside(boundary, current)) {
    try {
      if ((await fs.readdir(current)).length > 0) return
      await fs.rmdir(current)
      current = path.dirname(current)
    } catch {
      return
    }
  }
}

async function writeAtomic(file, text) {
  await fs.mkdir(path.dirname(file), { recursive: true })
  const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`
  try {
    await fs.writeFile(temporary, text, { encoding: 'utf8', mode: 0o600 })
    await fs.rename(temporary, file)
  } catch (error) {
    await fs.rm(temporary, { force: true }).catch(() => {})
    throw error
  }
}

function normalizeAttachment(value) {
  if (typeof value?.attachmentId !== 'string') return undefined
  const match = DIGEST_RE.exec(value.attachmentId)
  if (match === null) return undefined
  const digest = match[1]
  if (typeof value.mediaType === 'string' && value.mediaType.startsWith('image/')
    && typeof value.width === 'number' && typeof value.height === 'number'
    && typeof value.bytes === 'number') {
    const ref = {
      attachmentId: value.attachmentId,
      mediaType: value.mediaType,
      bytes: value.bytes,
      width: value.width,
      height: value.height,
      ...(typeof value.name === 'string' ? { name: value.name } : {}),
      ...(value.originalDimensions && typeof value.originalDimensions === 'object'
        ? { originalDimensions: value.originalDimensions }
        : {}),
    }
    return { kind: 'image', digest, key: `image:${digest}`, ref }
  }
  if (typeof value.name === 'string' && typeof value.bytes === 'number') {
    return {
      kind: 'file',
      digest,
      key: `file:${digest}`,
      ref: { attachmentId: value.attachmentId, name: value.name, bytes: value.bytes },
    }
  }
  return { kind: 'unknown', digest, key: `unknown:${digest}`, ref: { attachmentId: value.attachmentId } }
}

/** Find attachment references in event trees without depending on a specific event type. */
export function collectAttachmentRefs(events, candidates) {
  const found = new Map()
  const stack = [events]
  while (stack.length > 0) {
    const value = stack.pop()
    if (Array.isArray(value)) {
      for (let index = value.length - 1; index >= 0; index -= 1) stack.push(value[index])
      continue
    }
    if (value === null || typeof value !== 'object') continue
    const info = normalizeAttachment(value)
    if (info !== undefined && (candidates === undefined || candidates.has(info.key))) {
      found.set(info.key, info)
    }
    for (const child of Object.values(value)) {
      if (child !== null && typeof child === 'object') stack.push(child)
    }
  }
  return found
}

async function readRefsFor(ctx, id, candidates) {
  const persistence = service(ctx, 'sessionPersistence')
  const handle = await persistence.open(id, 'read')
  try {
    const result = await handle.read()
    return collectAttachmentRefs(result.events, candidates)
  } finally {
    await handle.close()
  }
}

function attachmentPaths(ctx, info) {
  const attachments = service(ctx, 'attachments')
  const digest = info.digest
  try {
    if (info.kind === 'image') {
      if (typeof attachments?.imageHostPath !== 'function') {
        return { ok: false, reason: 'attachment-provider-unavailable' }
      }
      const raw = attachments.imageHostPath(info.ref)
      if (typeof raw !== 'string') return { ok: false, reason: 'attachment-not-local' }
      const objectPath = path.resolve(raw)
      const prefixDir = path.dirname(objectPath)
      const objectsDir = path.dirname(prefixDir)
      if (path.basename(objectPath) !== digest || path.basename(objectsDir) !== 'objects'
        || path.basename(prefixDir) !== digest.slice(0, 2)) {
        return { ok: false, reason: 'unexpected-attachment-path' }
      }
      return {
        ok: true,
        kind: 'image',
        root: path.dirname(objectsDir),
        removePaths: [objectPath],
        measurePath: objectPath,
      }
    }
    if (info.kind === 'file') {
      if (typeof attachments?.fileHostPath !== 'function') {
        return { ok: false, reason: 'attachment-provider-unavailable' }
      }
      const raw = attachments.fileHostPath(info.ref)
      if (typeof raw !== 'string') return { ok: false, reason: 'attachment-not-local' }
      const aliasPath = path.resolve(raw)
      const digestDir = path.dirname(aliasPath)
      const prefixDir = path.dirname(digestDir)
      const filesDir = path.dirname(prefixDir)
      if (path.basename(digestDir) !== digest || path.basename(prefixDir) !== digest.slice(0, 2)
        || path.basename(filesDir) !== 'files') {
        return { ok: false, reason: 'unexpected-attachment-path' }
      }
      const root = path.dirname(filesDir)
      const objectPath = path.join(root, 'file-objects', digest.slice(0, 2), digest)
      return {
        ok: true,
        kind: 'file',
        root,
        removePaths: [digestDir, objectPath],
        measurePath: objectPath,
        fallbackMeasurePath: digestDir,
      }
    }
  } catch (error) {
    return { ok: false, reason: `attachment-path-failed: ${describeError(error)}` }
  }
  return { ok: false, reason: 'unknown-attachment' }
}

function imageCacheRootFromAttachmentRoot(attachmentRoot) {
  // <home>/attachments/v1 -> <home>/cache/attachments/request-images
  return path.join(path.dirname(path.dirname(attachmentRoot)), 'cache', 'attachments', 'request-images')
}

function validImageCacheRoot(candidate) {
  if (typeof candidate !== 'string' || candidate.length === 0) return false
  const resolved = path.resolve(candidate)
  return path.basename(resolved) === 'request-images'
    && path.basename(path.dirname(resolved)) === 'attachments'
    && path.basename(path.dirname(path.dirname(resolved))) === 'cache'
}

async function planAttachments(ctx, roots, targetSnapshots, remainingSnapshots, extraProtectedKeys = new Set()) {
  const issues = []
  const targetRefs = new Map()
  const allCandidatesBySession = new Map()
  for (const snapshot of targetSnapshots) {
    const id = snapshotId(snapshot)
    try {
      const refs = await readRefsFor(ctx, id)
      allCandidatesBySession.set(id, [...refs.values()].map((info) => ({ kind: info.kind, ref: info.ref })))
      for (const [key, info] of refs) if (!targetRefs.has(key)) targetRefs.set(key, info)
    } catch (error) {
      issues.push({ code: 'target-log-unreadable', sessionId: id, message: describeError(error) })
    }
  }
  const known = new Map()
  for (const [key, info] of targetRefs) {
    if (info.kind === 'unknown') {
      issues.push({ code: 'unknown-attachment', digest: info.digest, message: 'Unrecognized attachment reference' })
    } else {
      known.set(key, info)
    }
  }
  const usedByOthers = new Set(extraProtectedKeys)
  if (known.size > 0) {
    for (const snapshot of remainingSnapshots) {
      const id = snapshotId(snapshot)
      try {
        const refs = await readRefsFor(ctx, id, new Set(known.keys()))
        for (const key of refs.keys()) usedByOthers.add(key)
      } catch (error) {
        issues.push({ code: 'remaining-log-unreadable', sessionId: id, message: describeError(error) })
      }
    }
  }
  const items = []
  let attachmentBytes = 0
  let sharedCount = 0
  let imageCacheRoot
  for (const info of known.values()) {
    if (usedByOthers.has(info.key)) {
      sharedCount += 1
      continue
    }
    const resolved = attachmentPaths(ctx, info)
    if (!resolved.ok) {
      issues.push({ code: 'attachment-path-unavailable', digest: info.digest, reason: resolved.reason })
      continue
    }
    let measured = await measurePath(resolved.measurePath)
    if (!measured.exists && resolved.fallbackMeasurePath !== undefined) {
      measured = await measurePath(resolved.fallbackMeasurePath)
    }
    if (info.kind === 'image' && imageCacheRoot === undefined) {
      imageCacheRoot = imageCacheRootFromAttachmentRoot(resolved.root)
    }
    items.push({ ...info, ...resolved, bytesToFree: measured.bytes, exists: measured.exists })
    attachmentBytes += measured.bytes
  }
  let imageCacheBytes = 0
  let imageCacheFiles = 0
  let imageCacheCount = 0
  const imageOrphans = items.filter((item) => item.kind === 'image')
  if (imageOrphans.length > 0 && validImageCacheRoot(imageCacheRoot)) {
    const measured = await measurePath(imageCacheRoot)
    imageCacheBytes = measured.bytes
    imageCacheFiles = measured.files
    imageCacheCount = imageCacheFiles
  } else {
    imageCacheRoot = undefined
  }
  return {
    ok: issues.length === 0,
    issues,
    items,
    sharedCount,
    unknownCount: targetRefs.size - known.size,
    bytes: attachmentBytes,
    imageCacheRoot,
    imageCacheBytes,
    imageCacheFiles,
    imageCacheCount,
    imageCacheObjects: imageOrphans.length,
    allCandidatesBySession,
  }
}

function entrySessionId(entry) {
  return entry?.materialization?.facts?.id
    ?? entry?.materialization?.facts?.sessionId
    ?? entry?.sessionId
    ?? entry?.id
}

async function purgeContextCache(roots, ids, apply) {
  const result = { bytes: 0, entries: 0, shards: 0 }
  const directory = roots.contextCacheRoot
  let names
  try {
    names = await fs.readdir(directory)
  } catch (error) {
    if (error?.code === 'ENOENT') return result
    throw error
  }
  for (const name of names) {
    if (!/^shard-.*\.json$/.test(name)) continue
    const file = path.join(directory, name)
    let text
    try {
      text = await fs.readFile(file, 'utf8')
    } catch (error) {
      if (error?.code === 'ENOENT') continue
      throw error
    }
    let document
    try {
      document = JSON.parse(text)
    } catch {
      continue
    }
    if (!document || !Array.isArray(document.sessions)) continue
    const kept = document.sessions.filter((entry) => !ids.has(entrySessionId(entry)))
    const removed = document.sessions.length - kept.length
    if (removed === 0) continue
    const nextText = JSON.stringify({ ...document, sessions: kept })
    result.entries += removed
    result.shards += 1
    result.bytes += Math.max(0, Buffer.byteLength(text) - Buffer.byteLength(nextText))
    if (apply) await writeAtomic(file, nextText)
  }
  return result
}

function spillDirectoryName(id) {
  return `session-${createHash('sha256').update(id).digest('hex').slice(0, 12)}`
}

async function planSpill(roots, ids) {
  let bytes = 0
  let files = 0
  let directories = 0
  for (const root of roots.spillRoots) {
    for (const id of ids) {
      const target = path.join(root, spillDirectoryName(id))
      const measured = await measurePath(target)
      if (!measured.exists) continue
      bytes += measured.bytes
      files += measured.files
      directories += 1
    }
  }
  return { bytes, files, directories }
}

async function locateSessionDirectory(roots, id, snapshot) {
  const fromSnapshot = snapshot?.location?.path
  if (typeof fromSnapshot === 'string') {
    const directory = path.dirname(fromSnapshot)
    if (path.basename(directory) === id) return directory
  }
  try {
    const entries = await fs.readdir(roots.sessionsRoot, { withFileTypes: true })
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const candidate = path.join(roots.sessionsRoot, entry.name, id)
      try {
        if ((await fs.stat(candidate)).isDirectory()) return candidate
      } catch {
        // Keep looking in the other readable project directories.
      }
    }
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
  }
  return undefined
}

function projectionFile(roots, id) {
  return path.join(roots.storageRoot, 'session_projcache', 'sessions', `${id}.json`)
}

function workspaceDomain(ctx) {
  try {
    return service(ctx, 'storageDomain')?.get?.('workspace')
  } catch {
    return undefined
  }
}

function countWorkspaceReferences(ctx, ids) {
  let workpaces = 0
  let archiveAndPin = 0
  const domain = workspaceDomain(ctx)
  if (domain === undefined) return { workspaces: 0, archiveAndPin: 0 }
  try {
    const table = domain.table('workspaces')
    for (const [, record] of table.entries()) {
      if (!Array.isArray(record?.sessionIds)) continue
      for (const id of ids) if (record.sessionIds.includes(id)) workpaces += 1
    }
  } catch {
    // Reported as unverifiable by the verifier if the domain is unavailable.
  }
  try {
    const global = domain.global.get()
    for (const field of ['archivedSessionIds', 'pinnedSessionIds']) {
      const list = Array.isArray(global?.[field]) ? global[field] : []
      for (const id of ids) if (list.includes(id)) archiveAndPin += 1
    }
  } catch {
    // See above.
  }
  return { workspaces: workpaces, archiveAndPin }
}

async function activityBlockers(ctx, ids) {
  const blockers = []
  const sessions = service(ctx, 'sessions')
  const agents = service(ctx, 'agents')
  for (const id of ids) {
    let session
    let agent
    try { session = sessions?.get?.(id) } catch {}
    try { agent = agents?.get?.(id) } catch {}
    if (typeof agent?.status === 'string' && agent.status !== 'idle') {
      blockers.push({ id, reason: 'running' })
      continue
    }
    if (session !== undefined && typeof agents?.turnBoundaryOf === 'function') {
      try {
        const boundary = agents.turnBoundaryOf(session)
        if (boundary?.openTurnStartSeq !== null && boundary?.openTurnStartSeq !== undefined) {
          blockers.push({ id, reason: 'running' })
          continue
        }
      } catch {}
    }
    // A resident but idle Agent is not running work: the session log can be
    // removed and the client told to drop the row. Active work (turn,
    // background job, subagent, terminal, pending interaction, ...) is
    // reported by DSH's own activity waterfall and must finish first.
    if (typeof ctx?.waterfall === 'function') {
      try {
        const entries = await ctx.waterfall('workspace/session-activity', { sessionId: id }, () => Promise.resolve([]))
        if (Array.isArray(entries) && entries.length > 0) {
          const labels = entries
            .map((entry) => typeof entry?.label === 'string'
              ? entry.label
              : Array.isArray(entry?.items) && entry.items.length > 0
                ? entry.items.map((item) => item?.label).filter((label) => typeof label === 'string').join(', ')
                : typeof entry?.kind === 'string' ? entry.kind : '')
            .filter((label) => label.length > 0)
            .slice(0, 4)
          blockers.push({ id, reason: 'active', detail: labels })
        }
      } catch (error) {
        blockers.push({ id, reason: 'active', detail: ['activity-check-failed'], message: describeError(error) })
      }
    }
  }
  return blockers
}

const SAFE_BIN_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,100}$/
const DEFAULT_RETENTION = { value: 7, unit: 'days' }
const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS

function settingsFile(roots) {
  return path.join(roots.dataDir, 'settings.json')
}

function normalizeRetention(value, unit) {
  const number = typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value.trim()) : value
  if (!Number.isSafeInteger(number) || number < 1) {
    throw new PurgeError(400, 'invalid-retention', 'Retention must be a positive whole number')
  }
  if (unit !== 'hours' && unit !== 'days') {
    throw new PurgeError(400, 'invalid-retention', 'Retention unit must be hours or days')
  }
  if (unit === 'hours' && number > 8760) {
    throw new PurgeError(400, 'invalid-retention', 'Retention in hours must be at most 8760')
  }
  if (unit === 'days' && number > 3650) {
    throw new PurgeError(400, 'invalid-retention', 'Retention in days must be at most 3650')
  }
  const retentionMs = number * (unit === 'hours' ? HOUR_MS : DAY_MS)
  return { value: number, unit, retentionMs }
}

const CONSERVATIVE_RETENTION = { value: 3650, unit: 'days' }

function quarantineDirectory(roots) {
  return path.join(roots.dataDir, 'quarantine')
}

/**
 * Keep a byte-for-byte copy of a damaged state file. The original is left in
 * place. The returned name is relative to the quarantine folder and is safe
 * to show in API responses.
 */
async function preserveCorruptCopy(roots, source, label) {
  const bytes = await fs.readFile(source)
  const digest = createHash('sha256').update(bytes).digest('hex').slice(0, 16)
  const name = `${label}.corrupt-${digest}.json`
  const directory = quarantineDirectory(roots)
  const target = path.join(directory, name)
  if (await pathExists(target)) return name
  await fs.mkdir(directory, { recursive: true })
  const temporary = `${target}.${process.pid}.${randomUUID()}.tmp`
  try {
    await fs.writeFile(temporary, bytes, { mode: 0o600 })
    await fs.rename(temporary, target)
  } catch (error) {
    await fs.rm(temporary, { force: true }).catch(() => {})
    throw error
  }
  return name
}

/** Move a damaged queue file into quarantine without losing any bytes. */
async function moveCorruptFile(roots, source, label) {
  const directory = quarantineDirectory(roots)
  await fs.mkdir(directory, { recursive: true })
  const name = `${label}.corrupt-${Date.now()}-${randomUUID().slice(0, 8)}.json`
  await fs.rename(source, path.join(directory, name))
  return name
}

async function readRetentionSettings(roots) {
  let parsed
  try {
    const text = await fs.readFile(settingsFile(roots), 'utf8')
    try {
      parsed = JSON.parse(text)
      return normalizeRetention(parsed?.value, parsed?.unit)
    } catch {
      // The file exists but is damaged. Never silently fall back to the
      // shorter 7-day default: keep the damaged bytes and use the most
      // conservative retention allowed until the user saves a new value.
    }
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return normalizeRetention(DEFAULT_RETENTION.value, DEFAULT_RETENTION.unit)
    }
  }
  const settings = normalizeRetention(CONSERVATIVE_RETENTION.value, CONSERVATIVE_RETENTION.unit)
  let warning
  try {
    const quarantineId = await preserveCorruptCopy(roots, settingsFile(roots), 'settings')
    warning = {
      code: 'settings-quarantined',
      quarantineId,
      message: 'The stored retention setting was damaged. Its bytes were backed up to the quarantine folder and a conservative retention is used until the setting is saved again.',
    }
  } catch {
    warning = {
      code: 'settings-backup-failed',
      message: 'The stored retention setting is damaged and could not be backed up. A conservative retention is used and the damaged file will not be overwritten until it can be backed up.',
    }
  }
  return { ...settings, degraded: true, warning }
}

async function writeRetentionSettings(roots, input) {
  const settings = normalizeRetention(input?.retentionValue ?? input?.value, input?.retentionUnit ?? input?.unit)
  const current = await readRetentionSettings(roots)
  if (current.degraded === true && current.warning?.code === 'settings-backup-failed') {
    throw new PurgeError(409, 'settings-unreadable', 'The stored retention setting is damaged and could not be backed up; refusing to overwrite it')
  }
  await writeAtomic(settingsFile(roots), JSON.stringify({ version: 1, value: settings.value, unit: settings.unit }))
  return settings
}

function binRootDirectory(roots) {
  return path.join(roots.dataDir, 'bin')
}

function binItemDirectory(roots, id) {
  if (typeof id !== 'string' || !SAFE_BIN_ID.test(id)) throw new PurgeError(400, 'invalid-bin-id', 'Invalid recycle-bin id')
  const base = path.resolve(binRootDirectory(roots))
  const dir = path.resolve(base, id)
  if (!isInside(base, dir)) throw new PurgeError(400, 'invalid-bin-id', 'Invalid recycle-bin id')
  return dir
}

function binItemFile(roots, id) {
  return path.join(binItemDirectory(roots, id), 'item.json')
}

function binPayloadDirectory(roots, item) {
  return path.join(binItemDirectory(roots, item.id), 'payload', item.sessionId)
}

function binProjectionFile(roots, item) {
  return path.join(binItemDirectory(roots, item.id), 'projection', `${item.sessionId}.json`)
}

function isBinItem(value, directoryName) {
  if (value === null || typeof value !== 'object' || value.version !== 1) return false
  if (value.id !== directoryName || typeof value.id !== 'string' || !SAFE_BIN_ID.test(value.id)) return false
  if (typeof value.sessionId !== 'string' || !SESSION_ID_RE.test(value.sessionId)) return false
  if (typeof value.title !== 'string' || typeof value.originalDirectory !== 'string') return false
  if (!Number.isFinite(value.deletedAt) || !Number.isFinite(value.expiresAt) || value.expiresAt < value.deletedAt) return false
  if (!Number.isFinite(value.sizeBytes) || value.sizeBytes < 0) return false
  if (!Array.isArray(value.candidateRefs) || !Array.isArray(value.workspaceIds)) return false
  if (value.state !== undefined && value.state !== 'binned' && value.state !== 'restoring' && value.state !== 'restored') return false
  return true
}

function binDamageReason(error) {
  if (error?.code === 'ENOENT') return 'manifest-missing'
  if (error instanceof SyntaxError) return 'manifest-invalid-json'
  if (errorMessage(error) === 'invalid-bin-item') return 'manifest-invalid'
  return 'manifest-unreadable'
}

/**
 * Read the recycle bin without ever discarding or modifying an entry whose
 * manifest cannot be verified. Damaged entries are reported separately as
 * quarantined so healthy entries stay usable.
 */
async function scanBinItems(roots, { includeRestoring = false } = {}) {
  const root = binRootDirectory(roots)
  let entries
  try {
    entries = await fs.readdir(root, { withFileTypes: true })
  } catch (error) {
    if (error?.code === 'ENOENT') return { items: [], damaged: [] }
    throw error
  }
  const items = []
  const damaged = []
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue
    if (!SAFE_BIN_ID.test(entry.name)) continue
    const file = path.join(root, entry.name, 'item.json')
    let text
    try {
      text = await fs.readFile(file, 'utf8')
    } catch (error) {
      damaged.push({ id: entry.name, reason: binDamageReason(error) })
      continue
    }
    let item
    try {
      item = JSON.parse(text)
      if (!isBinItem(item, entry.name)) throw new Error('invalid-bin-item')
    } catch (error) {
      damaged.push({ id: entry.name, reason: binDamageReason(error) })
      continue
    }
    const state = item.state ?? 'binned'
    if (state === 'restored' || (state === 'restoring' && !includeRestoring)) continue
    items.push(item)
  }
  items.sort((left, right) => right.deletedAt - left.deletedAt)
  for (const entry of damaged) {
    try {
      entry.sizeBytes = (await measurePath(path.join(root, entry.id))).bytes
    } catch {
      entry.sizeBytes = 0
    }
  }
  return { items, damaged }
}

async function readBinItems(roots, options = {}) {
  return (await scanBinItems(roots, options)).items
}

async function writeBinItem(roots, item) {
  await writeAtomic(binItemFile(roots, item.id), JSON.stringify(item))
}

async function collectProtectedBinRefs(roots, excludeId) {
  const { items, damaged } = await scanBinItems(roots, { includeRestoring: true })
  const keys = new Set()
  for (const item of items) {
    if (item.id === excludeId) continue
    for (const candidate of item.candidateRefs) {
      const normalized = canonicalCandidate(candidate)
      if (normalized !== undefined) keys.add(normalized.key)
    }
  }
  return { keys, damaged }
}

async function fileInventory(root) {
  const files = []
  const stack = [{ absolute: root, relative: '' }]
  while (stack.length > 0) {
    const current = stack.pop()
    let entries
    try {
      entries = await fs.readdir(current.absolute, { withFileTypes: true })
    } catch (error) {
      if (error?.code === 'ENOENT') throw new Error(`Missing directory while copying: ${current.absolute}`)
      throw error
    }
    for (const entry of entries) {
      const absolute = path.join(current.absolute, entry.name)
      const relative = current.relative === '' ? entry.name : path.join(current.relative, entry.name)
      if (entry.isDirectory()) stack.push({ absolute, relative })
      else if (entry.isFile()) files.push({ relative, bytes: (await fs.stat(absolute)).size })
      else throw new Error(`Unsupported entry while copying: ${absolute}`)
    }
  }
  files.sort((left, right) => left.relative.localeCompare(right.relative))
  return files
}

async function copyDirectoryVerified(source, target) {
  await fs.mkdir(path.dirname(target), { recursive: true })
  await fs.cp(source, target, { recursive: true, errorOnExist: true, force: false })
  const sourceFiles = await fileInventory(source)
  const targetFiles = await fileInventory(target)
  if (sourceFiles.length !== targetFiles.length
    || sourceFiles.some((entry, index) => entry.relative !== targetFiles[index].relative || entry.bytes !== targetFiles[index].bytes)) {
    await fs.rm(target, { recursive: true, force: true }).catch(() => {})
    throw new Error('Copy verification failed')
  }
}

function workspaceStateForSession(ctx, id) {
  const domain = workspaceDomain(ctx)
  const workspaceIds = []
  let archived = false
  let pinned = false
  if (domain !== undefined) {
    try {
      for (const [key, record] of domain.table('workspaces').entries()) {
        if (Array.isArray(record?.sessionIds) && record.sessionIds.includes(id)) workspaceIds.push(key)
      }
    } catch {}
    try {
      const global = domain.global.get()
      archived = Array.isArray(global?.archivedSessionIds) && global.archivedSessionIds.includes(id)
      pinned = Array.isArray(global?.pinnedSessionIds) && global.pinnedSessionIds.includes(id)
    } catch {}
  }
  return { workspaceIds, archived, pinned }
}

const MAX_BATCH_SESSIONS = 200

function normalizeSelectionIds(input) {
  if (!Array.isArray(input) || input.length === 0) {
    throw new PurgeError(400, 'invalid-session-id', 'Select at least one conversation')
  }
  if (input.length > MAX_BATCH_SESSIONS) {
    throw new PurgeError(400, 'too-many-sessions', `A batch can contain at most ${MAX_BATCH_SESSIONS} conversations`)
  }
  const ids = []
  for (const raw of input) {
    if (typeof raw !== 'string' || !SESSION_ID_RE.test(raw)) {
      throw new PurgeError(400, 'invalid-session-id', 'Invalid session id')
    }
    if (!ids.includes(raw)) ids.push(raw)
  }
  if (ids.length === 0) throw new PurgeError(400, 'invalid-session-id', 'Select at least one conversation')
  return ids
}

async function buildPlanForSelection(ctx, roots, inputIds, includeDescendants) {
  const rootIds = normalizeSelectionIds(inputIds)
  const snapshots = await listSnapshots(ctx)
  const map = snapshotMap(snapshots)
  const seen = new Set(rootIds)
  const descendants = []
  for (const rootId of rootIds) {
    for (const entry of descendantsOf(snapshots, rootId)) {
      if (seen.has(entry.id)) continue
      seen.add(entry.id)
      descendants.push({ ...entry, rootId })
    }
  }
  const descendantIds = descendants.map((entry) => entry.id)
  const selectedIds = includeDescendants ? [...rootIds, ...descendantIds] : [...rootIds]
  const selectedSet = new Set(selectedIds)
  const blockers = await activityBlockers(ctx, selectedIds)
  const targetSnapshots = selectedIds.map((id) => map.get(id)).filter(Boolean)
  const remainingSnapshots = snapshots.filter((snapshot) => !selectedSet.has(snapshotId(snapshot)))

  let logBytes = 0
  let logFiles = 0
  let logSessions = 0
  const dirs = new Map()
  const dirStats = new Map()
  for (const id of selectedIds) {
    const snapshot = map.get(id)
    const directory = await locateSessionDirectory(roots, id, snapshot)
    if (directory === undefined) continue
    dirs.set(id, directory)
    const measured = await measurePath(directory)
    dirStats.set(id, measured)
    logBytes += measured.bytes
    logFiles += measured.files
    if (measured.exists) logSessions += 1
  }

  let projectionBytes = 0
  let projectionFiles = 0
  let projectionRecords = 0
  const projectionTable = (() => {
    try {
      const domain = service(ctx, 'storageDomain')?.get?.('session_projcache')
      return domain?.table?.('sessions')
    } catch {
      return undefined
    }
  })()
  for (const id of selectedIds) {
    const measured = await measurePath(projectionFile(roots, id))
    projectionBytes += measured.bytes
    projectionFiles += measured.files
    if (measured.exists) projectionRecords += 1
    else {
      try {
        if (proxyGet(projectionTable, id) !== undefined) projectionRecords += 1
      } catch {}
    }
  }

  const spill = await planSpill(roots, selectedIds)
  const contextCache = await purgeContextCache(roots, selectedSet, false)
  let protectedBinRefs = new Set()
  let binIssue
  let damagedBinCount = 0
  try {
    const binRefs = await collectProtectedBinRefs(roots)
    protectedBinRefs = binRefs.keys
    damagedBinCount = binRefs.damaged.length
  } catch (error) {
    binIssue = { code: 'bin-state-unreadable', message: describeError(error) }
  }
  const attachments = await planAttachments(ctx, roots, targetSnapshots, remainingSnapshots, protectedBinRefs)
  attachments.damagedBinItems = damagedBinCount
  const metadata = countWorkspaceReferences(ctx, selectedIds)

  const titles = await readTitles(ctx, [...new Set([...rootIds, ...descendantIds])])
  const titleFor = (id) => titles.get(id)
    ?? (typeof map.get(id)?.header?.title === 'string' ? map.get(id).header.title : undefined)
    ?? id
  const rootViews = rootIds.map((id) => ({
    id,
    title: titleFor(id),
    bytes: dirStats.get(id)?.bytes ?? 0,
  }))
  const descendantView = descendants.map((entry) => ({
    id: entry.id,
    rootId: entry.rootId,
    depth: entry.depth,
    title: titleFor(entry.id),
    bytes: dirStats.get(entry.id)?.bytes ?? 0,
  }))

  const individualExists = async (id) => {
    if (map.has(id) || dirs.has(id)) return true
    try {
      if (await pathExists(projectionFile(roots, id))) return true
      if (proxyGet(projectionTable, id) !== undefined) return true
    } catch {}
    for (const root of roots.spillRoots) {
      if (await pathExists(path.join(root, spillDirectoryName(id)))) return true
    }
    const refs = countWorkspaceReferences(ctx, [id])
    return refs.workspaces + refs.archiveAndPin > 0
  }
  const missingRoots = []
  for (const id of rootIds) if (!(await individualExists(id))) missingRoots.push(id)
  const exists = missingRoots.length === 0
  const issues = []
  if (binIssue !== undefined) issues.push(binIssue)
  if (damagedBinCount > 0) {
    issues.push({
      code: 'bin-item-damaged',
      damagedCount: damagedBinCount,
      message: 'Some recycle-bin entries have damaged manifests. They were left untouched; attachments they might reference cannot be verified and are kept during permanent deletion.',
    })
  }
  issues.push(...attachments.issues)
  for (const id of missingRoots) {
    issues.push({ code: 'not-found', sessionId: id, message: 'No data was found for this conversation' })
  }
  const totalBytes = logBytes + projectionBytes + contextCache.bytes + spill.bytes
    + attachments.bytes + attachments.imageCacheBytes

  return {
    rootId: rootIds[0],
    rootIds,
    rootTitle: rootViews[0].title,
    roots: rootViews,
    includeDescendants,
    selectedIds,
    descendants: descendantView,
    exists,
    blockers,
    issues,
    canDelete: exists && blockers.length === 0 && attachments.ok && binIssue === undefined,
    totalBytes,
    breakdown: {
      logs: { bytes: logBytes, files: logFiles, sessions: logSessions },
      attachments: {
        bytes: attachments.bytes,
        objects: attachments.items.length,
        images: attachments.items.filter((item) => item.kind === 'image').length,
        files: attachments.items.filter((item) => item.kind === 'file').length,
        shared: attachments.sharedCount,
      },
      projection: { bytes: projectionBytes, files: projectionFiles, records: projectionRecords },
      contextCache: { bytes: contextCache.bytes, entries: contextCache.entries, shards: contextCache.shards },
      spill: { bytes: spill.bytes, files: spill.files, directories: spill.directories },
      imageCache: {
        bytes: attachments.imageCacheBytes,
        files: attachments.imageCacheFiles,
        objects: attachments.imageCacheObjects,
      },
      metadata,
    },
    attachmentsPlan: attachments,
  }
}

async function buildPlan(ctx, roots, rootId, includeDescendants) {
  if (typeof rootId !== 'string' || !SESSION_ID_RE.test(rootId)) {
    throw new PurgeError(400, 'invalid-session-id', 'Invalid session id')
  }
  return buildPlanForSelection(ctx, roots, [rootId], includeDescendants)
}

function proxyGet(table, key) {
  if (typeof table?.get === 'function') return table.get(key)
  return undefined
}

function publicPlan(plan) {
  return {
    ok: true,
    root: plan.roots[0],
    roots: plan.roots,
    includeDescendants: plan.includeDescendants,
    selectedCount: plan.selectedIds.length,
    descendants: plan.descendants,
    breakdown: plan.breakdown,
    totalBytes: plan.totalBytes,
    canDelete: plan.canDelete,
    exists: plan.exists,
    blockers: plan.blockers,
    issues: plan.issues,
  }
}

function journalFile(roots) {
  return path.join(roots.dataDir, 'pending.json')
}

function isValidJournalEntry(entry) {
  if (entry === null || typeof entry !== 'object') return false
  if (typeof entry.id !== 'string' || entry.id.length === 0) return false
  if (!Array.isArray(entry.ids) || entry.ids.length === 0) return false
  if (!entry.ids.every((id) => typeof id === 'string' && SESSION_ID_RE.test(id))) return false
  for (const field of ['attempts', 'lastAttemptAt', 'nextAttemptAt']) {
    if (entry[field] !== undefined && !(Number.isFinite(entry[field]) && entry[field] >= 0)) return false
  }
  if (entry.attempts !== undefined && !Number.isInteger(entry.attempts)) return false
  if (entry.candidateRefs !== undefined && !Array.isArray(entry.candidateRefs)) return false
  return true
}

function parseJournal(text) {
  const parsed = JSON.parse(text)
  if (parsed?.version !== 1 || !Array.isArray(parsed.entries)) throw new Error('invalid-journal')
  if (!parsed.entries.every(isValidJournalEntry)) throw new Error('invalid-journal-entry')
  return parsed.entries
}

/**
 * Load the pending queue. A missing file is an empty queue. A damaged or
 * unreadable file is never treated as empty: damaged JSON is moved to the
 * quarantine folder first (preserving every byte), and if that cannot be
 * done a PurgeError refuses any further write.
 */
async function loadJournal(roots) {
  let text
  try {
    text = await fs.readFile(journalFile(roots), 'utf8')
  } catch (error) {
    if (error?.code === 'ENOENT') return { entries: [], missing: true }
    throw new PurgeError(409, 'journal-unreadable', 'The pending-cleanup journal could not be read and was left untouched; refusing to overwrite it')
  }
  try {
    return { entries: parseJournal(text), missing: false }
  } catch {
    let quarantineId
    try {
      quarantineId = await moveCorruptFile(roots, journalFile(roots), 'pending')
    } catch {
      throw new PurgeError(409, 'journal-unreadable', 'The pending-cleanup journal is damaged and could not be backed up; refusing to overwrite it')
    }
    return {
      entries: [],
      missing: false,
      quarantined: {
        code: 'journal-quarantined',
        quarantineId,
        message: 'The pending-cleanup journal was damaged. The original file was moved to the quarantine folder and cleanup continues with a fresh queue.',
      },
    }
  }
}

async function readJournal(roots) {
  const loaded = await loadJournal(roots)
  return loaded.entries
}

function failureCodes(result) {
  const codes = []
  for (const warning of result.warnings ?? []) {
    const code = typeof warning?.code === 'string' ? warning.code : typeof warning?.step === 'string' ? warning.step : 'cleanup'
    if (!codes.includes(code)) codes.push(code)
  }
  for (const item of result.residual ?? []) {
    if (typeof item?.code === 'string' && !codes.includes(item.code)) codes.push(item.code)
  }
  return codes.slice(0, 8)
}

function withPendingRetry(entry, result, now) {
  const attempts = (Number.isFinite(entry.attempts) ? entry.attempts : 0) + 1
  return {
    ...entry,
    attempts,
    lastAttemptAt: now,
    nextAttemptAt: now + retryDelayMs(attempts),
    lastFailureCodes: failureCodes(result),
  }
}

async function writeJournal(roots, entries) {
  if (entries.length === 0) {
    await fs.rm(journalFile(roots), { force: true })
    return
  }
  await writeAtomic(journalFile(roots), JSON.stringify({ version: 1, entries }))
}

function canonicalCandidate(candidate) {
  if (candidate === null || typeof candidate !== 'object') return undefined
  if (candidate.kind === 'image') {
    const ref = normalizeAttachment(candidate.ref)
    return ref?.kind === 'image' ? ref : undefined
  }
  if (candidate.kind === 'file') {
    const ref = normalizeAttachment(candidate.ref)
    return ref?.kind === 'file' ? ref : undefined
  }
  return undefined
}

async function safeRemoveAttachments(ctx, roots, targetIds, candidates, protectedKeys = new Set()) {
  const map = new Map()
  for (const candidate of candidates ?? []) {
    const normalized = canonicalCandidate(candidate)
    if (normalized !== undefined) map.set(normalized.key, normalized)
  }
  const result = { bytes: 0, removedKeys: [], keptSharedKeys: [], warnings: [], removedPaths: [] }
  if (map.size === 0) return result
  const remaining = (await listSnapshots(ctx)).filter((snapshot) => !targetIds.has(snapshotId(snapshot)))
  const used = new Set(protectedKeys)
  const candidateKeys = new Set(map.keys())
  for (const snapshot of remaining) {
    const id = snapshotId(snapshot)
    try {
      const found = await readRefsFor(ctx, id, candidateKeys)
      for (const key of found.keys()) used.add(key)
    } catch (error) {
      result.warnings.push({ step: 'attachment-scan', message: `Cannot verify attachments in ${id}: ${describeError(error)}` })
      return result
    }
  }
  for (const [key, info] of map) {
    if (used.has(key)) {
      result.keptSharedKeys.push(key)
      continue
    }
    const resolved = attachmentPaths(ctx, info)
    if (!resolved.ok) {
      result.warnings.push({ step: 'attachment-path', message: `${info.digest}: ${resolved.reason}` })
      continue
    }
    try {
      let measured = await measurePath(resolved.measurePath)
      if (!measured.exists && resolved.fallbackMeasurePath !== undefined) {
        measured = await measurePath(resolved.fallbackMeasurePath)
      }
      for (const target of resolved.removePaths) await removePath(target)
      await pruneEmptyParents(path.dirname(resolved.measurePath), resolved.root)
      result.bytes += measured.bytes
      result.removedKeys.push(key)
      result.removedPaths.push(...resolved.removePaths)
    } catch (error) {
      result.warnings.push({ step: 'attachment-remove', message: `${info.digest}: ${describeError(error)}` })
    }
  }
  return result
}

async function cleanupEntry(ctx, roots, entry) {
  const warnings = []
  const residual = []
  const removedKeys = []
  const keptSharedKeys = []
  const report = {
    logs: 0, projection: 0, contextCache: 0, spill: 0, attachments: 0, imageCache: 0,
  }
  const ids = entry.ids
  const idSet = new Set(ids)
  let protectedBinRefs = new Set()
  let protectedBinRefsOk = true
  let damagedBinItems = []
  try {
    const binRefs = await collectProtectedBinRefs(roots, entry.binItemId)
    protectedBinRefs = binRefs.keys
    damagedBinItems = binRefs.damaged
  } catch (error) {
    protectedBinRefsOk = false
    warnings.push({ step: 'bin-state', message: describeError(error) })
  }
  let snapshots = []
  try { snapshots = await listSnapshots(ctx) } catch (error) { warnings.push({ step: 'list', message: describeError(error) }) }
  const map = snapshotMap(snapshots)

  if (typeof entry.binPayloadDirectory === 'string') {
    try {
      const measured = await measurePath(entry.binPayloadDirectory)
      if (measured.exists) {
        await removePath(entry.binPayloadDirectory)
        report.logs += measured.bytes
      }
    } catch (error) {
      warnings.push({ step: 'bin-payload', message: describeError(error) })
    }
  }

  for (const id of ids) {
    try {
      const directory = await locateSessionDirectory(roots, id, map.get(id))
      if (directory !== undefined) {
        const measured = await measurePath(directory)
        await removePath(directory)
        report.logs += measured.bytes
      }
    } catch (error) {
      warnings.push({ step: 'log', id, message: describeError(error) })
    }
  }

  let projectionTable
  try {
    projectionTable = service(ctx, 'storageDomain')?.get?.('session_projcache')?.table?.('sessions')
  } catch {}
  for (const id of ids) {
    const file = projectionFile(roots, id)
    try {
      const measured = await measurePath(file)
      if (typeof projectionTable?.delete === 'function') {
        try { await projectionTable.delete(id) } catch (error) {
          warnings.push({ step: 'projection-domain', id, message: describeError(error) })
        }
      }
      if (await pathExists(file)) await removePath(file)
      report.projection += measured.bytes
    } catch (error) {
      warnings.push({ step: 'projection-cache', id, message: describeError(error) })
    }
  }

  const registry = service(ctx, 'workspaceRegistry')
  try {
    const list = typeof registry?.list === 'function' ? registry.list() : []
    for (const workspace of list) {
      if (typeof workspace?.detachSession !== 'function') continue
      for (const id of ids) {
        try { await workspace.detachSession(id) } catch (error) {
          warnings.push({ step: 'workspace-member', id, message: describeError(error) })
        }
      }
    }
  } catch (error) {
    warnings.push({ step: 'workspace-list', message: describeError(error) })
  }
  for (const id of ids) {
    for (const [method, step] of [['unarchiveSession', 'unarchive'], ['unpinSession', 'unpin']]) {
      try {
        if (typeof registry?.[method] === 'function') await registry[method](id)
      } catch (error) {
        warnings.push({ step, id, message: describeError(error) })
      }
    }
  }

  try {
    const result = await purgeContextCache(roots, idSet, true)
    report.contextCache += result.bytes
  } catch (error) {
    warnings.push({ step: 'context-cache', message: describeError(error) })
  }

  for (const root of roots.spillRoots) {
    for (const id of ids) {
      const target = path.join(root, spillDirectoryName(id))
      try {
        const measured = await measurePath(target)
        if (measured.exists) {
          await removePath(target)
          report.spill += measured.bytes
        }
      } catch (error) {
        warnings.push({ step: 'spill', id, message: describeError(error) })
      }
    }
  }

  try {
    if (protectedBinRefsOk) {
      if (damagedBinItems.length > 0 && Array.isArray(entry.candidateRefs) && entry.candidateRefs.length > 0) {
        // A damaged manifest may reference any attachment. Fail closed for
        // attachments only: everything else is still cleaned, the entry is
        // reported incomplete and stays queued for a later retry.
        warnings.push({
          step: 'bin-state',
          code: 'bin-item-damaged',
          message: `Attachments were kept because ${damagedBinItems.length} recycle-bin entr${damagedBinItems.length === 1 ? 'y has a damaged manifest' : 'ies have damaged manifests'} and cannot be checked for shared references`,
        })
      } else {
        const removed = await safeRemoveAttachments(ctx, roots, idSet, entry.candidateRefs, protectedBinRefs)
        report.attachments += removed.bytes
        removedKeys.push(...removed.removedKeys)
        keptSharedKeys.push(...removed.keptSharedKeys)
        for (const warning of removed.warnings) warnings.push(warning)
      }
    }
  } catch (error) {
    warnings.push({ step: 'attachments', message: describeError(error) })
  }

  if (entry.clearImageCache === true && validImageCacheRoot(entry.imageCacheRoot)) {
    try {
      const measured = await measurePath(entry.imageCacheRoot)
      if (measured.exists) {
        await removePath(entry.imageCacheRoot)
        report.imageCache += measured.bytes
      }
    } catch (error) {
      warnings.push({ step: 'image-cache', message: describeError(error) })
    }
  }

  // Verify all durable references, including in-memory storage-domain tables.
  let fresh = []
  try { fresh = await listSnapshots(ctx) } catch (error) {
    warnings.push({ step: 'verify-list', message: describeError(error) })
  }
  const freshMap = snapshotMap(fresh)
  if (typeof entry.binPayloadDirectory === 'string' && await pathExists(entry.binPayloadDirectory)) {
    residual.push({ code: 'bin-payload' })
  }
  for (const id of ids) {
    if (freshMap.has(id)) residual.push({ code: 'log-listed', id })
    try {
      const dir = await locateSessionDirectory(roots, id, freshMap.get(id))
      if (dir !== undefined && await pathExists(dir)) residual.push({ code: 'log-directory', id })
    } catch (error) {
      warnings.push({ step: 'verify-log', id, message: describeError(error) })
    }
    try {
      if (await pathExists(projectionFile(roots, id))) residual.push({ code: 'projection-file', id })
      if (proxyGet(projectionTable, id) !== undefined) residual.push({ code: 'projection-record', id })
    } catch (error) {
      warnings.push({ step: 'verify-projection', id, message: describeError(error) })
    }
    for (const root of roots.spillRoots) {
      if (await pathExists(path.join(root, spillDirectoryName(id)))) residual.push({ code: 'spill-directory', id })
    }
  }
  try {
    const contextLeft = await purgeContextCache(roots, idSet, false)
    if (contextLeft.entries > 0) residual.push({ code: 'context-cache' })
  } catch (error) {
    warnings.push({ step: 'verify-context', message: describeError(error) })
  }
  const metadata = countWorkspaceReferences(ctx, ids)
  if (metadata.workspaces > 0) residual.push({ code: 'workspace-membership' })
  if (metadata.archiveAndPin > 0) residual.push({ code: 'workspace-archive-or-pin' })
  for (const key of removedKeys) {
    const info = (entry.candidateRefs ?? []).map(canonicalCandidate).find((candidate) => candidate?.key === key)
    if (info === undefined) continue
    const resolved = attachmentPaths(ctx, info)
    if (!resolved.ok) { residual.push({ code: 'attachment-unverifiable', key }); continue }
    for (const target of resolved.removePaths) {
      if (await pathExists(target)) residual.push({ code: 'attachment-file', key })
    }
  }
  if (entry.clearImageCache === true && validImageCacheRoot(entry.imageCacheRoot)
    && await pathExists(entry.imageCacheRoot)) {
    const remaining = await measurePath(entry.imageCacheRoot)
    if (remaining.exists) residual.push({ code: 'image-cache' })
  }

  const bytes = Object.values(report).reduce((sum, value) => sum + value, 0)
  return { complete: warnings.length === 0 && residual.length === 0, report, freedBytes: bytes, warnings, residual }
}

function originalDirectoryFor(roots, item) {
  const directory = path.resolve(roots.sessionsRoot, item.originalDirectory)
  if (!isInside(roots.sessionsRoot, directory) || path.basename(directory) !== item.sessionId) {
    throw new PurgeError(500, 'bin-corrupt', 'The recycle-bin item has an invalid original directory')
  }
  return directory
}

async function finishBinRemoval(ctx, roots, item) {
  const warnings = []
  const id = item.sessionId
  try {
    const directory = await locateSessionDirectory(roots, id)
    if (directory !== undefined) await removePath(directory)
  } catch (error) {
    warnings.push({ step: 'bin-log', id, message: describeError(error) })
  }
  let projectionTable
  try {
    projectionTable = service(ctx, 'storageDomain')?.get?.('session_projcache')?.table?.('sessions')
  } catch {}
  try {
    if (typeof projectionTable?.delete === 'function') {
      try { await projectionTable.delete(id) } catch (error) {
        warnings.push({ step: 'projection-domain', id, message: describeError(error) })
      }
    }
    const file = projectionFile(roots, id)
    if (await pathExists(file)) await removePath(file)
  } catch (error) {
    warnings.push({ step: 'projection-cache', id, message: describeError(error) })
  }
  const registry = service(ctx, 'workspaceRegistry')
  try {
    const list = typeof registry?.list === 'function' ? registry.list() : []
    for (const workspace of list) {
      if (typeof workspace?.detachSession !== 'function') continue
      try { await workspace.detachSession(id) } catch (error) {
        warnings.push({ step: 'workspace-member', id, message: describeError(error) })
      }
    }
  } catch (error) {
    warnings.push({ step: 'workspace-list', message: describeError(error) })
  }
  for (const [method, step] of [['unarchiveSession', 'unarchive'], ['unpinSession', 'unpin']]) {
    try {
      if (typeof registry?.[method] === 'function') await registry[method](id)
    } catch (error) {
      warnings.push({ step, id, message: describeError(error) })
    }
  }
  try {
    await purgeContextCache(roots, new Set([id]), true)
  } catch (error) {
    warnings.push({ step: 'context-cache', id, message: describeError(error) })
  }
  return warnings
}

async function stageBinItem(ctx, roots, snapshots, id, itemId, title, now, retentionMs, plan) {
  const snapshot = snapshotMap(snapshots).get(id)
  const directory = await locateSessionDirectory(roots, id, snapshot)
  if (directory === undefined) throw new PurgeError(409, 'bin-requires-log', 'Only a conversation with a stored session log can be moved to the recycle bin')
  const directoryStat = await measurePath(directory)
  const sourceProjection = projectionFile(roots, id)
  const projectionStat = await measurePath(sourceProjection)
  const stagingDirectory = path.join(binRootDirectory(roots), `.staging-${itemId}`)
  await fs.mkdir(stagingDirectory, { recursive: true })
  await copyDirectoryVerified(directory, path.join(stagingDirectory, 'payload', id))
  let projectionExisted = false
  const stagedProjection = path.join(stagingDirectory, 'projection', `${id}.json`)
  if (projectionStat.exists) {
    await fs.mkdir(path.dirname(stagedProjection), { recursive: true })
    await fs.copyFile(sourceProjection, stagedProjection)
    projectionExisted = true
  } else {
    try {
      const table = service(ctx, 'storageDomain')?.get?.('session_projcache')?.table?.('sessions')
      const record = proxyGet(table, id)
      if (record !== undefined) {
        await fs.mkdir(path.dirname(stagedProjection), { recursive: true })
        await fs.writeFile(stagedProjection, JSON.stringify({ version: 1, record }), 'utf8')
        projectionExisted = true
      }
    } catch {}
  }
  const workspace = workspaceStateForSession(ctx, id)
  const candidateRefs = plan.attachmentsPlan.allCandidatesBySession?.get(id) ?? []
  const item = {
    version: 1,
    id: itemId,
    state: 'binned',
    sessionId: id,
    title,
    deletedAt: now,
    expiresAt: now + retentionMs,
    sizeBytes: directoryStat.bytes + projectionStat.bytes,
    originalDirectory: path.relative(roots.sessionsRoot, directory),
    cwd: typeof snapshot?.header?.cwd === 'string' ? snapshot.header.cwd : undefined,
    workspaceIds: workspace.workspaceIds,
    archived: workspace.archived,
    pinned: workspace.pinned,
    candidateRefs,
    projectionExisted,
    originalRemoved: false,
    metadataCleaned: false,
  }
  await writeAtomic(path.join(stagingDirectory, 'item.json'), JSON.stringify(item))
  return { item, stagingDirectory, finalDirectory: binItemDirectory(roots, item.id) }
}

async function stageBinItemsForPlan(ctx, roots, plan, now, settings) {
  const snapshots = await listSnapshots(ctx)
  const titleById = new Map()
  for (const entry of plan.roots) titleById.set(entry.id, entry.title)
  for (const entry of plan.descendants) titleById.set(entry.id, entry.title)
  const prepared = []
  try {
    for (const id of plan.selectedIds) {
      const itemId = randomUUID()
      prepared.push(await stageBinItem(ctx, roots, snapshots, id, itemId, titleById.get(id) ?? id, now, settings.retentionMs, plan))
    }
  } catch (error) {
    for (const stage of prepared) await removePath(stage.stagingDirectory).catch(() => {})
    if (error instanceof PurgeError) throw error
    throw new PurgeError(500, 'bin-stage-failed', `Could not copy the conversation into the recycle bin: ${describeError(error)}`)
  }
  await fs.mkdir(binRootDirectory(roots), { recursive: true })
  const published = []
  try {
    for (const stage of prepared) {
      await fs.rename(stage.stagingDirectory, stage.finalDirectory)
      published.push(stage)
    }
  } catch (error) {
    for (const stage of prepared) await removePath(stage.stagingDirectory).catch(() => {})
    for (const stage of published) await removePath(stage.finalDirectory).catch(() => {})
    throw new PurgeError(500, 'bin-publish-failed', `Could not publish the recycle-bin item: ${describeError(error)}`)
  }
  const items = []
  const warnings = []
  for (const stage of published) {
    const stepWarnings = await finishBinRemoval(ctx, roots, stage.item)
    warnings.push(...stepWarnings)
    let logGone = false
    try { logGone = await locateSessionDirectory(roots, stage.item.sessionId) === undefined } catch {}
    const next = { ...stage.item, originalRemoved: logGone, metadataCleaned: logGone && stepWarnings.length === 0 }
    await writeBinItem(roots, next)
    items.push(next)
  }
  return { items, warnings }
}

async function attachRestoredSessionToWorkspace(ctx, item, warnings) {
  const registry = service(ctx, 'workspaceRegistry')
  if (registry === undefined) {
    warnings.push({ step: 'workspace-restore', id: item.sessionId, message: 'workspaceRegistry is not mounted' })
    return
  }
  const id = item.sessionId
  const list = typeof registry.list === 'function' ? registry.list() : []
  let attachedCount = 0
  const attachTo = async (workspace) => {
    if (workspace === undefined || typeof workspace.attachSession !== 'function') return false
    try {
      await workspace.attachSession(id)
      attachedCount += 1
      return true
    } catch (error) {
      warnings.push({ step: 'workspace-restore', id, message: describeError(error) })
      return false
    }
  }
  const wanted = [...new Set((Array.isArray(item.workspaceIds) ? item.workspaceIds : []).filter((entry) => typeof entry === 'string'))]
  for (const workspaceId of wanted) {
    const workspace = list.find((entry) => entry?.id === workspaceId)
    if (workspace === undefined) {
      warnings.push({ step: 'workspace-restore', id, message: 'An original workspace is no longer available' })
      continue
    }
    await attachTo(workspace)
  }
  if (attachedCount === 0 && typeof item.cwd === 'string') {
    for (const matching of list.filter((entry) => entry?.path === item.cwd)) await attachTo(matching)
    if (attachedCount === 0 && typeof registry.create === 'function') {
      try {
        const created = await registry.create(item.cwd)
        await attachTo(created)
      } catch (error) {
        warnings.push({ step: 'workspace-restore', id, message: describeError(error) })
      }
    }
  }
  if (attachedCount === 0) {
    warnings.push({ step: 'workspace-restore', id, message: 'The original workspace could not be reattached' })
    return
  }
  if (item.archived === true) {
    if (typeof registry.archiveSession === 'function') {
      try { await registry.archiveSession(id) } catch (error) {
        warnings.push({ step: 'archive-restore', id, message: describeError(error) })
      }
    } else {
      warnings.push({ step: 'archive-restore', id, message: 'workspaceRegistry.archiveSession is not available' })
    }
  }
  // Archive and pin are independent flags. Restore both when both were set;
  // pin after archive because archiving may clear the pin in some hosts.
  if (item.pinned === true) {
    if (typeof registry.pinSession === 'function') {
      try { await registry.pinSession(id) } catch (error) {
        warnings.push({ step: 'pin-restore', id, message: describeError(error) })
      }
    } else {
      warnings.push({ step: 'pin-restore', id, message: 'workspaceRegistry.pinSession is not available' })
    }
  }
}

async function restoreBinItemUnlocked(ctx, roots, item, activeRestoreTemps = new Set()) {
  if (item.state === 'restored') throw new PurgeError(404, 'bin-item-not-found', 'Recycle-bin item was not found')
  const id = item.sessionId
  const originalDirectory = originalDirectoryFor(roots, item)
  let listed = false
  try { listed = (await listSnapshots(ctx)).some((snapshot) => snapshotId(snapshot) === id) } catch {}
  if (await pathExists(originalDirectory) || listed) {
    throw new PurgeError(409, 'restore-conflict', 'A conversation with this id already exists')
  }
  const payload = binPayloadDirectory(roots, item)
  if (!await pathExists(payload)) throw new PurgeError(409, 'bin-payload-missing', 'The recycle-bin copy is missing')
  await fs.mkdir(path.dirname(originalDirectory), { recursive: true })
  const temporary = path.join(path.dirname(originalDirectory), `.restore-${id}-${randomUUID()}`)
  activeRestoreTemps.add(temporary)
  try {
    await copyDirectoryVerified(payload, temporary)
    await fs.rename(temporary, originalDirectory)
  } catch (error) {
    await removePath(temporary).catch(() => {})
    if (await pathExists(originalDirectory)) throw new PurgeError(409, 'restore-conflict', 'A conversation with this id already exists')
    throw new PurgeError(500, 'restore-copy-failed', `Could not restore the session log: ${describeError(error)}`)
  } finally {
    activeRestoreTemps.delete(temporary)
  }
  const warnings = []
  if (item.projectionExisted === true) {
    const source = binProjectionFile(roots, item)
    try {
      const parsed = JSON.parse(await fs.readFile(source, 'utf8'))
      const record = parsed !== null && typeof parsed === 'object' && 'record' in parsed && 'version' in parsed
        ? parsed.record
        : parsed
      let restored = false
      try {
        const table = service(ctx, 'storageDomain')?.get?.('session_projcache')?.table?.('sessions')
        if (typeof table?.put === 'function') {
          await table.put(id, record)
          // Confirm the durable cache document actually landed. If the
          // storage-domain write was a no-op or was coalesced/removed by a
          // concurrent cache event, the snapshot copy below is authoritative.
          restored = await pathExists(projectionFile(roots, id))
        }
      } catch (error) {
        warnings.push({ step: 'projection-restore', id, message: describeError(error) })
      }
      if (!restored) {
        try {
          await fs.mkdir(path.dirname(projectionFile(roots, id)), { recursive: true })
          await fs.copyFile(source, projectionFile(roots, id))
        } catch (error) {
          warnings.push({ step: 'projection-restore', id, message: describeError(error) })
        }
      }
    } catch (error) {
      warnings.push({ step: 'projection-restore', id, message: describeError(error) })
    }
  }
  await attachRestoredSessionToWorkspace(ctx, item, warnings)
  await writeBinItem(roots, { ...item, state: 'restored', restoredAt: Date.now() })
  try { await fs.rm(binItemDirectory(roots, item.id), { recursive: true, force: true, maxRetries: 3, retryDelay: 80 }) } catch {}
  return { ok: true, binId: item.id, sessionId: id, warnings }
}

const RESTORE_TEMP_RE = /^\.restore-([A-Za-z0-9][A-Za-z0-9._-]{0,127})-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/** Remove only crash leftovers that match this plugin's exact restore temp naming. */
async function cleanupRestoreTemps(roots, { active = new Set(), restoringIds = new Set() } = {}) {
  let removed = 0
  const directories = [roots.sessionsRoot]
  try {
    for (const entry of await fs.readdir(roots.sessionsRoot, { withFileTypes: true })) {
      if (entry.isDirectory()) directories.push(path.join(roots.sessionsRoot, entry.name))
    }
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
  }
  for (const directory of directories) {
    let entries
    try {
      entries = await fs.readdir(directory, { withFileTypes: true })
    } catch (error) {
      if (directory === roots.sessionsRoot) throw error
      continue
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || !entry.name.startsWith('.restore-')) continue
      const match = RESTORE_TEMP_RE.exec(entry.name)
      if (match === null) continue
      const id = match[1]
      if (!SESSION_ID_RE.test(id)) continue
      const target = path.join(directory, entry.name)
      if (!isInside(roots.sessionsRoot, target)) continue
      if (active.has(target) || restoringIds.has(id)) continue
      try {
        if (await removePath(target)) removed += 1
      } catch {}
    }
  }
  return removed
}

async function reconcileBinState(ctx, roots, options = {}) {
  const binRoot = binRootDirectory(roots)
  let entries = []
  try { entries = await fs.readdir(binRoot, { withFileTypes: true }) } catch (error) {
    if (error?.code === 'ENOENT') {
      let removedTemps = 0
      try { removedTemps = await cleanupRestoreTemps(roots, { active: options.activeRestoreTemps ?? new Set() }) } catch {}
      return { fixed: 0, restoredIds: [], removedTemps }
    }
    throw error
  }
  for (const entry of entries) {
    if (entry.isDirectory() && entry.name.startsWith('.staging-')) {
      await removePath(path.join(binRoot, entry.name)).catch(() => {})
    }
  }
  const items = await readBinItems(roots, { includeRestoring: true })
  let fixed = 0
  const restoredIds = []
  const restoringIds = new Set(items.filter((item) => item.state === 'restoring').map((item) => item.sessionId))
  for (const item of items) {
    if (item.state === 'restoring') {
      let originalExists = false
      try { originalExists = await pathExists(originalDirectoryFor(roots, item)) } catch {}
      if (originalExists) {
        await writeBinItem(roots, { ...item, state: 'restored', restoredAt: Date.now() })
        try { await fs.rm(binItemDirectory(roots, item.id), { recursive: true, force: true, maxRetries: 3, retryDelay: 80 }) } catch {}
        restoredIds.push(item.sessionId)
      } else {
        await writeBinItem(roots, { ...item, state: 'binned' })
      }
      restoringIds.delete(item.sessionId)
      fixed += 1
      continue
    }
    if (item.state !== 'binned') continue
    if (!item.originalRemoved || !item.metadataCleaned) {
      let warnings = []
      try { warnings = await finishBinRemoval(ctx, roots, item) } catch (error) {
        warnings = [{ step: 'bin-reconcile', message: describeError(error) }]
      }
      let logGone = false
      try { logGone = await locateSessionDirectory(roots, item.sessionId) === undefined } catch {}
      await writeBinItem(roots, { ...item, originalRemoved: logGone, metadataCleaned: logGone && warnings.length === 0 })
      fixed += 1
    }
  }
  let removedTemps = 0
  try {
    removedTemps = await cleanupRestoreTemps(roots, { active: options.activeRestoreTemps ?? new Set(), restoringIds })
  } catch {}
  return { fixed, restoredIds, removedTemps }
}

function recordBinPurgeFailure(result, now) {
  const attempts = (Number.isFinite(result.purgeAttempts) ? result.purgeAttempts : 0) + 1
  return { purgeAttempts: attempts, lastPurgeAttemptAt: now, nextPurgeAttemptAt: now + retryDelayMs(attempts), lastFailureCodes: failureCodes(result) }
}

async function purgeBinItemUnlocked(ctx, roots, item, { forget, now = Date.now() } = {}) {
  const payloadDirectory = binPayloadDirectory(roots, item)
  let projectionBytes = 0
  try {
    const measuredProjection = await measurePath(path.join(binItemDirectory(roots, item.id), 'projection'))
    if (measuredProjection.exists) projectionBytes = measuredProjection.bytes
  } catch {}
  const candidateRefs = item.candidateRefs
  const hasImages = Array.isArray(candidateRefs) && candidateRefs.some((candidate) => candidate?.kind === 'image')
  const entry = {
    id: item.id,
    rootId: item.sessionId,
    ids: [item.sessionId],
    candidateRefs,
    clearImageCache: hasImages,
    imageCacheRoot: roots.imageCacheRoot,
    binItemId: item.id,
    binPayloadDirectory: payloadDirectory,
    createdAt: new Date(item.deletedAt).toISOString(),
  }
  const result = await cleanupEntry(ctx, roots, entry)
  result.purgeAttempts = Number.isFinite(item.purgeAttempts) ? item.purgeAttempts : 0
  if (result.complete && typeof forget === 'function') {
    const forgotten = await forget([item.sessionId])
    if (!forgotten?.ok) {
      result.complete = false
      if (forgotten?.warning) result.warnings.push(forgotten.warning)
    }
  }
  if (result.complete) {
    try {
      await fs.rm(binItemFile(roots, item.id), { force: true })
      await fs.rm(binItemDirectory(roots, item.id), { recursive: true, force: true, maxRetries: 4, retryDelay: 90 })
      result.freedBytes += projectionBytes
    } catch (error) {
      result.complete = false
      result.warnings.push({ step: 'bin-remove', message: describeError(error) })
    }
  }
  return result
}

function binPublicItem(item, now = Date.now()) {
  return {
    id: item.id,
    sessionId: item.sessionId,
    title: item.title,
    deletedAt: item.deletedAt,
    expiresAt: item.expiresAt,
    sizeBytes: item.sizeBytes,
    expired: item.expiresAt <= now,
  }
}

function binPublicDamaged(entry) {
  return {
    id: entry.id,
    damaged: true,
    code: 'bin-item-damaged',
    reason: entry.reason,
    sizeBytes: entry.sizeBytes ?? 0,
    message: 'This recycle-bin entry has a damaged or missing manifest. It is quarantined: it was not modified, restored or deleted.',
  }
}

function planCandidateRefs(plan) {
  const candidates = new Map()
  const groups = plan.attachmentsPlan?.allCandidatesBySession
  if (groups instanceof Map) {
    for (const refs of groups.values()) {
      for (const candidate of refs) {
        const normalized = canonicalCandidate(candidate)
        if (normalized !== undefined) candidates.set(normalized.key, normalized)
      }
    }
  }
  return [...candidates.values()]
}

export function createPurgeManager(ctx, options = {}) {
  let tail = Promise.resolve()
  let rootsPromise
  let hidden = new Set()
  let hiddenInitialized = false
  const hiddenFile = (roots) => path.join(roots.dataDir, 'hidden.json')
  const writeHidden = async (roots) => {
    if (hidden.size === 0) {
      await fs.rm(hiddenFile(roots), { force: true })
      return
    }
    await writeAtomic(hiddenFile(roots), JSON.stringify({ version: 1, ids: [...hidden] }))
  }
  const loadHidden = async (roots) => {
    if (hiddenInitialized) return
    hiddenInitialized = true
    try {
      const parsed = JSON.parse(await fs.readFile(hiddenFile(roots), 'utf8'))
      if (parsed?.version === 1 && Array.isArray(parsed.ids)) {
        for (const id of parsed.ids) {
          // A tombstone only needs to hide an Agent that is still resident after
          // its files were removed. A fresh process has no such Agent, so drop
          // the tombstone and leave no state behind.
          if (typeof id === 'string' && SESSION_ID_RE.test(id) && isResident(ctx, id)) hidden.add(id)
        }
      }
    } catch (error) {
      if (error?.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error
    }
    await writeHidden(roots)
  }
  const getRoots = () => {
    rootsPromise ??= (async () => {
      const roots = options.roots !== undefined
        ? {
          ...options.roots,
          spillRoots: [...new Set((options.roots.spillRoots ?? []).map((entry) => path.resolve(String(entry))))],
        }
        : await defaultRoots(ctx, options.config ?? {}, await listSnapshots(ctx))
      await loadHidden(roots)
      return roots
    })()
    return rootsPromise
  }
  const exclusive = (operation) => {
    const run = tail.then(operation, operation)
    tail = run.catch(() => {})
    return run
  }

  const activeRestoreTemps = new Set()
  const hookConfig = options.config ?? {}
  const injectedForget = typeof options.onSessionsForgotten === 'function'
    ? options.onSessionsForgotten
    : typeof options.forgetSessionHook === 'function' ? options.forgetSessionHook : undefined
  const hookTimeoutMs = Number.isFinite(options.hookTimeoutMs) && options.hookTimeoutMs > 0
    ? options.hookTimeoutMs
    : Number.isFinite(hookConfig.forgetSessionHookTimeoutMs) && hookConfig.forgetSessionHookTimeoutMs > 0
      ? hookConfig.forgetSessionHookTimeoutMs
      : FORGET_HOOK_TIMEOUT_MS
  let hookFunctionPromise

  async function resolveForgetFunction() {
    if (injectedForget !== undefined) return injectedForget
    const spec = hookConfig.forgetSessionHook
    if (spec === undefined || spec === null || spec === '') return undefined
    if (typeof spec !== 'string') throw new Error('forgetSessionHook must be a module path')
    if (hookFunctionPromise === undefined) {
      hookFunctionPromise = (async () => {
        const resolved = spec.startsWith('file:') ? fileURLToPath(spec) : path.resolve(spec)
        const loaded = await import(pathToFileURL(resolved).href)
        const candidate = typeof loaded.default === 'function' ? loaded.default
          : typeof loaded.forgetSessions === 'function' ? loaded.forgetSessions
            : typeof loaded.forgetSession === 'function' ? loaded.forgetSession
              : typeof loaded.default?.forgetSessions === 'function' ? loaded.default.forgetSessions
                : typeof loaded.default?.forgetSession === 'function' ? loaded.default.forgetSession
                : undefined
        if (candidate === undefined) throw new Error('forgetSessionHook module does not export a forgetSessions(sessionIds) function')
        return candidate
      })()
      hookFunctionPromise.catch(() => { hookFunctionPromise = undefined })
    }
    return hookFunctionPromise
  }

  /**
   * Optional integration point run only after permanent deletion succeeded.
   * The hook receives the exact session ids that were just permanently
   * removed. Without configuration it is a no-op returning { ok: true }.
   */
  async function forgetSessions(ids) {
    const list = [...new Set((ids ?? []).filter((id) => typeof id === 'string'))]
    if (list.length === 0) return { ok: true }
    let fn
    try {
      fn = await resolveForgetFunction()
    } catch (error) {
      return {
        ok: false,
        warning: {
          step: 'forget-session-hook',
          code: 'hook-failed',
          sessionIds: list,
          message: `The forgetSessionHook could not be loaded: ${describeError(error)}`,
        },
      }
    }
    if (fn === undefined) return { ok: true }
    let timer
    try {
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('forgetSessionHook timed out')), hookTimeoutMs)
        timer.unref?.()
      })
      await Promise.race([Promise.resolve().then(() => fn(list)), timeout])
      return { ok: true }
    } catch (error) {
      return {
        ok: false,
        warning: {
          step: 'forget-session-hook',
          code: 'hook-failed',
          sessionIds: list,
          message: `The forgetSessionHook failed: ${describeError(error)}`,
        },
      }
    } finally {
      if (timer !== undefined) clearTimeout(timer)
    }
  }

  async function retryPendingUnlocked(roots, { now = Date.now(), force = false } = {}) {
    let loaded
    try {
      loaded = await loadJournal(roots)
    } catch (error) {
      if (error instanceof PurgeError && error.code === 'journal-unreadable') {
        return { entries: 0, cleaned: 0, remaining: 0, journalError: { code: error.code, message: error.message } }
      }
      throw error
    }
    const entries = loaded.entries
    const warnings = loaded.quarantined ? [loaded.quarantined] : []
    if (entries.length === 0) {
      return warnings.length > 0 ? { entries: 0, cleaned: 0, remaining: 0, warnings } : { entries: 0, cleaned: 0, remaining: 0 }
    }
    const kept = []
    let cleaned = 0
    let deferred = 0
    let exhausted = 0
    const failures = []
    for (const entry of entries) {
      const attempts = Number.isFinite(entry.attempts) ? entry.attempts : 0
      if (!force && (attempts >= MAX_PENDING_AUTO_ATTEMPTS
        || (typeof entry.nextAttemptAt === 'number' && entry.nextAttemptAt > now))) {
        kept.push(entry)
        deferred += 1
        if (attempts >= MAX_PENDING_AUTO_ATTEMPTS) exhausted += 1
        continue
      }
      const blocked = (await activityBlockers(ctx, entry.ids)).length > 0
      if (blocked) {
        kept.push(entry)
        deferred += 1
        continue
      }
      let result
      try {
        result = await cleanupEntry(ctx, roots, entry)
      } catch (error) {
        result = { complete: false, warnings: [{ step: 'cleanup', message: describeError(error) }], residual: [] }
      }
      if (result.complete) {
        const forgotten = await forgetSessions(entry.ids)
        if (!forgotten.ok) {
          result.complete = false
          if (forgotten.warning) result.warnings.push(forgotten.warning)
        }
      }
      if (result.complete) {
        cleaned += 1
        continue
      }
      const updated = withPendingRetry(entry, result, now)
      kept.push(updated)
      failures.push({
        id: entry.id,
        sessionIds: entry.ids,
        attempts: updated.attempts,
        warnings: (result.warnings ?? []).slice(0, 4),
        residual: (result.residual ?? []).slice(0, 4),
      })
    }
    await writeJournal(roots, kept)
    const result = { entries: entries.length, cleaned, remaining: kept.length }
    if (deferred > 0) result.deferred = deferred
    if (exhausted > 0) result.exhausted = exhausted
    if (warnings.length > 0) result.warnings = warnings
    if (failures.length > 0) result.failures = failures
    return result
  }

  async function reconcileUnlocked(roots) {
    const result = await reconcileBinState(ctx, roots, { activeRestoreTemps })
    let hiddenChanged = false
    for (const id of result.restoredIds ?? []) {
      if (hidden.delete(id)) hiddenChanged = true
    }
    if (hiddenChanged) await writeHidden(roots)
    return result
  }

  async function purgeExpiredUnlocked(roots, now, { force = false } = {}) {
    const { items, damaged } = await scanBinItems(roots)
    let purged = 0
    let failed = 0
    let deferred = 0
    let freedBytes = 0
    const results = []
    for (const item of items) {
      if (item.expiresAt > now) continue
      const attempts = Number.isFinite(item.purgeAttempts) ? item.purgeAttempts : 0
      if (!force && (attempts >= MAX_PENDING_AUTO_ATTEMPTS
        || (typeof item.nextPurgeAttemptAt === 'number' && item.nextPurgeAttemptAt > now))) {
        deferred += 1
        results.push({ binId: item.id, sessionId: item.sessionId, complete: false, deferred: true })
        continue
      }
      try {
        const result = await purgeBinItemUnlocked(ctx, roots, item, { forget: forgetSessions, now })
        if (result.complete) {
          purged += 1
          freedBytes += result.freedBytes
        } else {
          failed += 1
          try {
            if (await pathExists(binItemFile(roots, item.id))) {
              await writeBinItem(roots, { ...item, ...recordBinPurgeFailure(result, now) })
            }
          } catch {}
        }
        results.push({ binId: item.id, sessionId: item.sessionId, complete: result.complete, freedBytes: result.freedBytes })
      } catch (error) {
        failed += 1
        const failure = { complete: false, warnings: [{ step: 'bin-purge', message: describeError(error) }], residual: [] }
        try {
          if (await pathExists(binItemFile(roots, item.id))) {
            await writeBinItem(roots, { ...item, ...recordBinPurgeFailure(failure, now) })
          }
        } catch {}
        results.push({ binId: item.id, sessionId: item.sessionId, complete: false, error: describeError(error) })
      }
    }
    const summary = { purged, failed, freedBytes, results }
    if (deferred > 0) summary.deferred = deferred
    if (damaged.length > 0) summary.damagedSkipped = damaged.length
    return summary
  }

  async function inspect(rootId, includeDescendants = false) {
    return exclusive(async () => {
      const roots = await getRoots()
      const retry = await retryPendingUnlocked(roots)
      await reconcileUnlocked(roots)
      const plan = await buildPlan(ctx, roots, rootId, includeDescendants === true)
      const result = { ...publicPlan(plan), retention: await readRetentionSettings(roots) }
      const warnings = [...(retry.warnings ?? [])]
      if (retry.journalError) warnings.push({ code: retry.journalError.code, message: retry.journalError.message })
      if (warnings.length > 0) result.warnings = warnings
      return result
    })
  }

  async function inspectBatch(sessionIds, includeDescendants = false) {
    return exclusive(async () => {
      const roots = await getRoots()
      const retry = await retryPendingUnlocked(roots)
      await reconcileUnlocked(roots)
      const plan = await buildPlanForSelection(ctx, roots, normalizeSelectionIds(sessionIds), includeDescendants === true)
      const result = { ...publicPlan(plan), retention: await readRetentionSettings(roots) }
      const warnings = [...(retry.warnings ?? [])]
      if (retry.journalError) warnings.push({ code: retry.journalError.code, message: retry.journalError.message })
      if (warnings.length > 0) result.warnings = warnings
      return result
    })
  }

  async function listForBatch() {
    return exclusive(async () => {
      const roots = await getRoots()
      await reconcileUnlocked(roots)
      const snapshots = await listSnapshots(ctx)
      const candidates = []
      for (const snapshot of snapshots) {
        const id = snapshotId(snapshot)
        const header = snapshot?.header
        if (typeof id !== 'string' || !SESSION_ID_RE.test(id) || hidden.has(id)) continue
        if (header?.origin === 'subagent' || header?.origin === 'side') continue
        const directory = await locateSessionDirectory(roots, id, snapshot)
        if (directory === undefined) continue
        const measured = await measurePath(directory)
        if (!measured.exists) continue
        candidates.push({
          id,
          bytes: measured.bytes,
          fallbackTitle: typeof header?.title === 'string' ? header.title : undefined,
        })
      }
      const titles = await readTitles(ctx, candidates.map((entry) => entry.id))
      const items = candidates.map((entry) => ({
        id: entry.id,
        title: titles.get(entry.id) ?? entry.fallbackTitle ?? entry.id,
        bytes: entry.bytes,
      })).sort((left, right) => left.title.localeCompare(right.title))
      return { ok: true, items, settings: await readRetentionSettings(roots) }
    })
  }

  async function deleteBatch(sessionIds, includeDescendants = false, mode = 'permanent') {
    return exclusive(async () => {
      const roots = await getRoots()
      const retry = await retryPendingUnlocked(roots)
      const retryWarnings = [...(retry.warnings ?? [])]
      if (retry.journalError) retryWarnings.push({ code: retry.journalError.code, message: retry.journalError.message })
      await reconcileUnlocked(roots)
      const plan = await buildPlanForSelection(ctx, roots, normalizeSelectionIds(sessionIds), includeDescendants === true)
      const details = { plan: publicPlan(plan) }
      if (!plan.exists) throw new PurgeError(404, 'session-not-found', 'No data was found for this conversation', details)
      if (plan.blockers.length > 0) {
        const running = plan.blockers.some((entry) => entry.reason === 'running')
        throw new PurgeError(409, running ? 'session-running' : 'session-active',
          running ? 'This conversation is still running' : 'This conversation still has unfinished work', details)
      }
      if (plan.issues.some((issue) => issue.code === 'bin-state-unreadable')) {
        throw new PurgeError(409, 'bin-state-unreadable', 'The recycle bin state could not be read', details)
      }
      if (!plan.attachmentsPlan.ok) {
        throw new PurgeError(409, 'attachment-scan-failed', 'Attachment references could not be verified', details)
      }
      if (!plan.canDelete) throw new PurgeError(409, 'delete-blocked', 'This conversation cannot be deleted', details)

      if (mode === 'bin') {
        const settings = await readRetentionSettings(roots)
        const now = Date.now()
        const staged = await stageBinItemsForPlan(ctx, roots, plan, now, settings)
        for (const item of staged.items) if (isResident(ctx, item.sessionId)) hidden.add(item.sessionId)
        await writeHidden(roots)
        for (const item of staged.items) {
          try { ctx.emit?.('api-session/removed', item.sessionId) } catch {}
        }
        const complete = staged.items.length === plan.selectedIds.length
          && staged.items.every((item) => item.originalRemoved && item.metadataCleaned)
          && staged.warnings.length === 0
        return {
          ok: true,
          mode: 'bin',
          complete,
          rootId: plan.rootId,
          deletedIds: plan.selectedIds,
          binIds: staged.items.map((item) => item.id),
          items: staged.items.map((item) => binPublicItem(item, now)),
          expiresAt: staged.items[0]?.expiresAt,
          retention: settings,
          freedBytes: 0,
          warnings: [...retryWarnings, ...staged.warnings],
          residual: [],
          notifications: staged.items.length,
        }
      }

      if (retry.journalError) {
        throw new PurgeError(409, 'journal-unreadable', retry.journalError.message, details)
      }
      let entries
      try {
        entries = await readJournal(roots)
      } catch (error) {
        if (error instanceof PurgeError) throw new PurgeError(error.status, error.code, error.message, details)
        throw error
      }
      if (entries.length >= MAX_PENDING_ENTRIES) {
        throw new PurgeError(409, 'pending-journal-full', 'Too many pending cleanup entries', details)
      }
      const entry = {
        id: randomUUID(),
        rootId: plan.rootId,
        ids: plan.selectedIds,
        candidateRefs: planCandidateRefs(plan),
        clearImageCache: plan.attachmentsPlan.imageCacheObjects > 0,
        imageCacheRoot: plan.attachmentsPlan.imageCacheRoot,
        createdAt: new Date().toISOString(),
      }
      await writeJournal(roots, [...entries, entry])
      const result = await cleanupEntry(ctx, roots, entry)
      if (result.complete) {
        const forgotten = await forgetSessions(entry.ids)
        if (!forgotten.ok) {
          result.complete = false
          if (forgotten.warning) result.warnings.push(forgotten.warning)
        }
      }
      const remainingEntries = entries.filter((item) => item.id !== entry.id)
      if (result.complete) await writeJournal(roots, remainingEntries)
      else await writeJournal(roots, [...remainingEntries, withPendingRetry(entry, result, Date.now())])
      for (const id of entry.ids) if (isResident(ctx, id)) hidden.add(id)
      await writeHidden(roots)
      let notifications = 0
      for (const id of entry.ids) {
        try {
          ctx.emit?.('api-session/removed', id)
          notifications += 1
        } catch {}
      }
      return {
        ok: true,
        mode: 'permanent',
        complete: result.complete,
        rootId: plan.rootId,
        deletedIds: entry.ids,
        freedBytes: result.freedBytes,
        breakdown: result.report,
        warnings: [...retryWarnings, ...result.warnings],
        residual: result.residual,
        notifications,
      }
    })
  }

  async function deleteSession(rootId, includeDescendants = false) {
    return deleteBatch([rootId], includeDescendants === true, 'permanent')
  }

  async function deleteToBin(rootId, includeDescendants = false) {
    return deleteBatch([rootId], includeDescendants === true, 'bin')
  }

  async function listBin(now = Date.now()) {
    return exclusive(async () => {
      const roots = await getRoots()
      await reconcileUnlocked(roots)
      const expired = await purgeExpiredUnlocked(roots, now)
      const { items, damaged } = await scanBinItems(roots)
      const settings = await readRetentionSettings(roots)
      const result = {
        ok: true,
        items: items.map((item) => binPublicItem(item, now)),
        damaged: damaged.map((entry) => binPublicDamaged(entry)),
        settings,
        now,
        totalBytes: items.reduce((sum, item) => sum + item.sizeBytes, 0),
        expiredPurged: expired.purged,
        expiredFailed: expired.failed,
      }
      if (expired.deferred > 0) result.expiredDeferred = expired.deferred
      if (expired.damagedSkipped > 0) result.damagedSkipped = expired.damagedSkipped
      if (settings.degraded === true) result.warnings = [settings.warning]
      return result
    })
  }

  async function restoreBin(binId) {
    return exclusive(async () => {
      const roots = await getRoots()
      await reconcileUnlocked(roots)
      await retryPendingUnlocked(roots)
      const now = Date.now()
      await purgeExpiredUnlocked(roots, now)
      const { items, damaged } = await scanBinItems(roots)
      const item = items.find((entry) => entry.id === binId)
      if (item === undefined) {
        if (damaged.some((entry) => entry.id === binId)) {
          throw new PurgeError(409, 'bin-item-damaged', 'This recycle-bin entry has a damaged or missing manifest. It was left untouched and cannot be restored or purged automatically; repair or export the plugin data folder manually.')
        }
        throw new PurgeError(404, 'bin-item-not-found', 'Recycle-bin item was not found')
      }
      if (item.expiresAt <= now) throw new PurgeError(409, 'bin-expired', 'This conversation has expired and is queued for permanent cleanup')
      const originalDirectory = originalDirectoryFor(roots, item)
      let conflict = await pathExists(originalDirectory)
      if (!conflict) {
        try { conflict = (await listSnapshots(ctx)).some((snapshot) => snapshotId(snapshot) === item.sessionId) } catch {}
      }
      if (conflict) throw new PurgeError(409, 'restore-conflict', 'A conversation with this id already exists')
      await writeBinItem(roots, { ...item, state: 'restoring' })
      try {
        const result = await restoreBinItemUnlocked(ctx, roots, { ...item, state: 'restoring' }, activeRestoreTemps)
        hidden.delete(item.sessionId)
        await writeHidden(roots)
        return result
      } catch (error) {
        try {
          if (await pathExists(originalDirectory)) {
            // The log copy was already written; keep the restored
            // conversation and retire the bin entry instead of leaving a
            // duplicate state that a later reconciliation could misread.
            await writeBinItem(roots, { ...item, state: 'restored', restoredAt: Date.now() })
            hidden.delete(item.sessionId)
            await writeHidden(roots)
            try { await fs.rm(binItemDirectory(roots, item.id), { recursive: true, force: true, maxRetries: 3, retryDelay: 80 }) } catch {}
          } else {
            await writeBinItem(roots, { ...item, state: 'binned' })
          }
        } catch {}
        throw error
      }
    })
  }

  async function purgeBin(binId) {
    return exclusive(async () => {
      const roots = await getRoots()
      await reconcileUnlocked(roots)
      const { items, damaged } = await scanBinItems(roots)
      const item = items.find((entry) => entry.id === binId)
      if (item === undefined) {
        if (damaged.some((entry) => entry.id === binId)) {
          throw new PurgeError(409, 'bin-item-damaged', 'This recycle-bin entry has a damaged or missing manifest. It was left untouched and cannot be restored or purged automatically; repair or export the plugin data folder manually.')
        }
        throw new PurgeError(404, 'bin-item-not-found', 'Recycle-bin item was not found')
      }
      if ((item.state ?? 'binned') !== 'binned') throw new PurgeError(409, 'bin-busy', 'The recycle-bin item is being restored')
      const now = Date.now()
      const result = await purgeBinItemUnlocked(ctx, roots, item, { forget: forgetSessions, now })
      if (!result.complete) {
        try {
          if (await pathExists(binItemFile(roots, item.id))) {
            await writeBinItem(roots, { ...item, ...recordBinPurgeFailure(result, now) })
          }
        } catch {}
      }
      return {
        ok: true,
        complete: result.complete,
        binId: item.id,
        sessionId: item.sessionId,
        freedBytes: result.freedBytes,
        breakdown: result.report,
        warnings: result.warnings,
        residual: result.residual,
      }
    })
  }

  async function purgeExpired(now = Date.now()) {
    return exclusive(async () => {
      const roots = await getRoots()
      await reconcileUnlocked(roots)
      return purgeExpiredUnlocked(roots, now)
    })
  }

  async function maintenance(now = Date.now()) {
    return exclusive(async () => {
      const roots = await getRoots()
      const reconcile = await reconcileUnlocked(roots)
      const pending = await retryPendingUnlocked(roots, { now })
      const expired = await purgeExpiredUnlocked(roots, now)
      return { ok: true, now, reconcile, pending, expired }
    })
  }

  async function getSettings() {
    return exclusive(async () => readRetentionSettings(await getRoots()))
  }

  async function updateSettings(input) {
    return exclusive(async () => writeRetentionSettings(await getRoots(), input))
  }

  async function retryPending(options = {}) {
    return exclusive(async () => retryPendingUnlocked(await getRoots(), {
      now: Number.isFinite(options?.now) ? options.now : Date.now(),
      force: options?.force !== false,
    }))
  }

  async function getHiddenIds() {
    await getRoots()
    return new Set(hidden)
  }

  return {
    inspect, inspectBatch, listForBatch,
    delete: deleteSession, deleteToBin, deleteBatch,
    listBin, restoreBin, purgeBin, purgeExpired, maintenance,
    getSettings, updateSettings,
    retryPending, getHiddenIds,
  }
}
