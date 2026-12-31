/** Host half of dsh-conversation-purge: owner-only HTTP bridge over the purge manager. */
import { createPurgeManager, PurgeError, redactLocalPaths } from './purge.js'

export const name = 'dsh-conversation-purge'

const INSPECT_PATH = '/dsh-conversation-purge/inspect'
const DELETE_PATH = '/dsh-conversation-purge/delete'
const BATCH_INSPECT_PATH = '/dsh-conversation-purge/batch/inspect'
const BATCH_DELETE_PATH = '/dsh-conversation-purge/batch/delete'
const BATCH_LIST_PATH = '/dsh-conversation-purge/batch/list'
const BIN_PATH = '/dsh-conversation-purge/bin'
const BIN_SETTINGS_PATH = '/dsh-conversation-purge/bin/settings'
const BIN_RESTORE_PATH = '/dsh-conversation-purge/bin/restore'
const BIN_PURGE_PATH = '/dsh-conversation-purge/bin/purge'
const MAX_BODY_BYTES = 64 * 1024
const AUTO_PURGE_INTERVAL_MS = 30 * 1000

function sendJson(response, status, payload) {
  const safePayload = sanitizeForClient(payload)
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'no-referrer',
    'cross-origin-resource-policy': 'same-origin',
  })
  response.end(JSON.stringify(safePayload))
}

const PRESERVED_TEXT_KEYS = new Set(['title', 'rootTitle', 'fallbackTitle'])

function sanitizeForClient(value, key = '') {
  if (typeof value === 'string') {
    return PRESERVED_TEXT_KEYS.has(key) ? value : redactLocalPaths(value)
  }
  if (Array.isArray(value)) return value.map((item) => sanitizeForClient(item))
  if (value !== null && typeof value === 'object') {
    const output = {}
    for (const [childKey, childValue] of Object.entries(value)) {
      output[childKey] = sanitizeForClient(childValue, childKey)
    }
    return output
  }
  return value
}

async function readJsonBody(request) {
  const declaredLength = Number(request.headers['content-length'])
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
    throw new PurgeError(413, 'body-too-large', 'Request body is too large')
  }
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) throw new PurgeError(413, 'body-too-large', 'Request body is too large')
    chunks.push(chunk)
  }
  if (chunks.length === 0) return undefined
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new PurgeError(400, 'invalid-json', 'Request body is not valid JSON')
  }
}

/**
 * Owner-only gate for the local management API.
 *
 * DSH Desktop renderers can legitimately omit Origin and Fetch Metadata on
 * same-origin requests (for example with its private application scheme).
 * Missing provenance therefore stays compatible. A present cross-site hint
 * or a present Origin that disagrees with the host origin is always refused.
 */
export function ownerRequest(hctx, request, peer) {
  if (peer?.principal?.kind !== 'owner') return false
  if (request.headers['sec-fetch-site'] === 'cross-site') return false
  const origin = request.headers.origin
  if (typeof origin === 'string' && origin.length > 0) {
    let own
    try {
      own = hctx?.webServer?.getOrigin?.()
    } catch {
      return false
    }
    // A request that carries an Origin cannot be compared when the host does
    // not publish its own origin. Fail closed instead of accepting it blindly.
    if (typeof own !== 'string' || own.length === 0) return false
    try {
      if (new URL(origin).origin !== new URL(own).origin) return false
    } catch {
      return false
    }
  }
  return true
}

export function errorPayload(error) {
  if (error instanceof PurgeError) {
    return sanitizeForClient({
      ok: false,
      code: error.code,
      message: redactLocalPaths(error.message),
      ...(error.details ?? {}),
    })
  }
  return {
    ok: false,
    code: 'internal-error',
    message: 'The operation failed unexpectedly. Check the DSH log for details.',
  }
}

function fail(response, error) {
  sendJson(response, error instanceof PurgeError ? error.status : 500, errorPayload(error))
}

export function apply(ctx, config = {}) {
  ctx.inject(['webServer', 'sessionPersistence'], (hctx) => {
    const manager = createPurgeManager(hctx, { config: config ?? {} })
    hctx.effect(() => {
      // A purged Session may still have an idle Agent resident in this DSH
      // process. Its files are gone, but sessionQuery.listSessions would keep
      // returning the in-memory record and the sidebar would pop it back into
      // "Ungrouped" after a refresh. Hide those exact ids until the process
      // that owns the zombie Agent exits. A fresh process drops the tombstones.
      const query = hctx.get?.('sessionQuery')
      const originalListSessions = typeof query?.listSessions === 'function' ? query.listSessions : undefined
      let filteredListSessions
      if (originalListSessions !== undefined) {
        filteredListSessions = async function listSessionsWithoutPurged(signal) {
          const records = await originalListSessions.call(this, signal)
          const hidden = await manager.getHiddenIds()
          return hidden.size === 0
            ? records
            : records.filter((record) => !hidden.has(record?.header?.id))
        }
        try {
          query.listSessions = filteredListSessions
        } catch {
          filteredListSessions = undefined
        }
      }
      const getHandler = (label, run) => async (request, response, peer) => {
        try {
          if (!ownerRequest(hctx, request, peer)) return sendJson(response, 403, { ok: false, code: 'forbidden' })
          if (request.method !== 'GET') return sendJson(response, 405, { ok: false, code: 'method-not-allowed' })
          sendJson(response, 200, await run())
        } catch (error) {
          hctx.logger?.warn?.('[dsh-conversation-purge] %s failed: %s', label, error instanceof Error ? error.message : String(error))
          fail(response, error)
        }
      }
      const postHandler = (label, run) => async (request, response, peer) => {
        try {
          if (request.method !== 'POST') return sendJson(response, 405, { ok: false, code: 'method-not-allowed' })
          if (!ownerRequest(hctx, request, peer)) return sendJson(response, 403, { ok: false, code: 'forbidden' })
          const contentType = String(request.headers['content-type'] ?? '').toLowerCase()
          if (!contentType.startsWith('application/json')) {
            return sendJson(response, 415, { ok: false, code: 'unsupported-media-type' })
          }
          const body = (await readJsonBody(request)) ?? {}
          sendJson(response, 200, await run(body))
        } catch (error) {
          hctx.logger?.warn?.('[dsh-conversation-purge] %s failed: %s', label, error instanceof Error ? error.message : String(error))
          fail(response, error)
        }
      }
      const handlers = [
        hctx.webServer.register({
          kind: 'exact',
          path: INSPECT_PATH,
          auth: 'required',
          handler: async (request, response, peer) => {
            try {
              if (!ownerRequest(hctx, request, peer)) return sendJson(response, 403, { ok: false, code: 'forbidden' })
              if (request.method !== 'GET') return sendJson(response, 405, { ok: false, code: 'method-not-allowed' })
              const url = new URL(request.url ?? '/', 'http://localhost')
              const sessionId = url.searchParams.get('sessionId') ?? ''
              const includeDescendants = ['1', 'true'].includes(url.searchParams.get('includeDescendants') ?? '')
              const plan = await manager.inspect(sessionId, includeDescendants)
              sendJson(response, 200, plan)
            } catch (error) {
              hctx.logger?.warn?.('[dsh-conversation-purge] inspect failed: %s', error instanceof Error ? error.message : String(error))
              fail(response, error)
            }
          },
        }),
        hctx.webServer.register({
          kind: 'exact',
          path: DELETE_PATH,
          auth: 'required',
          handler: async (request, response, peer) => {
            try {
              if (request.method !== 'POST') return sendJson(response, 405, { ok: false, code: 'method-not-allowed' })
              if (!ownerRequest(hctx, request, peer)) return sendJson(response, 403, { ok: false, code: 'forbidden' })
              const contentType = String(request.headers['content-type'] ?? '').toLowerCase()
              if (!contentType.startsWith('application/json')) {
                return sendJson(response, 415, { ok: false, code: 'unsupported-media-type' })
              }
              const body = await readJsonBody(request)
              if (body?.confirm !== true) {
                return sendJson(response, 400, { ok: false, code: 'confirmation-required' })
              }
              const sessionId = typeof body?.sessionId === 'string' ? body.sessionId : ''
              const includeDescendants = body?.includeDescendants === true
              const result = await manager.delete(sessionId, includeDescendants)
              sendJson(response, 200, result)
            } catch (error) {
              hctx.logger?.warn?.('[dsh-conversation-purge] delete failed: %s', error instanceof Error ? error.message : String(error))
              fail(response, error)
            }
          },
        }),
        hctx.webServer.register({
          kind: 'exact', path: BATCH_INSPECT_PATH, auth: 'required',
          handler: postHandler('batch inspect', (body) => manager.inspectBatch(
            Array.isArray(body.sessionIds) ? body.sessionIds : [], body.includeDescendants === true,
          )),
        }),
        hctx.webServer.register({
          kind: 'exact', path: BATCH_LIST_PATH, auth: 'required',
          handler: getHandler('batch list', () => manager.listForBatch()),
        }),
        hctx.webServer.register({
          kind: 'exact', path: BATCH_DELETE_PATH, auth: 'required',
          handler: postHandler('batch delete', (body) => {
            if (body.confirm !== true) throw new PurgeError(400, 'confirmation-required', 'Confirmation is required')
            if (body.mode !== 'bin' && body.mode !== 'permanent') throw new PurgeError(400, 'invalid-delete-mode', 'Delete mode must be bin or permanent')
            return manager.deleteBatch(
              Array.isArray(body.sessionIds) ? body.sessionIds : [], body.includeDescendants === true, body.mode,
            )
          }),
        }),
        hctx.webServer.register({
          kind: 'exact', path: BIN_PATH, auth: 'required',
          handler: getHandler('recycle bin list', () => manager.listBin()),
        }),
        hctx.webServer.register({
          kind: 'exact', path: BIN_SETTINGS_PATH, auth: 'required',
          handler: async (request, response, peer) => {
            if (request.method === 'GET') return getHandler('recycle bin settings', async () => ({ ok: true, settings: await manager.getSettings() }))(request, response, peer)
            return postHandler('recycle bin settings', async (body) => ({
              ok: true, settings: await manager.updateSettings({ retentionValue: body.retentionValue, retentionUnit: body.retentionUnit }),
            }))(request, response, peer)
          },
        }),
        hctx.webServer.register({
          kind: 'exact', path: BIN_RESTORE_PATH, auth: 'required',
          handler: postHandler('recycle bin restore', (body) => manager.restoreBin(typeof body.binId === 'string' ? body.binId : '')),
        }),
        hctx.webServer.register({
          kind: 'exact', path: BIN_PURGE_PATH, auth: 'required',
          handler: postHandler('recycle bin purge', (body) => {
            if (body.confirm !== true) throw new PurgeError(400, 'confirmation-required', 'Confirmation is required')
            return manager.purgeBin(typeof body.binId === 'string' ? body.binId : '')
          }),
        }),
      ]
      let maintenanceRunning = false
      let disposed = false
      const logPendingReport = (pending) => {
        if (pending?.journalError) {
          hctx.logger?.warn?.('[dsh-conversation-purge] pending queue unavailable: %s', pending.journalError.code ?? 'unreadable')
        }
        for (const warning of pending?.warnings ?? []) {
          hctx.logger?.warn?.('[dsh-conversation-purge] pending queue notice: %s', warning.code ?? 'warning')
        }
        for (const failure of pending?.failures ?? []) {
          hctx.logger?.warn?.('[dsh-conversation-purge] pending cleanup retry failed: entry %s (attempt %d)', failure.id, failure.attempts)
        }
      }
      const runMaintenance = () => {
        if (maintenanceRunning || disposed) return
        maintenanceRunning = true
        void manager.maintenance().then((report) => {
          if (disposed) return
          logPendingReport(report.pending)
          if ((report.expired?.failed ?? 0) > 0) {
            hctx.logger?.warn?.('[dsh-conversation-purge] scheduled cleanup left %d recycle-bin item(s) pending retry', report.expired.failed)
          }
        }).catch((error) => {
          hctx.logger?.warn?.('[dsh-conversation-purge] scheduled maintenance failed: %s', error instanceof Error ? error.message : String(error))
        }).finally(() => {
          maintenanceRunning = false
        })
      }
      const runStartupMaintenance = () => {
        if (maintenanceRunning || disposed) return
        maintenanceRunning = true
        // One fresh attempt for every queued entry per DSH start, even when
        // earlier runs exhausted their bounded automatic retries, so fixing
        // the underlying problem and restarting DSH recovers the queue.
        void manager.retryPending({ force: true }).then((pending) => {
          if (disposed) return
          logPendingReport(pending)
        }).catch((error) => {
          hctx.logger?.warn?.('[dsh-conversation-purge] startup pending retry failed: %s', error instanceof Error ? error.message : String(error))
        }).finally(() => {
          maintenanceRunning = false
          runMaintenance()
        })
      }
      // One non-overlapping maintenance pass now (after the startup pending
      // attempt), then every 30 seconds while DSH runs: reconcile crash
      // leftovers, retry pending permanent deletions (bounded, backed off) and
      // purge expired recycle-bin items.
      runStartupMaintenance()
      const autoPurgeTimer = setInterval(runMaintenance, AUTO_PURGE_INTERVAL_MS)
      autoPurgeTimer.unref?.()
      return () => {
        disposed = true
        clearInterval(autoPurgeTimer)
        for (const dispose of handlers) {
          try { dispose() } catch {}
        }
        if (filteredListSessions !== undefined) {
          try {
            // Cordis returns a traced view for service reads, so the value
            // read back after assignment is not identical to the function we
            // stored. Delete our own override instead; this drops every
            // wrapper this plugin installed across hot reloads and exposes
            // the service prototype's original listSessions again.
            delete query.listSessions
          } catch {}
          try {
            if (typeof query.listSessions !== 'function' || query.listSessions?.name === 'listSessionsWithoutPurged') {
              query.listSessions = originalListSessions
            }
          } catch {}
        }
      }
    }, 'dsh-conversation-purge: owner-only routes and pending cleanup')
  })
}
