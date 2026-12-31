# Changelog

## Unreleased — reliability and privacy repairs for 2.2.0

- Quarantine unreadable/damaged recycle-bin manifests instead of silently hiding them: listed in `GET /bin` as `damaged`, never auto-deleted, explicit `bin-item-damaged` errors, healthy entries keep working; attachments are kept fail-closed and queued for retry while a damaged manifest exists.
- Preserve damaged `pending.json` and `settings.json` in `quarantine/` with warnings. An unbackupable journal refuses permanent-delete writeback (`journal-unreadable`); damaged settings use a conservative 3650-day retention instead of the shorter 7-day default and refuse overwrite when backup fails (`settings-unreadable`).
- Reconcile only this plugin's own `.restore-<sessionId>-<UUID>` crash leftovers.
- The 30-second maintenance pass now also retries pending permanent deletions with bounded backoff (8 automatic attempts, 30s to 30m), serialized with every other manager operation and non-overlapping; startup grants one fresh pending attempt.
- Legacy single-item manager and HTTP APIs now default `includeDescendants` to `false`, matching the batch/safe default.
- With an `Origin` header present, a host with no published `getOrigin()` is rejected (fail-closed); headerless desktop requests remain compatible.
- Redact local absolute paths from all API responses/errors while keeping diagnostic codes; add `redactLocalPaths` and `errorPayload` exports.
- Restore all saved workspace memberships and restore archived and pinned flags together.
- Add optional `forgetSessionHook` (plugin config module path or manager callback `onSessionsForgotten`) invoked with exact permanently-deleted session ids; hook failure/timeout reports `complete: false` with `hook-failed` and keeps the pending/bin item retryable.
- Automated tests: 38 (22 existing + 16 regression tests in `test/repairs.test.mjs`), all using temporary fake fixtures.

## 2.2.0 — 2026-12-29

- Add DeepSeek Harness Desktop 0.4 support: `engines.dsh` is now `>=0.4.0-rc.2 <0.5.0` and Node is `>=24.22.3`. DSH 0.4's plugin manager rejected 2.1.1's old `^0.3.0-rc.4` engine declaration as incompatible before loading it.
- Keep the existing recycle-bin, batch delete, owner-only HTTP authorization and desktop headerless same-origin behaviour; update the public compatibility statement and add manifest regression coverage.

## 2.1.1 — 2026-12-22

- Fix the 2.1.0 delete regression: DSH Desktop sends legitimate owner-authenticated same-origin requests without `Origin` or `Sec-Fetch-Site` (the renderer reports fetch mode `cors`). Those requests were rejected as 403 before the delete dialog or move-to-bin could run.
- Restore the original compatibility rule: absent provenance is accepted only after the host has identified the caller as its owner; an explicit `cross-site` hint, a present mismatched/malformed `Origin`, a non-owner, invalid JSON and oversized bodies are still refused. Keep the response headers and error sanitisation from 2.1.0.
- Add a regression for the actual desktop request shape and verify an isolated new conversation through dialog preparation and successful move to recycle bin in DSH Desktop 0.3.0-rc.4. Reload the final build, permanently purge only that test entry from the recycle bin (UI reported 62.2 KB freed), and leave all 13 pre-existing entries untouched.
- Automated suite passes 21/21. Release sources and tarball include no diagnostic logging or tracing.

## 2.1.0 — 2026-12-22

- Harden the local management bridge: reject declared oversized bodies before buffering and keep internal filesystem errors out of API responses. (The extra Origin requirement in this release was incompatible with DSH Desktop's headerless same-origin fetch mode and is superseded by 2.1.1.)
- Send no-referrer, same-origin resource, frame-denial and nosniff headers on management API responses.
- Document which installed-plugin stores are covered, which are deliberately retained, and how to verify the release on Windows with DSH 0.3.0-rc.4.
- Add authorization regression tests; existing 2.0.1 recycle-bin data and HTTP routes are unchanged.

## 2.0.1 — 2026-12-21

- Split the footer actions into two stacked rows: **批量删除** above and **回收站** below.
- Split the management UI into two independent dialogs without tabs.
- Move **删除（移入回收站）** and **彻底删除对话** together to the bottom of the conversation context menu.
- Restore projection cache durability verification and always revert restore state cleanly on conflicts.
- Report the projection snapshot size in recycle-bin purge freed-space totals.

## 2.0.0 — 2026-12-21

- Add a restorable recycle bin with a configurable retention period (hours or days, default 7 days).
- Add automatic expiry cleanup on startup and every 30 seconds while DSH is running.
- Add batch deletion with the same two modes: move to recycle bin, or delete permanently.
- Protect attachments shared with other conversations and other recycle-bin items.
- Add crash recovery for staging, restore and pending cleanup operations.

## 1.0.0 — 2026-12-21

- Initial release: permanently delete a conversation with its logs, unshared attachments, projection/context caches, spill files and workspace records.
