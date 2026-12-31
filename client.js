window.__ModuleLoader__.load({
  id: 'dsh-conversation-purge',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = 'dsh-conversation-purge'
    const INSPECT_PATH = '/dsh-conversation-purge/inspect'
    const DELETE_PATH = '/dsh-conversation-purge/delete'
    const BATCH_INSPECT_PATH = '/dsh-conversation-purge/batch/inspect'
    const BATCH_DELETE_PATH = '/dsh-conversation-purge/batch/delete'
    const BATCH_LIST_PATH = '/dsh-conversation-purge/batch/list'
    const BIN_PATH = '/dsh-conversation-purge/bin'
    const BIN_SETTINGS_PATH = '/dsh-conversation-purge/bin/settings'
    const BIN_RESTORE_PATH = '/dsh-conversation-purge/bin/restore'
    const BIN_PURGE_PATH = '/dsh-conversation-purge/bin/purge'

    const DICT = {
      en: {
        'menu.delete': 'Delete conversation permanently',
        'menu.moveToBin': 'Delete (move to recycle bin)',
        'dialog.title': 'Delete conversation permanently',
        'dialog.binTitle': 'Delete conversation (move to recycle bin)',
        'dialog.batchPermanentTitle': 'Permanently delete selected conversations',
        'dialog.batchBinTitle': 'Move selected conversations to recycle bin',
        'dialog.irreversible': 'This conversation and any derived conversations you select will be permanently deleted. They will not go to a recycle bin, and this cannot be undone.',
        'dialog.binWarning': 'The selected conversation(s) will leave the sidebar and be kept in the recycle bin. They stay restorable until {date}, then are deleted permanently automatically. Current retention: {duration}.',
        'dialog.conversation': 'Conversation',
        'dialog.selectedConversations': 'Selected conversations',
        'dialog.nConversations': '{n} conversation(s)',
        'dialog.include': 'Also delete {n} derived subagent conversation(s)',
        'dialog.includeHint': 'They are kept by default. Check this option only if you also want to delete these separate conversations, which can contain copies of the original.',
        'dialog.derivedList': 'Included derived conversations',
        'dialog.more': '+{n} more',
        'dialog.space': 'Stored data that will be removed',
        'dialog.spaceBin': 'Data kept in the recycle bin until expiry',
        'dialog.total': 'Estimated space to reclaim',
        'dialog.totalBin': 'Estimated space reclaimed at expiry',
        'dialog.loading': 'Calculating stored data…',
        'dialog.loadingHint': 'Checking logs, attachments, caches and spill files.',
        'dialog.errorTitle': 'Could not prepare deletion',
        'dialog.retry': 'Retry',
        'dialog.cancel': 'Cancel',
        'dialog.delete': 'Delete permanently',
        'dialog.moveToBin': 'Move to recycle bin',
        'dialog.deleting': 'Deleting…',
        'dialog.binning': 'Moving to recycle bin…',
        'dialog.ack': 'I understand this is permanent and nothing goes to the recycle bin.',
        'dialog.ackBin': 'I understand these conversations leave the sidebar now and will be permanently deleted automatically after the retention period.',
        'dialog.close': 'Close',
        'dialog.doneTitle': 'Conversation permanently deleted',
        'dialog.doneBody': 'Deleted {n} conversation(s) and reclaimed {size}.',
        'dialog.partialTitle': 'Conversation deleted; some cleanup is pending',
        'dialog.partialBody': '{size} was reclaimed now. Some cleanup items could not be removed yet and are queued for automatic retry while DSH is running.',
        'dialog.partialRetry': 'Keep this plugin enabled so the queued cleanup can keep retrying. If it still fails after repeated attempts, check the recycle bin and quarantine notices.',
        'dialog.binSuccessTitle': 'Moved to the recycle bin',
        'dialog.binSuccessBody': 'Moved {n} conversation(s) to the recycle bin. They can be restored until {date} ({duration}); after that they are deleted permanently automatically.',
        'dialog.binPartialTitle': 'Moved to the recycle bin; some removal steps are pending',
        'dialog.binPartialBody': 'The conversation copies are safe in the recycle bin, but some cleanup of the original location could not finish and is queued for automatic retry.',
        'dialog.deleteErrorTitle': 'Deletion did not finish',
        'dialog.uncertainTitle': 'Deletion status is uncertain',
        'dialog.uncertain': 'The connection was interrupted after the deletion request was sent. Refresh the conversation list and check whether this conversation still exists before trying again.',
        'dialog.errorGeneric': 'The operation did not finish. Refresh the conversation list and try again.',
        'dialog.retryLater': 'An earlier cleanup is still pending and the queue is full. Restart DSH and try again.',
        'dialog.errorDetails': 'Technical details',
        'dialog.partialDetails': 'Technical details ({n})',
        'dialog.announcePlan': 'Ready: {n} conversation(s) selected, estimated {size} to reclaim.',
        'dialog.announceDeleting': 'Permanently deleting the selected conversation(s).',
        'dialog.active': 'This conversation still has unfinished work, such as a background job, subagent or terminal. Wait for it to finish, then try again.',
        'dialog.running': 'This conversation is still running. Wait for it to finish or stop it, then try again.',
        'dialog.scanFailed': 'Attachment references could not be verified safely, so deletion was cancelled. Nothing was removed.',
        'dialog.notFound': 'No stored data was found for this conversation. It may already have been deleted.',
        'dialog.binExpired': 'This conversation has passed its retention time and is being permanently removed; it can no longer be restored.',
        'dialog.blockedGeneric': 'Some data could not be verified, so this action was cancelled. Nothing was removed.',
        'dialog.blockedTitle': 'Deletion is not available yet',
        'dialog.issueUnknown': 'The conversation references an attachment format this version of the plugin does not recognize.',
        'dialog.issueTarget': 'A target conversation log could not be read.',
        'dialog.issueRemaining': 'Another conversation log could not be read to check shared attachments.',
        'dialog.issuePath': 'The local storage path of an attachment could not be resolved.',
        'item.logs': 'Session log',
        'item.logs.sub': '{sessions} conversation log(s), {files} file(s)',
        'item.attachments': 'Image and file attachments',
        'item.attachments.sub': '{objects} unshared object(s) removed; {shared} shared object(s) kept',
        'item.projection': 'Projection cache',
        'item.projection.sub': '{records} cached record(s)',
        'item.context': 'Context plugin cache',
        'item.context.sub': '{entries} cached entry/entries from {shards} shard(s)',
        'item.spill': 'Temporary spill files',
        'item.spill.sub': '{files} file(s) in {directories} temporary folder(s)',
        'item.imageCache': 'Derived request-image cache',
        'item.imageCache.sub': 'Cleared because a deleted image was cached; rebuilt on demand',
        'item.metadata': 'Workspace, archive and pin records',
        'item.metadata.sub': '{workspaces} workspace slot(s), {other} archive/pin record(s)',
        'item.cleaned': 'Removed',
        'item.empty': 'No stored data was found to remove.',
        'item.note': 'Attachments shared with another conversation are kept for that conversation. Workspace files are never deleted.',
        'unit.hour': '{n} hour', 'unit.hours': '{n} hours', 'unit.day': '{n} day', 'unit.days': '{n} days',
        'manager.buttonBin': 'Recycle bin',
        'manager.buttonBatch': 'Batch delete',
        'manager.titleBin': 'Recycle bin',
        'manager.titleBatch': 'Batch delete conversations',
        'manager.close': 'Close',
        'bin.desc': 'Deleted conversations are kept here until their retention period ends, then permanently removed. They can be restored at any time before expiry.',
        'bin.setting': 'Keep for',
        'bin.hours': 'hours',
        'bin.days': 'days',
        'bin.save': 'Save',
        'bin.saving': 'Saving…',
        'bin.saved': 'Saved. New retention applies to conversations moved to the recycle bin from now on.',
        'bin.settingHint': 'Existing recycle-bin items keep the expiry time they received when deleted.',
        'bin.invalid': 'Enter a valid whole retention value (1–8760 hours, or 1–3650 days).',
        'bin.restoreConflict': 'A conversation with the same id already exists, so it cannot be restored. Refresh and try again.',
        'bin.payloadMissing': 'The recycle-bin copy is missing; this item cannot be restored.',
        'bin.itemMissing': 'This recycle-bin item no longer exists; it may already have been restored or removed.',
        'bin.itemDamaged': 'This recycle-bin entry has a damaged or missing manifest. It was left untouched and cannot be restored or deleted from this panel.',
        'bin.damagedTitle': 'Quarantined entries',
        'bin.damagedDesc': 'These entries could not be verified. They were not modified or deleted, and healthy entries are unaffected. To recover them, inspect or export the plugin data folder manually.',
        'bin.settingDegraded': 'The stored retention setting was damaged and a backup was kept. A conservative 3650-day retention is used for new recycle-bin items until you save a new value.',
        'bin.copyFailed': 'Copying the session log back failed. The recycle-bin copy is still kept.',
        'bin.empty': 'The recycle bin is empty. Choose Delete (move to recycle bin) to keep a conversation here.',
        'bin.summary': '{n} conversation(s) · {size} of logs/cache held',
        'bin.deletedAt': 'Moved',
        'bin.expiresAt': 'Expires',
        'bin.expired': 'Expired, waiting for cleanup',
        'bin.restore': 'Restore',
        'bin.restoring': 'Restoring…',
        'bin.purge': 'Delete permanently',
        'bin.confirmPurge': 'Confirm permanent delete',
        'bin.cancel': 'Cancel',
        'bin.refresh': 'Refresh',
        'bin.loading': 'Reading recycle bin…',
        'bin.error': 'Could not read the recycle bin',
        'bin.restored': 'Restored “{title}”. You can open it from the sidebar.',
        'bin.purged': 'Permanently deleted; reclaimed {size}.',
        'bin.purgePending': 'Some items could not be removed yet and will be retried automatically.',
        'bin.notExpired': 'Still available until {date}.',
        'batch.desc': 'Select conversations to process. You can move them to the recycle bin or delete them permanently in one go. Derived conversations are kept by default and can be included in the confirmation dialog.',
        'batch.search': 'Search title or session ID',
        'batch.selectAll': 'Select all',
        'batch.clearAll': 'Clear selection',
        'batch.selectedCount': '{n} selected ({size})',
        'batch.empty': 'No conversations are available for batch processing.',
        'batch.loading': 'Reading conversations…',
        'batch.error': 'Could not read the conversation list',
        'batch.moveToBin': 'Delete (move to recycle bin)',
        'batch.permanentDelete': 'Delete permanently',
        'batch.retentionNote': 'Recycle-bin retention: {duration}; expiry deletes permanently.',
      },
      zh: {
        'menu.delete': '彻底删除对话',
        'menu.moveToBin': '删除（移入回收站）',
        'dialog.title': '彻底删除对话',
        'dialog.binTitle': '删除对话（移入回收站）',
        'dialog.batchPermanentTitle': '批量彻底删除对话',
        'dialog.batchBinTitle': '批量移入回收站',
        'dialog.irreversible': '这个对话及你勾选的派生对话将被永久删除，不进入回收站，也无法恢复。',
        'dialog.binWarning': '所选对话将立即从侧栏移入回收站，在 {date} 前可以随时恢复；到期后将自动彻底删除。当前保留时间：{duration}。',
        'dialog.conversation': '对话',
        'dialog.selectedConversations': '已选择的对话',
        'dialog.nConversations': '{n} 个对话',
        'dialog.include': '同时删除 {n} 个派生子智能体对话',
        'dialog.includeHint': '默认保留派生对话；勾选后才会一并删除。它们是独立对话，可能仍保存着原对话的副本。',
        'dialog.derivedList': '将一并删除的派生对话',
        'dialog.more': '另有 {n} 个',
        'dialog.space': '将被清除的存储数据',
        'dialog.spaceBin': '回收站中保留、到期后释放的数据',
        'dialog.total': '预计释放空间',
        'dialog.totalBin': '到期后预计释放空间',
        'dialog.loading': '正在统计对话的数据…',
        'dialog.loadingHint': '正在核对日志、附件、缓存和临时溢出文件。',
        'dialog.errorTitle': '无法准备删除',
        'dialog.retry': '重试',
        'dialog.cancel': '取消',
        'dialog.delete': '永久删除',
        'dialog.moveToBin': '移入回收站',
        'dialog.deleting': '正在删除…',
        'dialog.binning': '正在移入回收站…',
        'dialog.ack': '我明白：删除后无法恢复，也不会进入回收站。',
        'dialog.ackBin': '我明白：这些对话会立即从侧栏移入回收站，到期后将自动彻底删除。',
        'dialog.close': '关闭',
        'dialog.doneTitle': '对话已彻底删除',
        'dialog.doneBody': '已删除 {n} 个对话，释放 {size} 存储空间。',
        'dialog.partialTitle': '对话已删除，但仍有项目待清理',
        'dialog.partialBody': '本次已释放 {size}；仍有部分项目暂时无法清除，已排队，将在 DSH 运行期间自动重试。',
        'dialog.partialRetry': '请保持此插件启用，排队的清理才能继续重试。如果多次重试后仍未完成，请查看回收站和隔离提示。',
        'dialog.binSuccessTitle': '已移入回收站',
        'dialog.binSuccessBody': '已将 {n} 个对话移入回收站。在 {date} 前（保留 {duration}）可随时恢复，到期后自动彻底删除。',
        'dialog.binPartialTitle': '已移入回收站，但原位置仍有清理待完成',
        'dialog.binPartialBody': '对话副本已保存在回收站；原位置的部分清理步骤未完成，已排队自动重试，不影响从回收站恢复。',
        'dialog.deleteErrorTitle': '删除未完成',
        'dialog.uncertainTitle': '无法确认删除是否成功',
        'dialog.uncertain': '删除请求发出后连接中断。请刷新会话列表，确认这个对话是否还存在，再决定是否重试。',
        'dialog.errorGeneric': '操作未完成。请刷新会话列表后重试。',
        'dialog.retryLater': '之前的清理仍在排队，暂时不能开始新的删除。请重启 DSH 后再试。',
        'dialog.errorDetails': '技术详情',
        'dialog.partialDetails': '技术详情（{n} 条）',
        'dialog.announcePlan': '统计完成：已选择 {n} 个对话，预计释放 {size}。',
        'dialog.announceDeleting': '正在永久删除所选对话。',
        'dialog.active': '这个对话还有未结束的工作，例如后台任务、子智能体或终端。请等待它们结束，再回来删除。',
        'dialog.running': '这个对话仍在运行。请等待完成或先停止它，再回来删除。',
        'dialog.scanFailed': '无法安全核对附件是否被其他对话引用，因此已取消删除，没有删除任何内容。',
        'dialog.notFound': '没有找到这个对话的存储数据，它可能已经被删除。',
        'dialog.binExpired': '这个对话已超过保留时间，正在或已经被彻底删除，无法再恢复。',
        'dialog.blockedGeneric': '有数据未能核对，已取消操作，没有删除任何内容。',
        'dialog.blockedTitle': '目前无法删除',
        'dialog.issueUnknown': '对话中有当前版本插件无法识别的附件格式。',
        'dialog.issueTarget': '无法读取要删除的对话日志。',
        'dialog.issueRemaining': '无法读取其他对话日志，因而无法确认附件是否被共用。',
        'dialog.issuePath': '无法确定附件在本机的存储路径。',
        'item.logs': '会话日志',
        'item.logs.sub': '{sessions} 个对话日志，共 {files} 个文件',
        'item.attachments': '图片与文件附件',
        'item.attachments.sub': '清除 {objects} 个独占对象；保留 {shared} 个被其他对话共用的对象',
        'item.projection': '投影缓存',
        'item.projection.sub': '{records} 条缓存记录',
        'item.context': '上下文插件缓存',
        'item.context.sub': '清除 {entries} 条缓存索引，来自 {shards} 个分片',
        'item.spill': '临时溢出文件',
        'item.spill.sub': '{files} 个文件，位于 {directories} 个临时目录',
        'item.imageCache': '图片请求派生缓存',
        'item.imageCache.sub': '已删除图片的缓存一并清除，需要时可按需重建',
        'item.metadata': '工作区、归档与置顶记录',
        'item.metadata.sub': '{workspaces} 个工作区成员记录、{other} 条归档/置顶记录',
        'item.cleaned': '移除',
        'item.empty': '没有找到可清除的存储数据。',
        'item.note': '与其他对话共用的附件会保留给对方；工作区里的文件不会被删除。',
        'unit.hour': '{n} 小时', 'unit.hours': '{n} 小时', 'unit.day': '{n} 天', 'unit.days': '{n} 天',
        'manager.buttonBin': '回收站',
        'manager.buttonBatch': '批量删除',
        'manager.titleBin': '回收站',
        'manager.titleBatch': '批量删除对话',
        'manager.close': '关闭',
        'bin.desc': '删除到回收站的对话会先保存在这里，保留期满后自动彻底删除；到期前可随时恢复。',
        'bin.setting': '保留时间',
        'bin.hours': '小时',
        'bin.days': '天',
        'bin.save': '保存',
        'bin.saving': '正在保存…',
        'bin.saved': '已保存。新的保留时间只对之后移入回收站的对话生效。',
        'bin.settingHint': '已在回收站的对话保持它们原来的到期时间。',
        'bin.invalid': '请输入有效的整数保留时间（小时 1–8760，天数 1–3650）。',
        'bin.restoreConflict': '已存在同一个 Session ID 的对话，无法恢复；请刷新后重试。',
        'bin.payloadMissing': '回收站里的对话副本缺失，无法恢复。',
        'bin.itemMissing': '这个回收站项目已不存在，可能已被恢复或清理。',
        'bin.itemDamaged': '这个回收站条目的清单损坏或缺失，已原样隔离保留；无法在此面板恢复或删除。',
        'bin.damagedTitle': '隔离的损坏条目',
        'bin.damagedDesc': '以下条目无法校验，未被修改或删除；健康条目不受影响。如需恢复，请手动检查或导出插件数据目录。',
        'bin.settingDegraded': '保存的保留时间已损坏并已备份；在你重新保存之前，新移入回收站的条目按保守的 3650 天保留。',
        'bin.copyFailed': '恢复时复制会话日志失败，回收站里的副本仍然保留。',
        'bin.empty': '回收站是空的。删除对话时选择「删除（移入回收站）」，就会先放到这里。',
        'bin.summary': '{n} 个对话 · 保留日志与缓存 {size}',
        'bin.deletedAt': '移入时间',
        'bin.expiresAt': '到期时间',
        'bin.expired': '已到期，等待清理',
        'bin.restore': '恢复',
        'bin.restoring': '正在恢复…',
        'bin.purge': '彻底删除',
        'bin.confirmPurge': '确认彻底删除',
        'bin.cancel': '取消',
        'bin.refresh': '刷新',
        'bin.loading': '正在读取回收站…',
        'bin.error': '读取回收站失败',
        'bin.restored': '已恢复对话「{title}」，可以从左侧栏打开。',
        'bin.purged': '已彻底删除，释放 {size}。',
        'bin.purgePending': '部分项目暂时未清除，将自动重试。',
        'bin.notExpired': '仍可恢复到 {date}。',
        'batch.desc': '勾选要处理的对话，可以一次移入回收站，也可以一次彻底删除。派生对话默认保留，可在下一步确认框中勾选。',
        'batch.search': '搜索标题或 Session ID',
        'batch.selectAll': '全选',
        'batch.clearAll': '清空选择',
        'batch.selectedCount': '已选择 {n} 个对话（{size}）',
        'batch.empty': '没有可以批量处理的对话。',
        'batch.loading': '正在读取对话列表…',
        'batch.error': '读取对话列表失败',
        'batch.moveToBin': '删除（移入回收站）',
        'batch.permanentDelete': '彻底删除',
        'batch.retentionNote': '回收站保留时间：{duration}，到期自动彻底删除。',
      },
    }

    const CSS = `
      .cp-overlay {
        position: fixed; inset: 0; z-index: 1200; box-sizing: border-box;
        display: flex; align-items: center; justify-content: center;
        padding: max(24px, var(--dsh-frame-overlay-top, 24px)) 24px;
        background: var(--dsw-alias-bg-mask-1);
        backdrop-filter: var(--dsw-mask-blur, blur(8px));
      }
      .cp-dialog {
        width: min(568px, 100%); max-height: calc(100vh - 48px); overflow: auto;
        box-sizing: border-box; padding: 24px; outline: none;
        color: var(--dsw-alias-label-primary);
        background: var(--dsw-alias-bg-layer-2);
        border: 0; border-radius: var(--dsw-radius-panel, 20px);
        box-shadow: var(--dsw-elevation-prominent);
        font: inherit; font-size: 14px; line-height: 1.55;
        animation: cp-enter var(--ds-transition-duration, 0.2s) var(--ds-ease-in-out, ease);
      }
      @keyframes cp-enter { from { opacity: 0; } to { opacity: 1; } }
      .cp-head { display: flex; align-items: flex-start; gap: 12px; margin-bottom: 16px; }
      .cp-head-glyph {
        flex: none; width: 36px; height: 36px; border-radius: 11px; display: grid; place-items: center;
        color: var(--dsw-alias-state-error-primary);
        background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent);
      }
      .cp-head-copy { flex: 1; min-width: 0; padding-top: 2px; }
      .cp-title { margin: 0; font-size: 16px; line-height: 24px; font-weight: 600; }
      .cp-sub { margin: 8px 0 0; color: var(--dsw-alias-label-secondary); font-size: 14px; line-height: 1.55; }
      .cp-close {
        flex: none; width: 30px; height: 30px; border: 0; border-radius: 8px; cursor: pointer;
        background: transparent; color: var(--dsw-alias-label-secondary);
        display: grid; place-items: center; font: inherit; font-size: 20px; line-height: 1;
      }
      .cp-close:hover { background: var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-3)); color: var(--dsw-alias-label-primary); }
      .cp-conversation {
        padding: 12px 14px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px;
        background: var(--dsw-alias-bg-layer-1); margin-bottom: 14px;
      }
      .cp-eyebrow {
        font-size: 12px; font-weight: 600; letter-spacing: 0.05em; text-transform: uppercase;
        color: var(--dsw-alias-label-secondary); margin-bottom: 3px;
      }
      .cp-conversation-title {
        font-weight: 600; font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      }
      .cp-session-id {
        margin-top: 3px; color: var(--dsw-alias-label-secondary); font-size: 12px;
        font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      }
      .cp-notice {
        padding: 12px 14px; border-radius: 12px; font-size: 14px; margin: 12px 0;
        border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1);
      }
      .cp-notice-danger {
        border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 36%, transparent);
        background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 9%, transparent);
      }
      .cp-notice-success {
        border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 36%, transparent);
        background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 10%, transparent);
      }
      .cp-notice-warn {
        border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 38%, transparent);
        background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 10%, transparent);
      }
      .cp-notice-title { font-weight: 600; margin-bottom: 2px; }
      .cp-list {
        border: 1px solid var(--dsw-alias-border-l1); border-radius: 13px;
        background: var(--dsw-alias-bg-layer-1); overflow: hidden;
      }
      .cp-row { display: flex; align-items: flex-start; gap: 12px; padding: 11px 14px; }
  .cp-row + .cp-row { border-top: 1px solid var(--dsw-alias-border-l1); }
      .cp-row-copy { flex: 1; min-width: 0; }
      .cp-row-title { font-size: 14px; font-weight: 550; }
      .cp-row-sub { font-size: 13px; color: var(--dsw-alias-label-secondary); margin-top: 1px; }
      .cp-row-value {
        flex: none; font-size: 14px; font-weight: 600; font-variant-numeric: tabular-nums;
        padding-top: 1px; white-space: nowrap;
      }
      .cp-total {
        display: flex; align-items: baseline; justify-content: space-between; gap: 12px;
        padding: 13px 3px 2px; font-weight: 600; font-size: 14px;
      }
      .cp-total-value { font-size: 20px; font-variant-numeric: tabular-nums; letter-spacing: -0.01em; }
      .cp-option {
        display: flex; align-items: flex-start; gap: 10px; margin-top: 15px;
        padding: 12px 13px; border-radius: 12px; border: 1px solid var(--dsw-alias-border-l1);
        background: var(--dsw-alias-bg-layer-1);
      }
      .cp-check {
        flex: none; width: 16px; height: 16px; margin: 2px 0 0; padding: 0;
        accent-color: var(--dsw-alias-brand-primary); cursor: pointer;
      }
      .cp-option-copy { flex: 1; min-width: 0; }
      .cp-option-label { display: block; font-size: 14px; font-weight: 550; cursor: pointer; }
      .cp-option-hint { color: var(--dsw-alias-label-secondary); font-size: 13px; margin-top: 2px; }
      .cp-derived {
        margin: 7px 0 0; padding: 0 4px 0 0; list-style: none; font-size: 13px;
        color: var(--dsw-alias-label-secondary); max-height: 120px; overflow: auto;
      }
      .cp-derived li { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .cp-actions { display: flex; justify-content: flex-end; gap: 9px; margin-top: 20px; flex-wrap: wrap; }
      .cp-btn {
        appearance: none; border: 1px solid var(--dsw-alias-border-l2); border-radius: 10px;
        background: var(--dsw-alias-bg-layer-3); color: var(--dsw-alias-label-primary);
        font: inherit; font-size: 14px; font-weight: 550; line-height: 1.2;
        padding: 10px 15px; min-height: 40px; cursor: pointer;
      }
      .cp-btn:hover:not(:disabled) { background: color-mix(in srgb, var(--dsw-alias-label-primary) 8%, var(--dsw-alias-bg-layer-3)); }
      .cp-btn:focus-visible, .cp-close:focus-visible, .cp-check:focus-visible {
        outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px;
      }
      .cp-btn:disabled { opacity: 0.45; cursor: not-allowed; }
      .cp-btn-primary {
        color: var(--dsw-alias-bg-layer-1); background: var(--dsw-alias-brand-primary);
        border-color: transparent;
      }
      .cp-btn-primary:hover:not(:disabled) {
        background: color-mix(in srgb, var(--dsw-alias-label-primary) 12%, var(--dsw-alias-brand-primary));
      }
      .cp-btn-danger {
        color: var(--dsw-alias-bg-base); background: var(--dsw-alias-state-error-primary);
        border-color: transparent;
      }
      .cp-btn-danger:hover:not(:disabled) {
        background: color-mix(in srgb, var(--dsw-alias-label-primary) 12%, var(--dsw-alias-state-error-primary));
      }
      .cp-loading { display: flex; align-items: center; gap: 12px; padding: 22px 4px; }
      .cp-spinner {
        width: 22px; height: 22px; flex: none; box-sizing: border-box; border-radius: 50%;
        border: 2px solid var(--dsw-alias-border-l2); border-top-color: var(--dsw-alias-brand-primary);
        animation: cp-spin 0.8s linear infinite;
      }
      @keyframes cp-spin { to { transform: rotate(360deg); } }
      .cp-loading-title { font-size: 15px; font-weight: 550; }
      .cp-loading-sub { font-size: 13px; color: var(--dsw-alias-label-secondary); margin-top: 2px; }
      .cp-footnote { margin: 14px 0 0; font-size: 13px; color: var(--dsw-alias-label-secondary); }
      .cp-done-glyph {
        width: 42px; height: 42px; border-radius: 50%; display: grid; place-items: center; margin-bottom: 12px;
        color: var(--dsw-alias-state-success-primary);
        background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 14%, transparent);
      }
      .cp-done-glyph-warn {
        color: var(--dsw-alias-state-warn-primary);
        background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 14%, transparent);
      }
      .cp-warning-list { margin: 8px 0 0; padding-left: 18px; font-size: 13px; color: var(--dsw-alias-label-secondary); }
      .cp-details { margin-top: 12px; font-size: 12.5px; color: var(--dsw-alias-label-secondary); }
      .cp-details summary { cursor: pointer; }
      .cp-details pre {
        margin: 7px 0 0; padding: 9px 10px; max-height: 140px; overflow: auto;
        white-space: pre-wrap; word-break: break-word; border-radius: 9px;
        background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary);
        font: 11.5px/1.45 ui-monospace, SFMono-Regular, Consolas, monospace;
      }
      .cp-notice-info {
        border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 35%, transparent);
        background: color-mix(in srgb, var(--dsw-alias-brand-primary) 9%, transparent);
      }
      .cp-picked {
        margin: 7px 0 0; padding: 0 4px 0 0; list-style: none; font-size: 13px;
        color: var(--dsw-alias-label-secondary); max-height: 112px; overflow: auto;
      }
      .cp-picked li { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .cp-manager-dialog { width: min(820px, 100%); }
      .cp-setting-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 12px 0 6px; }
      .cp-setting-label { font-size: 14px; font-weight: 600; }
      .cp-number, .cp-select, .cp-search-input {
        box-sizing: border-box; min-height: 38px; padding: 7px 10px;
        border: 1px solid var(--dsw-alias-border-l2); border-radius: 9px;
        color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-1);
        font: inherit; font-size: 14px;
      }
      .cp-number { width: 86px; }
      .cp-select { min-width: 92px; }
      .cp-search-input { flex: 1 1 210px; min-width: 150px; }
      .cp-number:focus-visible, .cp-select:focus-visible, .cp-search-input:focus-visible {
        outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px;
      }
      .cp-hint { font-size: 12.5px; color: var(--dsw-alias-label-secondary); margin: 4px 0 0; }
      .cp-panel-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
      .cp-panel-head-copy { flex: 1; min-width: 0; }
      .cp-list-scroll {
        margin-top: 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 13px;
        background: var(--dsw-alias-bg-layer-1); overflow: auto; max-height: min(390px, 42vh);
      }
      .cp-bin-item { display: flex; gap: 14px; align-items: flex-start; padding: 12px 14px; }
      .cp-bin-item + .cp-bin-item { border-top: 1px solid var(--dsw-alias-border-l1); }
      .cp-bin-copy { flex: 1; min-width: 0; }
      .cp-bin-title { font-size: 14px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .cp-bin-meta { display: flex; flex-wrap: wrap; gap: 2px 12px; margin-top: 3px; color: var(--dsw-alias-label-secondary); font-size: 12.5px; }
      .cp-bin-expired { color: var(--dsw-alias-state-warn-primary); font-weight: 600; }
      .cp-bin-side { flex: none; display: flex; flex-direction: column; align-items: flex-end; gap: 6px; }
      .cp-bin-size { font-size: 13px; font-weight: 600; font-variant-numeric: tabular-nums; }
      .cp-bin-actions { display: flex; gap: 6px; flex-wrap: wrap; justify-content: flex-end; }
      .cp-btn-sm { min-height: 32px; padding: 6px 11px; font-size: 12.5px; border-radius: 8px; }
      .cp-batch-toolbar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 12px; }
      .cp-batch-toolbar-copy { margin-left: auto; font-size: 13px; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
      .cp-batch-row { display: flex; align-items: center; gap: 10px; padding: 9px 13px; cursor: pointer; }
      .cp-batch-row + .cp-batch-row { border-top: 1px solid var(--dsw-alias-border-l1); }
      .cp-batch-row:hover { background: color-mix(in srgb, var(--dsw-alias-label-primary) 4%, transparent); }
      .cp-batch-row-copy { flex: 1; min-width: 0; }
      .cp-batch-title { display: block; font-size: 14px; font-weight: 550; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .cp-batch-id { display: block; font-size: 12px; color: var(--dsw-alias-label-secondary); font-family: ui-monospace, SFMono-Regular, Consolas, monospace; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .cp-batch-size { flex: none; font-size: 12.5px; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; }
      .cp-batch-footer { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-top: 14px; }
      .cp-batch-footer-copy { flex: 1 1 230px; color: var(--dsw-alias-label-secondary); font-size: 12.5px; }
      .cp-batch-footer .cp-actions { margin-top: 0; flex: 1 1 auto; }
      div:has(> .cp-footer-action),
      div:has(> [data-slot-item] > .cp-footer-action),
      div:has(> div > .cp-footer-action),
      div:has(> div > [data-slot-item] > .cp-footer-action),
      div:has(> div > div > .cp-footer-action),
      div:has(> div > div > [data-slot-item] > .cp-footer-action) { flex-wrap: wrap; }
      .cp-footer-action {
        flex: 0 0 100%; width: 100%; display: flex; align-items: center; gap: 8px; margin: 0 0 4px;
        padding: 9px 12px; min-height: 38px; box-sizing: border-box;
        appearance: none; border: 0; border-radius: 10px; cursor: pointer;
        color: var(--dsw-alias-label-secondary); background: transparent;
        font: inherit; font-size: 14px; text-align: left;
      }
      .cp-footer-action:hover { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-3)); }
      .cp-footer-action:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
      .cp-footer-action-rail { flex: 0 0 auto; width: 38px; height: 38px; padding: 0; margin: 0 auto 4px; justify-content: center; }
      .cp-footer-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .cp-empty { padding: 26px 14px; text-align: center; color: var(--dsw-alias-label-secondary); font-size: 14px; }
      .cp-sr { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
      @media (max-width: 480px) {
        .cp-dialog { padding: 20px; }
        .cp-head { gap: 9px; }
        .cp-title { font-size: 17px; }
        .cp-actions .cp-btn { flex: 1; }
        .cp-bin-item { flex-direction: column; gap: 8px; }
        .cp-bin-side { align-items: flex-start; width: 100%; }
        .cp-bin-actions { justify-content: flex-start; }
        .cp-batch-toolbar-copy { margin-left: 0; width: 100%; }
      }
      @media (pointer: coarse) {
        .cp-btn { min-height: 44px; }
        .cp-check { width: 20px; height: 20px; }
      }
      @media (prefers-reduced-motion: reduce) {
        .cp-spinner, .cp-dialog { animation: none; border-top-color: var(--dsw-alias-border-l2); }
      }
    `

    function formatBytes(value) {
      const n = Number(value) || 0
      if (n < 1024) return `${n} B`
      const units = ['KB', 'MB', 'GB', 'TB']
      let size = n / 1024
      let index = 0
      while (size >= 1024 && index < units.length - 1) { size /= 1024; index += 1 }
      return `${size >= 100 ? size.toFixed(0) : size >= 10 ? size.toFixed(1) : size.toFixed(2)} ${units[index]}`
    }

    function formatRetention(ms, t) {
      const value = Number(ms) || 0
      const day = 24 * 60 * 60 * 1000
      const hour = 60 * 60 * 1000
      if (value > 0 && value % day === 0) {
        const n = value / day
        return t(n === 1 ? 'unit.day' : 'unit.days', { n })
      }
      const n = Math.max(1, Math.round(value / hour))
      return t(n === 1 ? 'unit.hour' : 'unit.hours', { n })
    }

    function formatDateTime(epochMs) {
      const value = Number(epochMs)
      if (!Number.isFinite(value)) return ''
      try {
        return new Date(value).toLocaleString(undefined, {
          month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
        })
      } catch {
        return new Date(value).toLocaleString()
      }
    }

    async function requestJson(url, options) {
      let response
      try {
        response = await fetch(url, { credentials: 'same-origin', ...options })
      } catch (error) {
        const wrapped = new Error(String(error?.message ?? error))
        wrapped.code = 'network-error'
        throw wrapped
      }
      const payload = await response.json().catch(() => null)
      if (!response.ok || payload === null) {
        const error = new Error(payload?.message ?? `HTTP ${response.status}`)
        error.code = payload?.code ?? `http-${response.status}`
        error.payload = payload
        throw error
      }
      return payload
    }

    function createStore(initial = null) {
      let value = initial
      const listeners = new Set()
      return {
        get: () => value,
        set(next) { value = next; for (const listener of [...listeners]) listener() },
        subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
      }
    }

    function MenuIcon({ size = 16 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 16 16', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.25, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true,
      },
        h('path', { d: 'M3.4 4.3h7.2l2.1 2.1v1.8' }),
        h('path', { d: 'M3.4 4.3v7.6a1.2 1.2 0 0 0 1.2 1.2h3.3' }),
        h('path', { d: 'M5.5 2.8h4.3l2.5 2.5v1.3' }),
        h('path', { d: 'M12.1 8.2c.2 1.3-.7 2-.5 3.1.1.8.6 1.4 1.2 1.8.9-.4 1.5-1.2 1.6-2.2.1-1.1-.7-2.1-2.3-2.9Z', fill: 'currentColor', stroke: 'none' }))
    }

    function BinIcon({ size = 16 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 16 16', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true,
      },
        h('path', { d: 'M2.8 4.4h10.4M5.3 4.4V3.1a1 1 0 0 1 1-1h3.4a1 1 0 0 1 1 1v1.3' }),
        h('path', { d: 'M4.1 4.4 4.8 13a1.1 1.1 0 0 0 1.1 1h4.2a1.1 1.1 0 0 0 1.1-1l.7-8.6' }),
        h('path', { d: 'M6.7 7v4M9.3 7v4' }))
    }

    function BatchIcon({ size = 16 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 16 16', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true,
      },
        h('rect', { x: 2, y: 2.6, width: 3, height: 3, rx: 0.6 }),
        h('path', { d: 'M7.3 4.1h6.5M3 3.6l.7.7 1.4-1.5' }),
        h('rect', { x: 2, y: 6.7, width: 3, height: 3, rx: 0.6 }),
        h('path', { d: 'M7.3 8.2h6.5M3 7.7l.7.7 1.4-1.5' }),
        h('rect', { x: 2, y: 10.8, width: 3, height: 3, rx: 0.6 }),
        h('path', { d: 'M7.3 12.3h6.5M3 11.8l.7.7 1.4-1.5' }))
    }

    function DialogIcon() {
      return h('svg', { width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M5.3 3.8h8.1l4.1 4.1v8.9a1.8 1.8 0 0 1-1.8 1.8H7.1a1.8 1.8 0 0 1-1.8-1.8V5.6a1.8 1.8 0 0 1 1.8-1.8Z', stroke: 'currentColor', strokeWidth: 1.5, strokeLinejoin: 'round' }),
        h('path', { d: 'M13.2 3.8v4.1h4.1M8.6 11.2h5.7M8.6 14.2h3.5', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round' }),
        h('path', { d: 'M18.8 10.2c.2 2.1-1.2 3.1-1 5 .1 1.4.9 2.4 1.8 3 1.5-.7 2.4-1.9 2.5-3.6.1-1.8-1.1-3.4-3.3-4.4Z', fill: 'currentColor' }))
    }

    function CheckIcon({ warning = false }) {
      if (warning) {
        return h('svg', { width: 23, height: 23, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true },
          h('path', { d: 'M12 3.8 21 19.5H3L12 3.8Z', stroke: 'currentColor', strokeWidth: 1.8, strokeLinejoin: 'round' }),
          h('path', { d: 'M12 9.4v4.2', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' }),
          h('circle', { cx: 12, cy: 16.4, r: 1, fill: 'currentColor' }))
      }
      return h('svg', { width: 23, height: 23, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'm5.2 12.4 4.1 4.1 9.5-9.5', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }))
    }

    function errorText(error, t) {
      switch (error?.code) {
        case 'session-active': return t('dialog.active')
        case 'session-running': return t('dialog.running')
        case 'attachment-scan-failed': return t('dialog.scanFailed')
        case 'session-not-found': return t('dialog.notFound')
        case 'network-error': return t('dialog.uncertain')
        case 'pending-journal-full': return t('dialog.retryLater')
        case 'bin-expired': return t('dialog.binExpired')
        default: return t('dialog.errorGeneric')
      }
    }

    function managerErrorText(error, t) {
      switch (error?.code) {
        case 'network-error': return t('dialog.uncertain')
        case 'bin-expired': return t('dialog.binExpired')
        case 'restore-conflict': return t('bin.restoreConflict')
        case 'bin-payload-missing': return t('bin.payloadMissing')
        case 'bin-item-not-found': return t('bin.itemMissing')
        case 'bin-item-damaged': return t('bin.itemDamaged')
        case 'restore-copy-failed': return t('bin.copyFailed')
        case 'invalid-retention': return t('bin.invalid')
        default: return t('dialog.errorGeneric')
      }
    }

    function rawError(error) {
      if (error === null || error === undefined) return ''
      const code = typeof error.code === 'string' ? error.code : ''
      const message = error?.message || String(error)
      return code ? `${code}: ${message}` : message
    }

    function technicalLines(result) {
      return [...(result.warnings ?? []), ...(result.residual ?? [])].map((item) =>
        typeof item === 'string' ? item : [item.step, item.code, item.message].filter(Boolean).join(' · '))
    }

    function resultMessage(result, t) {
      const complete = result.complete === true
      const moved = result.mode === 'bin'
      const count = result.deletedIds?.length ?? 0
      const size = formatBytes(result.freedBytes ?? 0)
      if (moved) {
        const duration = formatRetention(result.retention?.retentionMs ?? 0, t)
        const date = formatDateTime(result.expiresAt)
        return {
          complete,
          title: t(complete ? 'dialog.binSuccessTitle' : 'dialog.binPartialTitle'),
          body: t(complete ? 'dialog.binSuccessBody' : 'dialog.binPartialBody', { n: count, date, duration, size }),
        }
      }
      return {
        complete,
        title: t(complete ? 'dialog.doneTitle' : 'dialog.partialTitle'),
        body: t(complete ? 'dialog.doneBody' : 'dialog.partialBody', { n: count, size }),
      }
    }

    function PlanList({ plan, t, mode }) {
      const b = plan.breakdown
      const rows = []
      if (b.logs.sessions > 0 || b.logs.bytes > 0) {
        rows.push({
          key: 'logs', title: t('item.logs'), value: formatBytes(b.logs.bytes),
          sub: t('item.logs.sub', { sessions: b.logs.sessions, files: b.logs.files }),
        })
      }
      if (b.attachments.objects > 0) {
        rows.push({
          key: 'attachments', title: t('item.attachments'), value: formatBytes(b.attachments.bytes),
          sub: t('item.attachments.sub', { objects: b.attachments.objects, shared: b.attachments.shared }),
        })
      }
      if (b.projection.records > 0) {
        rows.push({
          key: 'projection', title: t('item.projection'), value: formatBytes(b.projection.bytes),
          sub: t('item.projection.sub', { records: b.projection.records, files: b.projection.files }),
        })
      }
      if (b.contextCache.entries > 0) {
        rows.push({
          key: 'context', title: t('item.context'), value: formatBytes(b.contextCache.bytes),
          sub: t('item.context.sub', { entries: b.contextCache.entries, shards: b.contextCache.shards }),
        })
      }
      if (b.spill.directories > 0) {
        rows.push({
          key: 'spill', title: t('item.spill'), value: formatBytes(b.spill.bytes),
          sub: t('item.spill.sub', { files: b.spill.files, directories: b.spill.directories }),
        })
      }
      if (b.imageCache.objects > 0) {
        rows.push({
          key: 'imageCache', title: t('item.imageCache'), value: formatBytes(b.imageCache.bytes),
          sub: t('item.imageCache.sub'),
        })
      }
      if (b.metadata.workspaces + b.metadata.archiveAndPin > 0) {
        rows.push({
          key: 'metadata', title: t('item.metadata'), value: t('item.cleaned'),
          sub: t('item.metadata.sub', { workspaces: b.metadata.workspaces, other: b.metadata.archiveAndPin }),
        })
      }
      return h('div', null,
        rows.length === 0
          ? h('div', { className: 'cp-notice' }, t('item.empty'))
          : h('div', { className: 'cp-list' }, rows.map((row) => h('div', { className: 'cp-row', key: row.key },
            h('div', { className: 'cp-row-copy' },
              h('div', { className: 'cp-row-title' }, row.title),
              h('div', { className: 'cp-row-sub' }, row.sub)),
            h('div', { className: 'cp-row-value' }, row.value)))),
        rows.length > 0 ? h('div', { className: 'cp-total' },
          h('span', null, t(mode === 'bin' ? 'dialog.totalBin' : 'dialog.total')),
          h('span', { className: 'cp-total-value' }, formatBytes(plan.totalBytes))) : null,
        h('p', { className: 'cp-footnote' }, t('item.note')))
    }

    function PurgeDialog({ request, ctx, t, onClose, onMutated }) {
      const [includeDescendants, setIncludeDescendants] = React.useState(false)
      const [ack, setAck] = React.useState(false)
      const [phase, setPhase] = React.useState('loading')
      const [plan, setPlan] = React.useState(null)
      const [error, setError] = React.useState(null)
      const [failureKind, setFailureKind] = React.useState('prepare')
      const [busy, setBusy] = React.useState(false)
      const [result, setResult] = React.useState(null)
      const [refreshToken, setRefreshToken] = React.useState(0)
      const dialogRef = React.useRef(null)
      const overlayRef = React.useRef(null)
      const uid = React.useId().replace(/:/g, '')
      const derivedId = `cp-derived-${uid}`
      const derivedHintId = `cp-derived-hint-${uid}`
      const ackId = `cp-ack-${uid}`
      const mode = request.mode === 'bin' ? 'bin' : 'permanent'
      const modeBin = mode === 'bin'
      const requestIds = Array.isArray(request.sessionIds) ? request.sessionIds : [request.sessionId]
      const requestKey = `${mode}:${requestIds.join(',')}`

      React.useEffect(() => {
        setIncludeDescendants(false)
        setAck(false)
        setResult(null)
        setBusy(false)
        setError(null)
        setFailureKind('prepare')
        setPlan(null)
        setPhase('loading')
      }, [requestKey])

      React.useEffect(() => {
        let alive = true
        setAck(false)
        setPhase('loading')
        setError(null)
        setFailureKind('prepare')
        setPlan(null)
        requestJson(BATCH_INSPECT_PATH, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ sessionIds: requestIds, includeDescendants }),
        }).then((nextPlan) => {
          if (!alive) return
          setPlan(nextPlan)
          setPhase('ready')
        }).catch((nextError) => {
          if (!alive) return
          setError(nextError)
          setFailureKind('prepare')
          setPhase('error')
        })
        return () => { alive = false }
      }, [requestKey, includeDescendants, refreshToken])

      React.useEffect(() => {
        if (dialogRef.current !== null) dialogRef.current.focus()
      }, [phase, result])

      React.useEffect(() => {
        const overlay = overlayRef.current
        if (overlay === null) return undefined
        const touched = []
        let node = overlay
        while (node !== null && node.parentElement !== null && node.parentElement !== document.documentElement) {
          const parent = node.parentElement
          for (const sibling of parent.children) {
            if (sibling === node || !(sibling instanceof HTMLElement)) continue
            touched.push({
              element: sibling,
              inert: sibling.hasAttribute('inert'),
              ariaHidden: sibling.getAttribute('aria-hidden'),
            })
            sibling.setAttribute('inert', '')
            sibling.setAttribute('aria-hidden', 'true')
          }
          node = parent
        }
        return () => {
          for (const item of touched.reverse()) {
            if (!item.inert) item.element.removeAttribute('inert')
            if (item.ariaHidden === null) item.element.removeAttribute('aria-hidden')
            else item.element.setAttribute('aria-hidden', item.ariaHidden)
          }
          // The context-menu trigger usually unmounts with its menu. Fall back
          // to the selected conversation row when it can no longer take focus.
          const fallback = document.querySelector('[role="treeitem"][aria-selected="true"]')
          const target = request.trigger instanceof HTMLElement && request.trigger.isConnected
            ? request.trigger
            : fallback
          if (target !== null && typeof target?.focus === 'function') {
            setTimeout(() => { try { target.focus({ preventScroll: true }) } catch {} }, 0)
          }
        }
      }, [requestKey])

      React.useEffect(() => {
        const onKeyDown = (event) => {
          if (event.key === 'Escape' && !busy) {
            event.preventDefault()
            onClose()
          }
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
      }, [busy, onClose])

      function keepFocusInside(event) {
        if (event.key !== 'Tab' || dialogRef.current === null) return
        const container = dialogRef.current
        const focusable = [...container.querySelectorAll(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
        )].filter((element) => element.getClientRects().length > 0)
        if (focusable.length === 0) {
          event.preventDefault()
          container.focus()
          return
        }
        const first = focusable[0]
        const last = focusable[focusable.length - 1]
        const active = document.activeElement
        if (event.shiftKey) {
          if (active === first || active === container || !container.contains(active)) {
            event.preventDefault()
            last.focus()
          }
        } else if (active === last || active === container || !container.contains(active)) {
          event.preventDefault()
          first.focus()
        }
      }

      async function performDelete() {
        if (busy || plan === null || !plan.canDelete || !ack) return
        setBusy(true)
        setError(null)
        let wasMain = false
        if (requestIds.length === 1) {
          try {
            const info = ctx.get?.('sessions')?.retainInfo?.(requestIds[0])?.getSnapshot?.()
            wasMain = (info?.retainedBy?.mainView ?? 0) > 0
          } catch {}
        }
        try {
          const response = await requestJson(BATCH_DELETE_PATH, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ sessionIds: requestIds, includeDescendants, mode, confirm: true }),
          })
          setResult(response)
          try { onMutated?.() } catch {}
          try {
            const sessions = ctx.get?.('sessions')
            for (const id of response.deletedIds ?? []) {
              try { sessions?.handleSessionRemoved?.(id) } catch {}
            }
            if (typeof sessions?.refresh === 'function') await sessions.refresh()
            if (typeof sessions?.refresh === 'function') {
              // A resident Agent may finish releasing its last client reference
              // a moment after the removal event. Pull once more so a stale
              // row cannot survive that race.
              setTimeout(() => { try { void Promise.resolve(sessions.refresh()).catch(() => {}) } catch {} }, 700)
            }
            if (wasMain && response.deletedIds?.includes(requestIds[0])) {
              try { ctx.get?.('uiWorkspace')?.startSession?.() } catch {}
            }
          } catch {}
        } catch (nextError) {
          setError(nextError)
          setFailureKind(nextError?.code === 'network-error' ? 'uncertain' : 'delete')
          setPhase('error')
          try {
            const sessions = ctx.get?.('sessions')
            const payload = nextError?.payload
            if (nextError?.code === 'network-error' || payload?.partial) {
              for (const id of payload?.deletedIds ?? []) {
                try { sessions?.handleSessionRemoved?.(id) } catch {}
              }
              if (typeof sessions?.refresh === 'function') {
                await sessions.refresh().catch(() => {})
                setTimeout(() => { try { void Promise.resolve(sessions.refresh()).catch(() => {}) } catch {} }, 700)
              }
            }
          } catch {}
        } finally {
          setBusy(false)
        }
      }

      const titleId = `cp-title-${uid}`
      const isBatch = requestIds.length > 1
      const conversationTitle = request.displayTitle || plan?.root?.title || plan?.roots?.[0]?.title || requestIds[0]
      const dialogTitleText = modeBin
        ? (isBatch ? t('dialog.batchBinTitle') : t('dialog.binTitle'))
        : (isBatch ? t('dialog.batchPermanentTitle') : t('dialog.title'))
      const blockerReason = plan?.blockers?.some((entry) => entry.reason === 'running') ? 'running' : 'active'
      const issueCodes = new Set((plan?.issues ?? []).map((entry) => entry.code))
      const scanningIssue = [...issueCodes].some((code) => code === 'unknown-attachment' || code === 'target-log-unreadable'
        || code === 'remaining-log-unreadable' || code === 'attachment-path-unavailable')
      const notFound = issueCodes.has('not-found')
      const blocked = plan !== null && !plan.canDelete
      const canConfirm = plan !== null && plan.canDelete && ack && !busy
      const outcome = result !== null ? resultMessage(result, t) : null

      let body
      if (result !== null && outcome !== null) {
        const complete = result.complete === true
        const details = technicalLines(result)
        body = h('div', null,
          h('div', { className: `cp-done-glyph${complete ? '' : ' cp-done-glyph-warn'}` }, h(CheckIcon, { warning: !complete })),
          h('h2', { id: titleId, className: 'cp-title' }, outcome.title),
          h('p', { className: 'cp-sub' }, outcome.body),
          !complete ? h('div', { className: 'cp-notice cp-notice-warn' }, h('div', { className: 'cp-notice-title' }, t('dialog.partialRetry'))) : null,
          !complete && details.length > 0 ? h('details', { className: 'cp-details' },
            h('summary', null, t('dialog.partialDetails', { n: details.length })),
            h('pre', null, details.join('\n'))) : null,
          h('div', { className: 'cp-actions' }, h('button', { type: 'button', className: 'cp-btn cp-btn-primary', onClick: onClose }, t('dialog.close'))))
      } else if (phase === 'loading') {
        body = h('div', null,
          h('div', { className: 'cp-loading' },
            h('div', { className: 'cp-spinner', 'aria-hidden': true }),
            h('div', null, h('div', { id: titleId, className: 'cp-loading-title' }, t('dialog.loading')), h('div', { className: 'cp-loading-sub' }, t('dialog.loadingHint')))),
          h('div', { className: 'cp-actions' }, h('button', { type: 'button', className: 'cp-btn', onClick: onClose }, t('dialog.cancel'))))
      } else if (phase === 'error' && error !== null) {
        const errorTitle = failureKind === 'uncertain' ? t('dialog.uncertainTitle')
          : failureKind === 'delete' ? t('dialog.deleteErrorTitle') : t('dialog.errorTitle')
        const technical = rawError(error)
        body = h('div', null,
          h('h2', { id: titleId, className: 'cp-title' }, errorTitle),
          h('div', { className: 'cp-notice cp-notice-danger', role: 'alert' }, errorText(error, t)),
          technical.length > 0 ? h('details', { className: 'cp-details' },
            h('summary', null, t('dialog.errorDetails')),
            h('pre', null, technical)) : null,
          h('div', { className: 'cp-actions' },
            h('button', { type: 'button', className: 'cp-btn', onClick: onClose }, t('dialog.close')),
            h('button', { type: 'button', className: 'cp-btn cp-btn-primary', onClick: () => setRefreshToken((value) => value + 1) }, t('dialog.retry'))))
      } else if (plan !== null) {
        body = h('div', null,
          h('h2', { id: titleId, className: 'cp-title' }, dialogTitleText),
          isBatch ? h('div', { className: 'cp-conversation' },
            h('div', { className: 'cp-eyebrow' }, t('dialog.selectedConversations')),
            h('div', { className: 'cp-conversation-title' }, t('dialog.nConversations', { n: plan.roots?.length ?? requestIds.length })),
            h('ul', { className: 'cp-picked' }, (plan.roots ?? []).map((entry) => h('li', { key: entry.id, title: entry.id },
              `${entry.title} · ${formatBytes(entry.bytes)}`)))) : h('div', { className: 'cp-conversation' },
            h('div', { className: 'cp-eyebrow' }, t('dialog.conversation')),
            h('div', { className: 'cp-conversation-title', title: conversationTitle }, conversationTitle),
            h('div', { className: 'cp-session-id' }, requestIds[0])),
          !blocked ? h('div', { className: `cp-notice ${modeBin ? 'cp-notice-info' : 'cp-notice-danger'}` },
            modeBin
              ? t('dialog.binWarning', {
                date: formatDateTime(Date.now() + (plan.retention?.retentionMs ?? 0)),
                duration: formatRetention(plan.retention?.retentionMs ?? 0, t),
              })
              : t('dialog.irreversible')) : null,
          blocked ? h('div', { className: 'cp-notice cp-notice-danger', role: 'alert' },
            h('div', { className: 'cp-notice-title' }, t('dialog.blockedTitle')),
            h('div', null, notFound ? t('dialog.notFound')
              : plan.blockers?.length > 0 ? t(blockerReason === 'running' ? 'dialog.running' : 'dialog.active')
                : scanningIssue ? t('dialog.scanFailed') : t('dialog.blockedGeneric')),
            scanningIssue && !notFound && plan.blockers?.length === 0 ? h('ul', { className: 'cp-warning-list' },
              [...issueCodes].filter((code) => code !== 'not-found').map((code) => h('li', { key: code },
                code === 'unknown-attachment' ? t('dialog.issueUnknown')
                  : code === 'target-log-unreadable' ? t('dialog.issueTarget')
                    : code === 'remaining-log-unreadable' ? t('dialog.issueRemaining')
                      : t('dialog.issuePath')))) : null) : null,
          plan.exists ? h('div', { className: 'cp-eyebrow', style: { marginTop: '14px' } }, t(modeBin ? 'dialog.spaceBin' : 'dialog.space')) : null,
          plan.exists ? h(PlanList, { plan, t, mode }) : null,
          plan.descendants?.length > 0 ? h('div', { className: 'cp-option' },
            h('input', {
              id: derivedId, type: 'checkbox', className: 'cp-check', 'aria-describedby': derivedHintId,
              checked: includeDescendants, disabled: busy,
              onChange: (event) => setIncludeDescendants(event.target.checked),
            }),
            h('div', { className: 'cp-option-copy' },
              h('label', { htmlFor: derivedId, className: 'cp-option-label' }, t('dialog.include', { n: plan.descendants.length })),
              h('div', { id: derivedHintId, className: 'cp-option-hint' }, t('dialog.includeHint')),
              h('ul', { className: 'cp-derived' },
                plan.descendants.map((entry) => h('li', { key: entry.id, title: entry.title }, `${entry.title} · ${formatBytes(entry.bytes)}`))))) : null,
          plan.canDelete ? h('label', { className: 'cp-option', htmlFor: ackId },
            h('input', {
              id: ackId, type: 'checkbox', className: 'cp-check',
              checked: ack, disabled: busy, onChange: (event) => setAck(event.target.checked),
            }),
            h('span', { className: 'cp-option-copy cp-option-label' }, t(modeBin ? 'dialog.ackBin' : 'dialog.ack'))) : null,
          h('div', { className: 'cp-actions' },
            h('button', { type: 'button', className: 'cp-btn', disabled: busy, onClick: onClose }, blocked ? t('dialog.close') : t('dialog.cancel')),
            !blocked ? h('button', {
              type: 'button', className: `cp-btn ${modeBin ? 'cp-btn-primary' : 'cp-btn-danger'}`, disabled: !canConfirm, onClick: performDelete,
            }, busy ? t(modeBin ? 'dialog.binning' : 'dialog.deleting') : t(modeBin ? 'dialog.moveToBin' : 'dialog.delete')) : null))
      } else {
        body = null
      }

      let liveText = ''
      if (result !== null && outcome !== null) {
        liveText = outcome.body
      } else if (phase === 'loading') {
        liveText = t('dialog.loading')
      } else if (phase === 'error' && error !== null) {
        liveText = errorText(error, t)
      } else if (busy) {
        liveText = t(modeBin ? 'dialog.binning' : 'dialog.announceDeleting')
      } else if (plan !== null) {
        liveText = plan.canDelete
          ? t('dialog.announcePlan', { n: plan.selectedCount, size: formatBytes(plan.totalBytes) })
          : t(blockerReason === 'running' ? 'dialog.running' : 'dialog.active')
      }

      return h('div', {
        ref: overlayRef,
        className: 'cp-overlay',
        onMouseDown: (event) => { if (event.target === event.currentTarget && !busy) onClose() },
      }, h('div', {
        ref: dialogRef, className: 'cp-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId,
        tabIndex: -1, onKeyDown: keepFocusInside,
      }, body, h('span', { className: 'cp-sr', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' }, liveText)))
    }

    function PurgeOverlay({ store, ctx, t, onMutated }) {
      const request = React.useSyncExternalStore(store.subscribe, store.get)
      if (request === null) return null
      return h(PurgeDialog, { request, ctx, t, onClose: () => store.set(null), onMutated })
    }

    function ManagerButton({ wide, view, managerStore, t }) {
      const isBin = view === 'bin'
      const label = t(isBin ? 'manager.buttonBin' : 'manager.buttonBatch')
      const open = () => {
        const trigger = typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null
        const current = managerStore.get() ?? {}
        managerStore.set({ ...current, open: true, view: isBin ? 'bin' : 'batch', trigger })
      }
      return h('button', {
        type: 'button',
        className: `cp-footer-action${wide ? '' : ' cp-footer-action-rail'}`,
        title: label, 'aria-label': label, onClick: open,
      }, h(isBin ? BinIcon : BatchIcon, { size: 18 }), wide ? h('span', { className: 'cp-footer-label' }, label) : null)
    }

    function ManagerOverlay({ managerStore, dialogStore, ctx, t }) {
      const state = React.useSyncExternalStore(managerStore.subscribe, managerStore.get)
      if (!state?.open) return null
      return h(ManagerDialog, { state, managerStore, dialogStore, ctx, t })
    }

    function ManagerDialog({ state, managerStore, dialogStore, ctx, t }) {
      const view = state.view === 'batch' ? 'batch' : 'bin'
      const refresh = state.refresh ?? 0
      const childDialog = React.useSyncExternalStore(dialogStore.subscribe, dialogStore.get)
      const dialogRef = React.useRef(null)
      const overlayRef = React.useRef(null)
      const settingsDirty = React.useRef(false)
      const uid = React.useId().replace(/:/g, '')
      const titleId = `cp-manager-title-${uid}`
      const [localRefresh, setLocalRefresh] = React.useState(0)
      const [binData, setBinData] = React.useState(null)
      const [binLoading, setBinLoading] = React.useState(true)
      const [binError, setBinError] = React.useState(null)
      const [retentionValue, setRetentionValue] = React.useState('7')
      const [retentionUnit, setRetentionUnit] = React.useState('days')
      const [savingSettings, setSavingSettings] = React.useState(false)
      const [restoringId, setRestoringId] = React.useState(null)
      const [purgingId, setPurgingId] = React.useState(null)
      const [confirmPurgeId, setConfirmPurgeId] = React.useState(null)
      const [notice, setNotice] = React.useState(null)
      const [actionError, setActionError] = React.useState(null)
      const [batchItems, setBatchItems] = React.useState([])
      const [batchSettings, setBatchSettings] = React.useState(null)
      const [batchLoading, setBatchLoading] = React.useState(false)
      const [batchError, setBatchError] = React.useState(null)
      const [selectedIds, setSelectedIds] = React.useState(() => new Set())
      const [query, setQuery] = React.useState('')
      const managerBusy = savingSettings || restoringId !== null || purgingId !== null

      const closeManager = () => {
        const current = managerStore.get() ?? state
        managerStore.set({ ...current, open: false })
      }
      const retryLocal = () => setLocalRefresh((value) => value + 1)

      React.useEffect(() => {
        if (view !== 'bin') return undefined
        let alive = true
        const load = async (initial) => {
          if (initial) { setBinLoading(true); setBinError(null) }
          try {
            const data = await requestJson(BIN_PATH)
            if (!alive) return
            setBinData(data)
            setBinError(null)
            if (!settingsDirty.current) {
              setRetentionValue(String(data.settings.value))
              setRetentionUnit(data.settings.unit)
            }
          } catch (error) {
            if (alive) setBinError(error)
          } finally {
            if (alive && initial) setBinLoading(false)
          }
        }
        void load(true)
        const timer = setInterval(() => { void load(false) }, 4000)
        return () => { alive = false; clearInterval(timer) }
      }, [view, refresh, localRefresh])

      React.useEffect(() => {
        if (view !== 'batch') return undefined
        let alive = true
        setBatchLoading(true)
        setBatchError(null)
        requestJson(BATCH_LIST_PATH).then((data) => {
          if (!alive) return
          const items = Array.isArray(data.items) ? data.items : []
          setBatchItems(items)
          if (data.settings) setBatchSettings(data.settings)
          setSelectedIds((previous) => {
            const valid = new Set(items.map((item) => item.id))
            const next = new Set([...previous].filter((id) => valid.has(id)))
            return next.size === previous.size ? previous : next
          })
        }).catch((error) => {
          if (alive) setBatchError(error)
        }).finally(() => {
          if (alive) setBatchLoading(false)
        })
        return () => { alive = false }
      }, [view, refresh, localRefresh])

      React.useEffect(() => {
        if (dialogRef.current !== null) dialogRef.current.focus()
      }, [])

      React.useEffect(() => {
        const overlay = overlayRef.current
        if (overlay === null) return undefined
        const touched = []
        let node = overlay
        while (node !== null && node.parentElement !== null && node.parentElement !== document.documentElement) {
          const parent = node.parentElement
          for (const sibling of parent.children) {
            if (sibling === node || !(sibling instanceof HTMLElement)) continue
            touched.push({ element: sibling, inert: sibling.hasAttribute('inert'), ariaHidden: sibling.getAttribute('aria-hidden') })
            sibling.setAttribute('inert', '')
            sibling.setAttribute('aria-hidden', 'true')
          }
          node = parent
        }
        return () => {
          for (const item of touched.reverse()) {
            if (!item.inert) item.element.removeAttribute('inert')
            if (item.ariaHidden === null) item.element.removeAttribute('aria-hidden')
            else item.element.setAttribute('aria-hidden', item.ariaHidden)
          }
          const fallback = document.querySelector('[role="treeitem"][aria-selected="true"]')
          const target = state.trigger instanceof HTMLElement && state.trigger.isConnected ? state.trigger : fallback
          if (target !== null && typeof target?.focus === 'function') {
            setTimeout(() => { try { target.focus({ preventScroll: true }) } catch {} }, 0)
          }
        }
      }, [])

      React.useEffect(() => {
        const onKeyDown = (event) => {
          if (event.key === 'Escape' && childDialog === null && !managerBusy) {
            event.preventDefault()
            closeManager()
          }
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
      }, [childDialog, managerBusy])

      function keepFocusInside(event) {
        if (event.key !== 'Tab' || dialogRef.current === null) return
        const container = dialogRef.current
        const focusable = [...container.querySelectorAll(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
        )].filter((element) => element.getClientRects().length > 0)
        if (focusable.length === 0) {
          event.preventDefault()
          container.focus()
          return
        }
        const first = focusable[0]
        const last = focusable[focusable.length - 1]
        const active = document.activeElement
        if (event.shiftKey) {
          if (active === first || active === container || !container.contains(active)) {
            event.preventDefault()
            last.focus()
          }
        } else if (active === last || active === container || !container.contains(active)) {
          event.preventDefault()
          first.focus()
        }
      }

      async function saveSettings() {
        const parsed = Number(retentionValue)
        const max = retentionUnit === 'hours' ? 8760 : 3650
        if (!Number.isInteger(parsed) || parsed < 1 || parsed > max) {
          setActionError(t('bin.invalid'))
          return
        }
        setSavingSettings(true)
        setActionError(null)
        setNotice(null)
        try {
          const data = await requestJson(BIN_SETTINGS_PATH, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ retentionValue: parsed, retentionUnit }),
          })
          settingsDirty.current = false
          setBinData((previous) => previous === null ? previous : { ...previous, settings: data.settings })
          setBatchSettings(data.settings)
          setNotice(t('bin.saved'))
          retryLocal()
        } catch (error) {
          setActionError(error)
        } finally {
          setSavingSettings(false)
        }
      }

      async function refreshSessions() {
        try {
          const sessions = ctx.get?.('sessions')
          if (typeof sessions?.refresh === 'function') await sessions.refresh()
          if (typeof sessions?.refresh === 'function') {
            setTimeout(() => { try { void Promise.resolve(sessions.refresh()).catch(() => {}) } catch {} }, 700)
          }
        } catch {}
      }

      async function restoreItem(item) {
        setRestoringId(item.id)
        setActionError(null)
        setNotice(null)
        setConfirmPurgeId(null)
        try {
          await requestJson(BIN_RESTORE_PATH, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ binId: item.id }),
          })
          setNotice(t('bin.restored', { title: item.title }))
          await refreshSessions()
          retryLocal()
        } catch (error) {
          setActionError(error)
          retryLocal()
        } finally {
          setRestoringId(null)
        }
      }

      async function purgeItem(item) {
        setPurgingId(item.id)
        setActionError(null)
        setNotice(null)
        try {
          const data = await requestJson(BIN_PURGE_PATH, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ binId: item.id, confirm: true }),
          })
          setNotice(data.complete ? t('bin.purged', { size: formatBytes(data.freedBytes) }) : t('bin.purgePending'))
          setConfirmPurgeId(null)
          retryLocal()
        } catch (error) {
          setActionError(error)
        } finally {
          setPurgingId(null)
        }
      }

      function toggleSelected(id) {
        setSelectedIds((previous) => {
          const next = new Set(previous)
          if (next.has(id)) next.delete(id)
          else next.add(id)
          return next
        })
      }

      function openSelectedDialog(mode) {
        const ids = batchItems.filter((item) => selectedIds.has(item.id)).map((item) => item.id)
        if (ids.length === 0) return
        // Close the manager before opening the confirmation overlay. Keeping
        // two modal layers mounted at once would nest two background-inert
        // passes and make the page inaccessible to assistive technologies.
        const current = managerStore.get() ?? state
        managerStore.set({ ...current, open: false })
        dialogStore.set({ mode, sessionIds: ids, trigger: null })
      }

      function noticeBlock() {
        if (actionError !== null) {
          const plain = typeof actionError === 'string'
          return h('div', { className: 'cp-notice cp-notice-danger', role: 'alert' },
            h('div', null, plain ? actionError : managerErrorText(actionError, t)),
            !plain ? h('details', { className: 'cp-details' },
              h('summary', null, t('dialog.errorDetails')),
              h('pre', null, rawError(actionError))) : null)
        }
        if (notice !== null) return h('div', { className: 'cp-notice cp-notice-success', role: 'status' }, notice)
        return null
      }

      function renderBinPanel() {
        if (binLoading && binData === null) {
          return h('div', { className: 'cp-loading' },
            h('div', { className: 'cp-spinner', 'aria-hidden': true }),
            h('div', { className: 'cp-loading-title' }, t('bin.loading')))
        }
        if (binData === null) {
          return h('div', null,
            h('div', { className: 'cp-notice cp-notice-danger', role: 'alert' }, t('bin.error')),
            binError !== null ? h('details', { className: 'cp-details' }, h('summary', null, t('dialog.errorDetails')), h('pre', null, rawError(binError))) : null,
            h('div', { className: 'cp-actions' }, h('button', { type: 'button', className: 'cp-btn', onClick: retryLocal }, t('bin.refresh'))))
        }
        const items = binData.items ?? []
        const damaged = Array.isArray(binData.damaged) ? binData.damaged : []
        return h('div', null,
          h('div', { className: 'cp-panel-head' },
            h('div', { className: 'cp-panel-head-copy' },
              h('p', { className: 'cp-hint', style: { marginTop: 0 } }, t('bin.desc')),
              items.length > 0 ? h('p', { className: 'cp-hint' }, t('bin.summary', { n: items.length, size: formatBytes(binData.totalBytes) })) : null),
            h('button', { type: 'button', className: 'cp-btn cp-btn-sm', onClick: retryLocal, disabled: binLoading }, t('bin.refresh'))),
          h('div', { className: 'cp-setting-row' },
            h('label', { className: 'cp-setting-label', htmlFor: `cp-retention-${uid}` }, t('bin.setting')),
            h('input', {
              id: `cp-retention-${uid}`, type: 'number', min: 1, max: retentionUnit === 'hours' ? 8760 : 3650, step: 1,
              className: 'cp-number', value: retentionValue, disabled: savingSettings,
              onChange: (event) => { settingsDirty.current = true; setRetentionValue(event.target.value) },
            }),
            h('select', {
              className: 'cp-select', 'aria-label': t('bin.setting'), value: retentionUnit, disabled: savingSettings,
              onChange: (event) => { settingsDirty.current = true; setRetentionUnit(event.target.value) },
            }, h('option', { value: 'hours' }, t('bin.hours')), h('option', { value: 'days' }, t('bin.days'))),
            h('button', { type: 'button', className: 'cp-btn', disabled: savingSettings, onClick: saveSettings },
              savingSettings ? t('bin.saving') : t('bin.save'))),
          h('p', { className: 'cp-hint' }, t('bin.settingHint')),
          noticeBlock(),
          binData.settings?.degraded === true
            ? h('div', { className: 'cp-notice cp-notice-warn', role: 'status' }, t('bin.settingDegraded'))
            : null,
          damaged.length > 0
            ? h('div', null,
              h('div', { className: 'cp-eyebrow', style: { marginTop: '14px' } }, t('bin.damagedTitle')),
              h('p', { className: 'cp-hint' }, t('bin.damagedDesc')),
              h('div', { className: 'cp-list-scroll cp-bin-list', role: 'list' }, damaged.map((item) => h('div', { className: 'cp-bin-item', key: item.id, role: 'listitem' },
                h('div', { className: 'cp-bin-copy' },
                  h('div', { className: 'cp-bin-title' }, t('bin.itemDamaged')),
                  h('div', { className: 'cp-session-id' }, item.id),
                  h('div', { className: 'cp-bin-meta' }, h('span', null, typeof item.reason === 'string' ? item.reason : 'unknown'))),
                h('div', { className: 'cp-bin-side' },
                  h('span', { className: 'cp-bin-size' }, formatBytes(item.sizeBytes ?? 0)))))))
            : null,
          items.length === 0
            ? (damaged.length === 0 ? h('div', { className: 'cp-notice' }, t('bin.empty')) : null)
            : h('div', { className: 'cp-list-scroll cp-bin-list', role: 'list' }, items.map((item) => h('div', { className: 'cp-bin-item', key: item.id, role: 'listitem' },
              h('div', { className: 'cp-bin-copy' },
                h('div', { className: 'cp-bin-title', title: item.title }, item.title),
                h('div', { className: 'cp-session-id' }, item.sessionId),
                h('div', { className: 'cp-bin-meta' },
                  h('span', null, `${t('bin.deletedAt')} ${formatDateTime(item.deletedAt)}`),
                  h('span', null, `${t('bin.expiresAt')} ${formatDateTime(item.expiresAt)}`),
                  item.expired ? h('span', { className: 'cp-bin-expired' }, t('bin.expired')) : null)),
              h('div', { className: 'cp-bin-side' },
                h('span', { className: 'cp-bin-size' }, formatBytes(item.sizeBytes)),
                h('div', { className: 'cp-bin-actions' },
                  confirmPurgeId === item.id
                    ? h(React.Fragment, null,
                      h('button', { type: 'button', className: 'cp-btn cp-btn-sm', disabled: purgingId === item.id, onClick: () => setConfirmPurgeId(null) }, t('bin.cancel')),
                      h('button', { type: 'button', className: 'cp-btn cp-btn-sm cp-btn-danger', disabled: purgingId === item.id, onClick: () => purgeItem(item) },
                        purgingId === item.id ? t('dialog.deleting') : t('bin.confirmPurge')))
                    : h(React.Fragment, null,
                      h('button', { type: 'button', className: 'cp-btn cp-btn-sm', disabled: restoringId !== null || purgingId !== null, onClick: () => restoreItem(item) },
                        restoringId === item.id ? t('bin.restoring') : t('bin.restore')),
                      h('button', { type: 'button', className: 'cp-btn cp-btn-sm', disabled: restoringId !== null || purgingId !== null, onClick: () => setConfirmPurgeId(item.id) }, t('bin.purge'))))))))) 
      }

      function renderBatchPanel() {
        const settings = batchSettings ?? binData?.settings ?? null
        const needle = query.trim().toLowerCase()
        const filtered = batchItems.filter((item) => needle === '' || item.title.toLowerCase().includes(needle) || item.id.toLowerCase().includes(needle))
        const selectedCount = selectedIds.size
        const selectedBytes = batchItems.filter((item) => selectedIds.has(item.id)).reduce((sum, item) => sum + item.bytes, 0)
        const durationMs = settings?.retentionMs ?? 0
        return h('div', null,
          h('div', { className: 'cp-panel-head' },
            h('div', { className: 'cp-panel-head-copy' }, h('p', { className: 'cp-hint', style: { marginTop: 0 } }, t('batch.desc'))),
            h('button', { type: 'button', className: 'cp-btn cp-btn-sm', onClick: retryLocal, disabled: batchLoading }, t('bin.refresh'))),
          h('div', { className: 'cp-batch-toolbar' },
            h('input', {
              type: 'search', className: 'cp-search-input', value: query, placeholder: t('batch.search'),
              'aria-label': t('batch.search'), onChange: (event) => setQuery(event.target.value),
            }),
            h('button', {
              type: 'button', className: 'cp-btn cp-btn-sm', disabled: filtered.length === 0 || batchLoading,
              onClick: () => setSelectedIds((previous) => { const next = new Set(previous); for (const item of filtered) next.add(item.id); return next }),
            }, t('batch.selectAll')),
            h('button', {
              type: 'button', className: 'cp-btn cp-btn-sm', disabled: selectedCount === 0,
              onClick: () => setSelectedIds(new Set()),
            }, t('batch.clearAll')),
            h('span', { className: 'cp-batch-toolbar-copy' }, t('batch.selectedCount', { n: selectedCount, size: formatBytes(selectedBytes) }))),
          batchError !== null ? h('div', { className: 'cp-notice cp-notice-danger', role: 'alert' }, t('batch.error')) : null,
          batchLoading && batchItems.length === 0
            ? h('div', { className: 'cp-loading' },
              h('div', { className: 'cp-spinner', 'aria-hidden': true }),
              h('div', { className: 'cp-loading-title' }, t('batch.loading')))
            : filtered.length === 0
              ? h('div', { className: 'cp-empty' }, t('batch.empty'))
              : h('div', { className: 'cp-list-scroll', role: 'group', 'aria-label': t('manager.titleBatch') }, filtered.map((item) => {
                const inputId = `cp-batch-${uid}-${item.id}`
                return h('label', { className: 'cp-batch-row', key: item.id, htmlFor: inputId },
                  h('input', {
                    id: inputId, type: 'checkbox', className: 'cp-check',
                    checked: selectedIds.has(item.id), onChange: () => toggleSelected(item.id),
                  }),
                  h('span', { className: 'cp-batch-row-copy' },
                    h('span', { className: 'cp-batch-title', title: item.title }, item.title),
                    h('span', { className: 'cp-batch-id' }, item.id)),
                  h('span', { className: 'cp-batch-size' }, formatBytes(item.bytes)))
              })),
          h('div', { className: 'cp-batch-footer' },
            h('div', { className: 'cp-batch-footer-copy' }, t('batch.retentionNote', { duration: formatRetention(durationMs, t) })),
            h('div', { className: 'cp-actions' },
              h('button', { type: 'button', className: 'cp-btn', onClick: closeManager }, t('manager.close')),
              h('button', {
                type: 'button', className: 'cp-btn cp-btn-primary', disabled: selectedCount === 0 || batchLoading,
                onClick: () => openSelectedDialog('bin'),
              }, t('batch.moveToBin')),
              h('button', {
                type: 'button', className: 'cp-btn cp-btn-danger', disabled: selectedCount === 0 || batchLoading,
                onClick: () => openSelectedDialog('permanent'),
              }, t('batch.permanentDelete')))))
      }

      return h('div', {
        ref: overlayRef,
        className: 'cp-overlay',
        onMouseDown: (event) => { if (event.target === event.currentTarget && !managerBusy) closeManager() },
      }, h('div', {
        ref: dialogRef, className: 'cp-dialog cp-manager-dialog', role: 'dialog', 'aria-modal': 'true',
        'aria-labelledby': titleId, tabIndex: -1, onKeyDown: keepFocusInside,
      },
        h('div', { className: 'cp-panel-head', style: { alignItems: 'center', marginBottom: '12px' } },
          h('h2', { id: titleId, className: 'cp-title' }, t(view === 'bin' ? 'manager.titleBin' : 'manager.titleBatch')),
          h('button', { type: 'button', className: 'cp-close', onClick: closeManager, 'aria-label': t('manager.close'), disabled: managerBusy }, '×')),
        view === 'bin' ? renderBinPanel() : renderBatchPanel(),
        h('span', { className: 'cp-sr', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' }, notice ?? '')))
    }

    return {
      inject: ['contextMenus', 'slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, DICT), 'dsh-conversation-purge: dictionaries')
        const t = ctx.locale.bind(NS)
        const dialogStore = createStore()
        const managerStore = createStore({ open: false, view: 'bin', refresh: 0, trigger: null })
        const bumpManager = () => {
          const current = managerStore.get() ?? { open: false, view: 'bin', refresh: 0, trigger: null }
          managerStore.set({ ...current, refresh: (current.refresh ?? 0) + 1 })
        }
        ctx.effect(() => {
          const style = document.createElement('style')
          style.dataset.plugin = NS
          style.textContent = CSS
          document.head.appendChild(style)
          return () => style.remove()
        }, 'dsh-conversation-purge: styles')
        ctx.effect(() => ctx.contextMenus.register({
          id: 'dsh-conversation-purge.delete',
          target: 'session',
          order: 710,
          resolve: (target) => {
            const open = (mode) => {
              const trigger = typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
                ? document.activeElement
                : null
              dialogStore.set({
                mode,
                sessionIds: [target.sessionId],
                displayTitle: typeof target.displayTitle === 'string' ? target.displayTitle : '',
                trigger,
              })
            }
            return [
              {
                id: 'delete-conversation-to-bin',
                label: t('menu.moveToBin'),
                icon: { key: 'dsh-conversation-purge.bin' },
                separatorBefore: true,
                afterContent: true,
                run: () => open('bin'),
              },
              {
                id: 'delete-conversation-permanently',
                label: t('menu.delete'),
                icon: { key: 'dsh-conversation-purge.delete' },
                danger: true,
                afterContent: true,
                run: () => open('permanent'),
              },
            ]
          },
        }), 'dsh-conversation-purge: session menu item')
        ctx.effect(() => ctx.slots.inject('contextMenu.icon', () => ctx.slots.register({
          name: 'contextMenu.icon',
          key: 'dsh-conversation-purge.delete',
        }, (props) => h(MenuIcon, { size: props?.size ?? 16 }))), 'dsh-conversation-purge: menu icon')
        ctx.effect(() => ctx.slots.inject('contextMenu.icon', () => ctx.slots.register({
          name: 'contextMenu.icon',
          key: 'dsh-conversation-purge.bin',
        }, (props) => h(BinIcon, { size: props?.size ?? 16 }))), 'dsh-conversation-purge: bin menu icon')
        ctx.effect(() => ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
          name: 'sidebar.footer.action',
          id: 'dsh-conversation-purge.batch',
          order: 4,
          label: () => t('manager.buttonBatch'),
        }, (props) => h(ManagerButton, { ...props, view: 'batch', managerStore, t }))), 'dsh-conversation-purge: sidebar batch entry')
        ctx.effect(() => ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
          name: 'sidebar.footer.action',
          id: 'dsh-conversation-purge.bin',
          order: 5,
          label: () => t('manager.buttonBin'),
        }, (props) => h(ManagerButton, { ...props, view: 'bin', managerStore, t }))), 'dsh-conversation-purge: sidebar recycle bin entry')
        ctx.effect(() => ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'dsh-conversation-purge.dialog',
          order: 120,
        }, () => h(PurgeOverlay, { store: dialogStore, ctx, t, onMutated: bumpManager }))), 'dsh-conversation-purge: confirmation dialog')
        ctx.effect(() => ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'dsh-conversation-purge.manager-dialog',
          order: 110,
        }, () => h(ManagerOverlay, { managerStore, dialogStore, ctx, t }))), 'dsh-conversation-purge: recycle bin and batch dialog')
        // Pick up list changes (including sessions purged while this page was
        // disconnected) whenever the plugin is loaded or hot-reloaded.
        try {
          const sessions = ctx.get?.('sessions')
          if (typeof sessions?.refresh === 'function') void sessions.refresh()
        } catch {}
      },
    }
  },
})
