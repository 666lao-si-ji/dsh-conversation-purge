# 对话焚毁（dsh-conversation-purge）v2

给 DeepSeek Harness 的对话管理加上一个**可恢复的回收站**和**批量删除**。单条对话的「…」菜单与批量面板都提供同样的两种选择：

- **删除（移入回收站）**：对话立刻从侧栏消失，数据暂存在回收站里；保留期内随时可以恢复，到期后自动彻底删除。
- **彻底删除对话 / 彻底删除**：不进入回收站，立即永久清除并释放存储。

适用版本：DSH `0.4.x`（当前验证版本 `0.4.0-rc.2`，Electron 44.11.5），JSONL 会话持久化后端，Node.js `>=24.22.3`。`engines.dsh` 声明为 `>=0.4.0-rc.2 <0.5.0`。

> **v2.2.0 · DSH 0.4 适配与可靠性修复**：更新宿主引擎与 Node 版本声明，保留认证、回收站、批量删除与桌面无 Origin 的同源请求兼容规则；修复损坏回收站条目阻塞健康条目、损坏状态被静默当作空/默认值、恢复临时副本残留、待重试队列不自动重试、旧单条接口误带派生对话、缺宿主来源时放行带 Origin 请求、错误信息泄露本机路径、以及恢复时多工作区/归档+置顶丢失等缺陷，并新增可选的永久删除后清理钩子。旧版 `2.1.1` 仅支持 DSH `0.3.x`，在 DSH `0.4.0-rc.2` 会被插件管理器判定为不兼容。

## 安装

- **从 GitHub 源码安装（当前可用）**：在 DSH 的插件安装入口输入 `github:666lao-si-ji/dsh-conversation-purge`，或在已配置 `dsh` 命令的环境运行：

  ```sh
  dsh plugin --profile <你的 profile 名称> add github:666lao-si-ji/dsh-conversation-purge
  ```

  安装后在 **插件** 页面启用，并刷新或重新打开 DSH。仓库无需构建，无第三方依赖。
- **从 dsh-market 安装**：提交收录并通过 dsh-market 数据源 `awesome-dsh-plugin` 审核后，可在 **插件 → 插件市场** 搜索 `dsh-conversation-purge` 或「对话焚毁」一键安装。

## 单条删除

1. 在左侧栏对不想要的对话点 **「…」**。
2. 选择：
   - **「删除（移入回收站）」**：打开回收站确认框，显示到期时间、当前保留时间和占用明细；勾选确认后移入回收站。
   - **「彻底删除对话」**：打开永久删除确认框；勾选不可恢复确认后立即永久清除。
3. 有子智能体派生对话时会列出完整列表，**默认保留**；只有主动勾选才会一并处理。修改派生范围会清空确认框并要求重新确认。
4. 完成页显示实际结果：移入回收站时显示到期时间；永久删除时显示实际释放空间。

> 运行中、或有后台任务 / 子智能体 / 终端等未结束工作的对话会被拒绝；先结束工作再删。空闲对话可以直接删除。删除当前打开的对话时，插件会自动开始一个新会话。

## 侧栏底部的两个独立入口

侧栏底部拆成上下两行：上方是 **「批量删除」**，下方是 **「回收站」**。两者各自打开独立界面，不再共用一个带标签页的管理面板。

### 回收站（下方入口）

- 列出每个被移入的对话：标题、Session ID、移入时间、到期时间、保留的日志与缓存大小。
- **「恢复」**：在到期前把对话日志、投影缓存、**全部**原工作区成员以及原来的归档/置顶状态（两者同时存在时都会恢复）放回。恢复后可从左侧栏重新打开；如果同一 Session 已存在则拒绝恢复并说明冲突。
- **「彻底删除」**：需要在该行再点一次 **「确认彻底删除」**，立即永久清除并释放空间，不等待到期。
- **保留时间**：输入正整数并选择 **小时** 或 **天**，点 **保存**。默认 **7 天**；可设 `1–8760` 小时或 `1–3650` 天。
  - 修改后的保留时间应用于之后新移入回收站的对话；**已在回收站的对话保持原到期时间**，避免缩短设置时意外提前删除。
  - 每项到期时间在移入时写入；面板每 4 秒刷新一次，到期条目会被清理。

### 批量删除（上方入口）

- 显示可处理的普通对话列表，支持按标题或 Session ID 搜索、全选当前搜索结果、清空选择、查看所选数量与大小。
- 底部始终提供两个按钮：**「删除（移入回收站）」** 和 **「彻底删除」**。点击后进入与单条相同的确认框，显示所选对话和统一占用明细，可选手动勾选派生对话。
- 批量移入回收站会为每个对话各建一个可独立恢复的回收站条目；批量彻底删除会作为一个原子操作范围处理，所选对话之间共用的附件在不再被外部引用时会被清除。

## 到期自动彻底删除

- 插件启动时立即清理已过期条目；DSH 运行期间每 **30 秒**检查一次。
- 如果到期时 DSH 没有运行，则会在下次启动时清理（不会在未运行时删除任何东西）。
- 到期的清理和普通彻底删除使用同一套完整清理流程与失败重试队列：若某个文件暂时无法删除，条目会留在回收站并显示「已到期，等待清理」，后续自动重试。
- 每 **30 秒**执行一次不重叠的维护：对账崩溃残留、自动重试 `pending.json` 中未完成的永久删除、清理到期回收站条目。两次维护不会并发执行，定时器也不会在上一轮未结束时叠加。
- 自动重试是有界的：每个待清理项/到期条目最多自动尝试 **8 次**，退避从 30 秒开始逐次翻倍、封顶 30 分钟；达到上限后不再由定时器自动重试，但条目仍保留在 `pending.json`/回收站中并如实报告，不会谎报完成。到期条目仍可在回收站里再次点「彻底删除」强制重试；`pending.json` 中的永久删除项在**下次 DSH 启动**时会获得一次新的立即尝试（底层问题修复后重启即可恢复队列），也可由宿主调用 `manager.retryPending({ force: true })` 手动重试。

## 彻底删除到底清理什么

| 项目 | 说明 |
|---|---|
| 会话日志 | 对话的整个日志目录（包括历史格式代际和临时文件） |
| 子智能体派生对话 | 通过 `parentSession` 指向的全部后代；默认保留，只有主动勾选才一起处理 |
| 图片与文件附件 | 只删除不再被任何其他对话引用的附件对象；**回收站中的条目也算引用**，因此一个对话被彻底删除时不会破坏另一个回收站对话的附件 |
| 图片请求派生缓存 | 确实删除了独占图片时，清空可自动重建的 `request-images` 缓存 |
| 投影缓存 | 从 `session_projcache` 移除记录并删除缓存文件；恢复时按回收站快照重新放回 |
| 上下文插件缓存 | 移除 `dsh-context` 的 `overview-cache.v3` 中属于目标对话的条目 |
| 临时溢出文件 | 删除 `dsh-spill-*` 临时根目录下属于目标对话的 `session-<sha256前12位>` 目录 |
| 工作区、归档、置顶记录 | 从工作区 `sessionIds`、归档集合、置顶集合中移除；原始成员关系和状态会存入回收站记录供恢复 |
| 其他插件的独立副本（可选） | 只有配置了 `forgetSessionHook`（见下文）时，才在本插件确认永久删除成功后把**实际被永久删除的 Session ID** 交给该钩子；插件本身不硬编码依赖任何其他插件，也不会主动读写记忆插件的账本/SQLite |

回收站条目还会保存该会话引用到的全部附件 ID（仅用于引用计数和最终清理），以及原日志目录、标题、工作区 ID、cwd、原始归档/置顶状态和投影缓存快照。

## 存储与安全

- **回收站期间仍占用存储。**「删除（移入回收站）」只是把日志目录和投影缓存移到 `plugin-data/dsh-conversation-purge/bin/<条目>/`，并把该条目从 DSH 列表和工作区中摘除；附件与溢出文件继续留在原存储中，直到到期或手动彻底删除才会释放这部分空间。确认框里的「到期后预计释放空间」是最终可释放的估算值。
- **损坏的回收站条目只隔离、不删除。** 如果某个 `item.json` 缺失、不是合法 JSON 或字段校验失败，该条目会出现在 `GET /bin` 响应的 `damaged` 数组（以及回收站界面的「隔离的损坏条目」区域）中，列出条目 ID、原因与占用大小；它不会被修改、恢复、彻底删除或到期自动清理，也不会阻挡其他健康条目的移入/清理。`/bin/restore`、`/bin/purge` 对它明确返回 HTTP 409、错误码 `bin-item-damaged`。由于无法知道损坏条目引用了哪些附件，只要它存在，永久清理其他条目时会**保留附件**（其余日志/缓存照常清理），把结果标为 `complete: false` 并在警告中给出 `bin-item-damaged`，条目留在重试队列；恢复/修复该清单后重试即可继续清理附件。需要人工恢复时可检查或导出 `<dataDir>/bin/<条目>/`，插件不会自动删除任何无法校验的条目。
- **损坏的状态文件不会静默降级。** `pending.json` 损坏（非法 JSON、版本不符或条目结构非法）时，原文件会按字节原样移动到 `<dataDir>/quarantine/pending.corrupt-<时间>-<随机>.json` 并发出 `journal-quarantined` 警告，然后才启用新队列；如果连备份都无法完成，则拒绝任何永久删除的队列写回并抛出 `journal-unreadable`，原文件保持不变（移入回收站不写该队列，仍可进行）。`settings.json` 损坏或校验失败时，原始字节会复制到 `quarantine/settings.corrupt-<sha256前16位>.json`，并通过 `degraded: true` 与 `warning.code = settings-quarantined` 告警；在用户重新保存设置前，新移入条目采用**保守的 3650 天**保留期（而不是静默回退到更短的 7 天），已有条目的到期时间不变。若备份也失败，则告警 `settings-backup-failed`、继续使用保守保留期，并拒绝覆盖该文件（错误码 `settings-unreadable`）。
- **确认两次门槛。** 移入回收站与永久删除都需要勾选对应确认框；回收站内立即彻底删除还需行内二次确认。移入回收站不保留额外副本——恢复使用的是唯一的回收站副本。
- **不误删共用附件。** 附件按 SHA-256 去重。永久清理前会读取所有剩余对话日志，并把其他回收站条目引用的附件一并视为受保护；任一剩余日志读不出来就中止附件清理（失败关闭）。
- **不残留空壳。** 删除/移入后立即从工作区、归档、置顶中摘除并通知页面刷新。DSH 偶尔会让空闲会话对象在本进程中短暂驻留，插件会隐藏这些 ID，防止侧栏重新出现「未分组」空壳；该隐藏记录写入 `plugin-data/dsh-conversation-purge/hidden.json`，DSH 重启后自动清除。
- **失败可恢复。** 移入回收站先复制并逐文件核对到暂存区，再发布条目并移除原位置；中途崩溃留下的 `.staging-*` 暂存目录，以及**名字严格匹配本插件恢复临时格式** `.restore-<sessionId>-<UUID>` 的残留副本（只扫描会话根目录及其下一级项目目录、仅目录、且不属于正在恢复的条目），会在对账时清理；其他任意 `.restore-*` 名称一律不动。永久删除和到期清理使用 `pending.json` 重试队列与受限自动重试（见「到期自动彻底删除」）。
- **不删除工作区文件**，也不撤回已发送到模型服务商、已导出或已分享到云端的副本。除本机 `dsh-context` 概览缓存外，其他第三方插件另存的数据不在此插件清理范围：`dsh-cost-meter` 的全局费用账本与明细、`ds-harness-remote` 的配对及远程端缓存、`dsh-better-sidebar` 的独立状态、`dsh-flash-presets` 的会话预设标记、以及记忆插件自己的 ledger/SQLite 副本均保留，除非记忆插件通过下文的 `forgetSessionHook` 自行按收到的 Session ID 精确清理。`@anionex/dsh-turn-rewind` 的 Change Ledger 属于工作区共享历史，清理会话日志不会删除或改写其中的撤销点；如需清理，请使用对应插件自己的管理功能并先确认其他会话不依赖它。
- **普通 fork 是独立对话**，不会随原对话自动删除；如需删除请单独选择。

## 本地状态文件

全部位于 `<DSH_HOME>/plugin-data/dsh-conversation-purge/`：

- `bin/<id>/`：回收站条目（`item.json`、日志副本、投影缓存快照）；损坏的 `item.json` 原样保留
- `settings.json`：全局保留时间（文件不存在时缺省为 7 天）；损坏时不会静默重置，见上文保守保留说明
- `pending.json`：永久删除/到期清理的待重试队列（成功并复核、且可选的 `forgetSessionHook` 成功后删除）；条目可能带有 `attempts`、`lastAttemptAt`、`nextAttemptAt`、`lastFailureCodes` 重试元数据
- `quarantine/`：损坏状态文件的隔离备份（`pending.corrupt-*.json`、`settings.corrupt-*.json`），只增不自动删除
- `hidden.json`：仅用于当前 DSH 进程的空闲会话行隐藏标记（重启自动消失）

## 路由与权限

仅注册在本机 DSH 的 `webServer` 上，全部要求宿主身份为 `peer.principal.kind === 'owner'`。DSH Desktop 0.3.0-rc.4 的正常同源请求可能完全不带 `Origin` 或 `Sec-Fetch-Site`（实测 Fetch 元数据为 `mode: cors`、两项均缺失），所以**完全不携带 `Origin`** 的桌面请求仍保持兼容；是否可调用由宿主认证的所有者身份决定。请求若明确携带 `cross-site` 提示，或携带了非空 `Origin`，则宿主必须公布可解析的自身 `getOrigin()`：若宿主来源为空、缺失、抛错、无法解析或与请求 `Origin` 不一致，一律拒绝（fail-closed，不再放行带 `Origin` 的请求）。响应带 `no-store`、`nosniff`、禁止嵌入和 `no-referrer` 标头。

**隐私边界与错误脱敏**：所有返回页面的成功/错误 JSON 都会统一脱敏本机绝对路径（Windows 盘符路径与含空格引号路径、UNC、POSIX 绝对路径、`file://` URL 均替换为 `<path>`），只保留会话标题等展示文本；`PurgeError` 保留 HTTP 状态码与可诊断的 `code`，未知异常统一返回 `code: 'internal-error'` 与不含路径的固定提示。`GET /bin` 的 `damaged` 条目只暴露条目 ID、原因枚举、占用字节与提示文案，不暴露文件系统路径。接口只解析有大小上限的 JSON，没有 Agent 工具，也不能绕过确认直接删除：

- `GET /dsh-conversation-purge/inspect`、`POST /dsh-conversation-purge/batch/inspect`
- `POST /dsh-conversation-purge/batch/delete`（必须 `confirm: true` 和 `mode: 'bin' | 'permanent'`）
- `GET /dsh-conversation-purge/batch/list`
- `GET /dsh-conversation-purge/bin`：返回 `items`、`damaged`（隔离的损坏条目）、`settings`（损坏时可能带 `degraded: true` 与 `warning`）、`warnings`、`totalBytes`、`expiredPurged`、`expiredFailed` 等；`GET/POST /dsh-conversation-purge/bin/settings` 读取/保存保留时间
- `POST /dsh-conversation-purge/bin/restore`
- `POST /dsh-conversation-purge/bin/purge`（必须 `confirm: true`）
- 兼容保留旧的 `GET /inspect` 与 `POST /delete`：**默认 `includeDescendants = false`（只处理指定对话，保留派生对话）**；需要一并处理派生对话时必须显式请求：`GET /inspect?...&includeDescendants=1`（或 `true`），或 `POST /delete` 的 JSON 中传 `"includeDescendants": true`。

管理对象 API 同样默认安全：`manager.inspect(rootId, includeDescendants = false)`、`manager.delete(rootId, includeDescendants = false)`、`manager.deleteToBin(rootId, includeDescendants = false)`，与批量接口的默认保留派生对话一致。接口只接受合法 Session ID / 回收站 ID，并自行从会话日志重新计算清理范围，不接受任意路径或附件 ID。

## 永久删除后的可选清理钩子（forgetSessionHook）

本插件只清理自己管理的日志、附件、缓存与工作区记录。其他插件（例如记忆插件的 ledger / SQLite 副本）默认**原样保留**。若要精确清理这些外部副本，可在插件配置中提供 `forgetSessionHook`，或由集成方直接注入 manager 回调；本插件不硬编码依赖、也不直接读写任何记忆插件的存储：

```js
// 插件配置（config）：一个 ESM 或 CJS 模块路径（推荐绝对路径或 file:// URL；相对路径按 process.cwd() 解析）
{
  forgetSessionHook: '/absolute/path/to/forget-memory-session.mjs',
  forgetSessionHookTimeoutMs: 15000 // 可选，默认 15000 毫秒
}
```

```js
// forget-memory-session.mjs：默认导出，或具名导出 forgetSessions / forgetSession
// 参数是实际被永久删除的 Session ID 数组；请保持幂等（重试可能再次收到同一批 ID）
export default async function forgetSessions(sessionIds) {
  // 仅按这些 sessionId 精确删除记忆插件自己的 ledger / SQLite 行，不要删除其他会话
}
```

管理器注入方式（测试或宿主直连，不需要改其他插件）：

```js
createPurgeManager(ctx, {
  roots,                       // 可选；测试用临时根目录
  config,                      // 可选；读取 forgetSessionHook / forgetSessionHookTimeoutMs
  onSessionsForgotten: async (sessionIds) => {}, // 注入回调，优先级最高
  forgetSessionHook: async (sessionIds) => {},   // 也可直接注入函数
  hookTimeoutMs: 15000,        // 覆盖超时
})
```

**接口与调用时点**：

- 钩子签名为 `async (sessionIds: string[]) => void`，收到的是**实际已永久删除**的 Session ID（批量永久删除时含同批被选中的派生对话；回收站彻底删除/到期清理时为该条目的 Session ID）。
- 仅在永久删除成功并确认清理完成后调用：`deleteBatch(..., 'permanent')` 清理复核完成、`purgeBin`、到期自动清理、以及 `retryPending` 清理完成时。**移入回收站、恢复、因冲突/运行中/附件不可校验/损坏清单而中止的操作不会调用钩子**。未配置时为空操作，行为与之前一致。
- **失败处理**：钩子加载失败、抛错或超时都视为清理未完成。结果返回 `complete: false`，并在 `warnings` 中给出 `{ step: 'forget-session-hook', code: 'hook-failed', sessionIds, message }`（`message` 同样脱敏，不含本机路径）。永久删除的重试项继续保留在 `pending.json`（带 `attempts`/`nextAttemptAt`，由 30 秒维护有界自动重试，`attempts` 会因本次钩子失败而增加）；回收站条目继续保留其 `item.json`（写入 `purgeAttempts`/`nextPurgeAttemptAt`，界面仍显示为已到期等待清理，可再次手动「彻底删除」强制重试）。钩子成功但随后删除清单失败时条目同样保留，下次重试会再次收到同一批 ID，因此钩子必须幂等。

## 开发与验证

```sh
# 在仓库根目录，使用 Node.js 24+（本次修复使用 DSH 自带的 Node 24.22.3 验证）
npm test
# 或使用 DSH 安装自带的 Node 明确运行全部测试文件（含 dsh04 兼容与本次修复回归）：
node --test test/purge.test.mjs test/http-authorization.test.mjs test/http-bridge.test.mjs test/dsh04-compat.test.mjs test/repairs.test.mjs
```

当前自动化测试共 **38 项**（保留原有 22 项 + 新增 16 项修复回归），全部只使用系统临时目录中的 fake fixture，不触碰 profile、`node_modules`、其他插件或真实用户会话/回收站。覆盖：

- 会话家族与占用统计、独占/共享附件判定、日志与各类缓存清理、硬链接别名、工作区/归档/置顶清理
- 空闲驻留会话删除、运行中或仍有后台任务的保护、剩余日志不可读时失败关闭、待处理队列恢复
- 移入回收站与恢复（含空闲驻留会话、投影缓存、工作区、归档/置顶状态）
- 到期清理，以及回收站条目之间共享附件保护
- 保留时间校验、对新条目生效 / 对旧条目不变、列表自动清理过期条目
- 批量计划、批量永久删除（所选对话之间共享附件一并释放）、批量移入回收站与逐项恢复
- 恢复冲突保护、到期后拒绝恢复、发布后崩溃的移入条目自动对账修复，以及批量列表的设置读取与派生会话排除
- 管理接口只允许宿主所有者；拒绝明确跨站或来源不一致的请求，同时允许 DSH Desktop 那种不带 Origin／Sec-Fetch-Site 的合法请求进入校验
- 实际注册的桥接路由在读取正文前拒绝超限请求、拒绝非 JSON/畸形 JSON，并在响应中发送加固标头
- **P1**：损坏 `item.json` 的回收站条目可见/隔离、字节不变、不自动删除、`restoreBin`/`purgeBin` 明确报 `bin-item-damaged`，健康条目仍可移入/彻底清除；附件在损坏清单存在时失败关闭保留并排队重试，修复清单后重试可完成
- **P2**：损坏 `pending.json`（非法 JSON 或非法结构）原样隔离为 `quarantine/pending.corrupt-*` 并告警；无法备份时拒绝永久删除的队列写回（`journal-unreadable`）而移入回收站仍可用；损坏 `settings.json` 备份并告警，新条目采用保守 3650 天而非静默 7 天，保存新设置保留备份，备份失败拒绝覆盖（`settings-unreadable`）
- **P3**：对账只清理严格匹配 `.restore-<sessionId>-<UUID>` 的本插件恢复残留，保留其他 `.restore-*` 名称，正常恢复不受影响
- **P4**：维护轮次同时重试 pending 永久删除与到期清理；退避与 8 次自动上限、耗尽后保留条目并报告、并发调用串行不重叠；启动时获得一次新的重试机会（源码接线断言）
- **P5**：旧单条 manager API 与旧 HTTP `/inspect`、`/delete` 默认保留派生对话，显式请求才包含；`inspect` 显式 `includeDescendants=1` 生效
- **P6**：宿主 `getOrigin()` 为空/缺失/抛错时，带 `Origin` 的请求拒绝；不带 `Origin` 的桌面请求仍兼容
- **P7**：Windows 盘符/含空格引号路径/UNC/POSIX/file URL 脱敏；`PurgeError`、manager plan issues、HTTP 错误响应的 `code` 保留且不泄露本机绝对路径
- **P8**：恢复时回填全部原工作区（多工作区），归档与置顶同时存在时两者都恢复
- **R4**：`forgetSessionHook` 回调与模块路径两种方式都收到实际永久删除的 Session ID；移入回收站/恢复不调用；钩子抛错或超时会如实失败、脱敏并保留可重试队列/回收站条目，恢复成功后完成清理

真实 DSH 桌面版的验证记录（2.0.x 的界面回归基线）：上下文菜单最底部相邻显示「删除（移入回收站）」与「彻底删除对话」；侧栏底部的「批量删除」在上、「回收站」在下分为两行，分别打开独立界面且没有标签页；批量面板同时显示两个删除按钮；成功完成单条移入回收站、从回收站恢复、再次移入并手动彻底删除、批量移入回收站、逐项恢复、批量彻底删除；设置界面保存保留时间并恢复为 7 天；通过把测试条目的到期时间临时缩短，验证了后台定时器会自动彻底删除到期条目。所有测试对话均使用专门创建的新对话，验证后已清除，没有删除任何原有对话。

2.1.1 的现场回归：在 DSH Desktop 0.3.0-rc.4 中新建一次性测试对话，确认「删除（移入回收站）」能正常完成准备、勾选确认并显示“已移入回收站”；宿主实际请求的 `Origin` 与 `Sec-Fetch-Site` 均为空、`mode` 为 `cors`。重载最终的 2.1.1 构建后，在回收站中仅对这条测试对话执行「彻底删除」并确认，界面显示“已彻底删除，释放 62.2 KB”，条目数由 14 降到 13，其余 13 条原有记录保持不变。测试对话及其数据已清除，没有删除任何原有对话。

图标为原创 SVG（应用内）与 PNG（市场卡片，180×180）。本项目以 MIT License 开源；欢迎在 GitHub Issues 反馈问题。
