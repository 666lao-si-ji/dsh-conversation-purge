# Changelog

## 2.1.0 — 2026-12-22

- Harden the local management bridge: reject same-site and cross-site Fetch Metadata, require a matching Origin on destructive POSTs whenever the host publishes its own origin, reject declared oversized bodies before buffering, and keep internal filesystem errors out of API responses.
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
