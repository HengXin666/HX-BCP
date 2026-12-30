# 控制台

> 路径: `apps/console-web/` · 类型: 应用

## 这是什么

HX-BCP 的控制台, React + TypeScript + @hx/ui. 两个页签: 浏览器 / 状态.

- 浏览器: 左侧分组树, 右侧当前范围的浏览器表.
  - 人类组 `文件夹 / 浏览器`: 可创建, 改名, 移动, 删除, 启动, 停止浏览器, 可建删改文件夹.
  - API 组 `项目 / [文件夹] / 浏览器`: 由 API/MCP 创建, 控制台只读. 被占用的浏览器显示 "API 占用中"; 树上 API 组与项目节点带 "占用 N" 角标, 不展开也能看到.
- 状态: 缓存代理统计与指纹自检结论合并在一页.

通道判据只在 `packages/lane/`, 设计见 `.agents/notes/implemented/feature/2026-11-01-lane-folders.md`.

## 入口

- `src/main.tsx` -> `src/App.tsx` (AppFrame + Tabs 外壳, 挂 ConfirmDialogHost 与 Toaster)
- `src/pages/BrowsersPage.tsx`: 树 + 面包屑 + 表 + 人类组操作
- `src/pages/EnvTable.tsx`: DataTable, 状态点, 占用角标
- `src/pages/EnvDialogs.tsx`: 新建 / 改名 / 移动浏览器与文件夹的对话框
- `src/pages/StatusPage.tsx`: 缓存代理 + 指纹
- `src/pages/HumanGate.tsx`: 人类通道门, 未解锁时弹令牌框, 解锁后才渲染页签
- `src/lib/api.ts`: 读接口与类型, 前缀 `API = /api/v1`, 每个请求带 `x-bcp-lane: human`
- `src/lib/session.ts`: `/api/v1/lane/session` 查询 / 解锁 / 退出
- `src/lib/api-write.ts`: 写接口
- `src/lib/tree.ts`: 分组树组装, 节点 id `h`, `h/<folder>`, `a`, `a/<project>`, `a/<project>/<folder>`
- `src/lib/hooks.ts`: 5 秒轮询, 带 `reload`
- `src/styles.css`: 只 import @hx/ui 的 tokens.css 与 styles.css

## 页面与后端契约

前端只发 `/api/v1/*`, 与 8325 原路径相同, 无改写. 生产: 8325 自己托管构建产物 (`pnpm build` 输出到 `packages/browser/src/hx_browser/web/`), 同源直发. 开发: vite 把 `/api/v1` 原样代理到 8325. 缓存统计改由 8325 的 `GET /api/v1/cache/stats` 只读转发 8898 `/stats`, 前端不再直连 8898.

| 页面 | 请求 | 后端 | 关键字段 |
|---|---|---|---|
| 浏览器 | GET /api/v1/environments?page_size=1000 | 8325 | data.list[].id/name/lane/project/folder/runtime/in_use/in_use_since/readonly/proxy/last_open_at |
| 浏览器 | GET /api/v1/folders | 8325 | data 为 `{分组键: [文件夹名]}`, 分组键 `human` 或 `agent:<project>` |
| 浏览器 (人类组) | POST /api/v1/environments | 8325 | body {name, folder, proxy?}; lane 与 project 由后端按请求打标, 不读 body |
| 浏览器 (人类组) | PUT / DELETE /api/v1/environments/{id} | 8325 | PUT {name} 改名, {folder} 移动; DELETE 移入最近删除 |
| 浏览器 (人类组) | POST /api/v1/environments/{id}/start, /stop | 8325 | 启动 / 停止 |
| 浏览器 (人类组) | POST /api/v1/folders, PUT / DELETE /api/v1/folders/{name} | 8325 | 只作用于人类组; 非空文件夹删除回 409 |
| 状态 | GET /api/v1/cache/stats | 8325 转 8898 | engine.hits/engine.misses/engine_state, store.entries/store.bytes/store.bytes_served, flows.records |
| 状态 | GET /api/v1/fingerprint/verdict | 8325 | verdict/checked/at/evidence |

响应形状不同, 不能共用一个解包函数:

- 8325 自己的接口全部包信封 `{code,msg,data}`, code 不为 0 表示业务失败
- `/api/v1/cache/stats` 原样返回 8898 的裸 JSON; 8898 不通时 502 `{code: cache_unreachable}`

通道相关的错误码 (8325):

| HTTP | code | 含义 |
|---|---|---|
| 400 | project_required | 非人类请求没带合法项目名 (API/MCP 必须带 `X-BCP-Project`) |
| 401 | human_token_required | 声明人类通道但没有或令牌不对 |
| 403 | lane_forbidden | 对不属于自己的环境做写操作 (如人类写 API 组) |

## 界面操作 → 接口 (给 Agent)

给要 "照着界面做" 的 Agent 用: 先按 data-testid 找到控件, 再看它落到哪个 HTTP 接口, 能直接调接口 (或 MCP 工具) 就不必点界面. 路径都省略前缀 `/api/v1`, `{id}` 为环境 id. MCP 工具名取自 `packages/browser/src/hx_browser/mcp_tools.py` (目录 `docs/reference/mcp-tools.json`), 只列与界面同一接口的; 空白 = 无对应 MCP 工具, 只能走 HTTP. 带 `{id}` 的 testid 是前缀, 后面接环境 / 资源 id. 控制台请求走人类通道 (`x-bcp-lane: human`), 只能写人类组; Agent 走 API 通道要带 `X-BCP-Project`, 只能写自己项目的环境.

### 进入与导航

| 页面 / 操作 | data-testid | HTTP | MCP |
|---|---|---|---|
| 人类通道门: 解锁 | `gate-unlock` | POST /lane/session `{token}` (或 `{code}`); 查询 GET /lane/session | |
| 侧栏导航 | `nav-<id>` (overview, browsers, live, trash, proxies, extensions, templates, status, kernels, access, logs, orphans, settings) | 纯前端路由 | |
| 顶栏 | `topbar-search`, `topbar-theme`, `topbar-shortcuts`, `topbar-menu`, `sidebar-toggle` | 纯前端 | |
| 总览: 待办跳转 / 全部浏览器 | `todo-<key>`, `overview-all-browsers` | 纯前端跳转; 数据来自 GET /environments?page_size=1000, GET /status | |

### 浏览器列表 (人类组)

| 操作 | data-testid | HTTP | MCP |
|---|---|---|---|
| 列表 / 分组树 | `rail-node-<节点id>`, `rail-search`, `env-search`, `sort-<列>` | GET /environments?page_size=1000, GET /folders, GET /environments/login-states | `list_profiles` (GET /profiles), `list_folders` |
| 新建 | `env-create` → `fp-dialog` → `fp-submit` | POST /environments (体由 `lib/fp-form.ts` 的 bodyOf 生成) | `create_profile` |
| 编辑指纹 | `env-edit-{id}` → `fp-submit` | PUT /environments/{id} | `update_profile` |
| 新建 / 编辑时的自洽检查 | `consistency-panel`, `consistency-status`, `consistency-issue-<n>` | POST /consistency/check `{profile, context}` (404/405/501 时退回前端演示规则, 标 "演示数据") | |
| 逐条修 / 全部修 | `consistency-fix-<n>`, `consistency-fix-all` | 逐条: 只把 issue.patch 落回表单; 全部: POST /consistency/fix | |
| 按出口随机生成 | `consistency-generate` | POST /consistency/generate `{constraints}` | |
| 代理串检测出口 | `<前缀>-link`, `<前缀>-check`, `<前缀>-library`, `<前缀>-error`, `exit-result`; 前缀在新建 / 编辑里是 `fp-proxy`, 换代理框里是 `swap-proxy` | POST /proxies/check; 代理库 GET /proxies | `parse_proxy` (POST /proxies/parse, 只解析不探测) |
| 启动 / 停止 (单个) | `env-toggle-{id}` | POST /environments/{id}/start, /stop | `start_profile`, `stop_profile` |
| 启动被地区闸门拒绝 | `region-gate-dialog`, `region-gate-item-{id}` | start 回错, msg 含 `region_mismatch` | |
| 闸门: 一键对齐后启动 | `region-gate-align` | POST /environments/{id}/consistency/fix `{probe_egress: true, apply: true}`, 再 start | |
| 闸门: 仍然启动 | `region-gate-force` | PUT /environments/{id} `{leak_ack: [..., "region_mismatch"]}`, 再 start | `update_profile` + `start_profile` |
| 改名 / 移动 / 标签 / 换内核 | `env-rename-{id}`, `env-move-{id}`, `env-tags-{id}`, `env-kernel-{id}` → `env-dialog-submit` | PUT /environments/{id} `{name}` / `{folder}` / `{tags}` / `{fingerprint: {kernel, browser}}` | `update_profile` |
| 换代理 (单个) | `env-proxy-{id}` → `proxy-swap-dialog` → `proxy-swap-apply` | PUT /environments/{id} `{proxy: {link}}`; 空链接 = 直连 | `update_profile` |
| 删除 (移入最近删除) | `env-delete-{id}` | DELETE /environments/{id} | `delete_profile` |
| 出口列 | `env-exit-{id}` | 只读展示上次探测结果 | |
| 更多菜单 / 详情 | `env-more-{id}`, `env-detail-{id}` | 详情读 GET /environments/{id}/status | `get_profile` |
| 文件夹: 新建 / 改名 / 删除 | `folder-menu` → `env-dialog-submit` | POST /folders, PUT /folders/{name}, DELETE /folders/{name} (非空回 409) | `create_folder` (仅新建) |
| 导入 (目录 / 账号包) | `import-menu` → `import-submit` | POST /environments/import-profile, POST /account-packs/import | |
| 批量: 启动 / 停止 / 移动 / 加标签 / 删除 | `batch-bar`, `batch-start`, `batch-stop`, `batch-move`, `batch-tags`, `batch-delete` | 一次 POST /environments/batch `{action, ids, folder?, tags?}`, 按 id 回报成败 | |
| 批量: 换代理 | `batch-proxy` → `proxy-swap-apply` | 逐个 PUT /environments/{id} `{proxy}` (并发 4) | `update_profile` |
| 左栏开合 / 清除选择 | `rail-toggle`, `rail-open`, `batch-clear` | 纯前端 | |

### 浏览器详情

| 操作 | data-testid | HTTP | MCP |
|---|---|---|---|
| 接入: 页签 / 复制 | `detail-connect`, `connect-tab-<id>`, `connect-copy` | GET /environments/{id}/connect (旧后端 404/405 时用本地示例) | `connect_info` |
| 概览: 探测出口 | `exit-check` | POST /proxies/check (用环境自己的代理) | |
| 链路: 探测出口 | `chain-check-exit` | POST /proxies/check | |
| 指纹实测: 重新检测 | `fp-check-reload` | GET /environments/{id}/fingerprint/check | `fingerprint_check` |
| Cookie: 下载 / 注入 | `cookies-download`, `cookies-inject` | GET /environments/{id}/cookies; POST /environments/{id}/cookies `{cookies}` | `set_cookies` (注入) |
| 站点检测 | `site-check-<kind>` | POST /environments/{id}/site-checks/<kind>; 读 GET /environments/{id}/site-checks | |
| 体检 / 修复 | `doctor-run`, `doctor-fix` | GET /environments/{id}/doctor?network=true; POST /environments/{id}/doctor/fix `{items}` | `check_profile`, `repair_profile` |
| 缓存代理挂载 / 卸下 | `hxcp-attach`, `hxcp-detach` | POST /environments/{id}/hxcp/start, /stop; 状态 GET /environments/{id}/hxcp/status | `start_hxcp`, `stop_hxcp`, `hxcp_status` |
| 清缓存 | `cache-clear` | POST /environments/{id}/cache/clear `{types}` | |
| 导出账号包 | `pack-export` | POST /environments/{id}/account-pack/export `{password}` | |
| 重启 / 前置窗口 / 复制 (运维页签操作条) | 无固定 testid | POST /environments/{id}/restart, /window/focus, /duplicate | `restart_profile`, `focus_window` |

### 实时预览, 最近删除

| 操作 | data-testid | HTTP | MCP |
|---|---|---|---|
| 筛选 | `live-filter` | 纯前端 | |
| 前置 / 重启 / 停止 | `live-focus-{id}`, `live-restart-{id}`, `live-stop-{id}` | POST /environments/{id}/window/focus, /restart, /stop | `focus_window`, `restart_profile`, `stop_profile` |
| 全部停止 | `live-stop-all` | 逐个 POST /environments/{id}/stop | `stop_profile` |
| 最近删除列表 | (页面 `nav-trash`) | GET /trash | `list_profiles` `{deleted: true}` |
| 恢复 (单个 / 选中) | `trash-restore-{id}`, `trash-restore-picked` | POST /environments/{id}/restore | `restore_profile` |
| 永久删除 (单个 / 选中 / 清空) | `trash-purge-{id}`, `trash-purge-picked`, `trash-empty` | POST /environments/{id}/purge | `purge_profile` |

### 资源

| 操作 | data-testid | HTTP | MCP |
|---|---|---|---|
| 代理库: 新建 / 编辑 / 删除 | `proxy-create`, `proxies-edit-{id}`, `proxies-delete-{id}`, `proxy-submit`, `proxy-cancel` | GET /proxies; POST /proxies; PUT /proxies/{id}; DELETE /proxies/{id} | |
| 代理库: 检测选中 | `proxy-check-picked` | 逐个 POST /proxies/check | |
| 扩展: 新建 / 编辑 / 删除 | `ext-create`, `extensions-edit-{id}`, `extensions-delete-{id}`, `ext-submit`, `ext-cancel` | GET /extensions; POST /extensions; PUT /extensions/{id}; DELETE /extensions/{id} | |
| 扩展: 绑定到环境 | `extensions-bind-{id}` → `env-picker`, `env-picker-item-{id}` → `ext-bind-submit` | POST /extensions/{id}/bind (体为环境 id 数组) | |
| 模板: 新建 / 编辑 / 删除 | `tpl-create`, `templates-edit-{id}`, `templates-delete-{id}`, `tpl-submit`, `tpl-cancel` | GET /templates; POST /templates; PUT /templates/{id}; DELETE /templates/{id} | |
| 模板: 套用到已有 / 按模板新建 | `templates-apply-{id}` → `tpl-apply-submit` | 已有: 逐个 PUT /environments/{id} `{fingerprint, launch}`; 新建: POST /templates/{id}/apply?count=N | `update_profile` (套用) |
| 列表搜索 / 空态 | `res-clear-search`, `res-create-empty` | 纯前端 | |

### 系统

| 操作 | data-testid | HTTP | MCP |
|---|---|---|---|
| 服务状态: 全局链路探测 | `chain-check-all` | 逐个 POST /proxies/check; 页面读 GET /status, GET /cache/stats, GET /fingerprint/verdict | |
| 内核: 保存路径 / 清除 / 设默认 / 探测 / 重新读取 | `kernel-save-<id>`, `kernel-clear-<id>`, `kernel-default-<id>`, `kernel-probe-<id>`, `kernels-reprobe` | PUT /kernels/{kid}/path `{path}` (清除为空串); PUT /kernels/{kid}/default; POST /kernels/{kid}/probe; `kernels-reprobe` 只重拉 GET /kernels | `list_kernels` (只读) |
| 外部接入: 显示 / 轮换密钥 / 复制 | `access-reveal-key`, `access-rotate-key`, `access-copy-key`, `access-copy-base`, `access-copy-snippet`, `access-tab-<id>`, `access-reload` | GET /access; POST /access/rotate-key; 示例来自 GET /connect; 人类回环开关 PUT /settings `{human_loopback}` | |
| 操作日志 | `logs-list`, `logs-search`, `logs-refresh`, `logs-refresh-empty`, `logs-clear-search` | GET /logs?limit=N | |
| 孤儿进程: 重扫 / 清理 | `orphans-rescan`, `orphans-empty-rescan`, `orphans-cleanup` | GET /orphans; POST /orphans/cleanup | |
| 设置: 保存 / 还原 | `settings-paths`, `settings-defaults` (分区), `settings-save`, `settings-revert` | GET /settings; PUT /settings (只发改过的键); 还原为纯前端 | |

页面上与接口无关, 只做 Agent 页面级操作的 MCP 工具 (`list_pages`, `page_navigate`, `page_snapshot`, `page_click`, `page_type`, `page_evaluate`, `page_screenshot`, `get_storage`, `set_storage`) 以及 `list_repairs`, `restore_repair`, `check_clock` 在控制台没有按钮, 契约见 `docs/agent-api.md`.

改了按钮的 testid 或它调用的接口, 同时改这张表. 前端接口的唯一出口是 `src/lib/` (api.ts, api-write.ts, api-res.ts, api-ops.ts, consistency.ts, connect.ts, kernels.ts, access.ts, session.ts, siteChecks.ts, login.ts).

## 人类身份

判据只在 `packages/lane/lane.py` 的 `decide`, 人类通道认两种证明, 任一即可:

1. 请求头 `x-bcp-human-token` 等于本机令牌. 只有 vite dev 代理会注入 (Node 侧现读 `$XDG_CONFIG_HOME/hx-bcp/human.token`, 默认 `~/.config/hx-bcp/human.token`, 可用 `BCP_HUMAN_TOKEN_FILE` 覆盖), 且只给本页面的请求: Origin 为 127.0.0.1:8940 / localhost:8940, 或无 Origin 且 `Sec-Fetch-Site: same-origin`.
2. 会话 cookie `bcp_human`, 且浏览器标记请求来自同源页面 (`Sec-Fetch-Site: same-origin`, 无该头时 Origin 等于 `http://<Host>`). 8325 托管的控制台走这条: 首次打开粘贴令牌, `POST /api/v1/lane/session` 校验后下发 HttpOnly, SameSite=Strict, Path=/api/v1, 12 小时的 cookie, 值是 `<时间戳>.<HMAC(令牌, 时间戳)>`, 不含令牌. `bcp-lane issue` 换令牌后旧会话全部失效.

令牌不进打包产物, 也不存在浏览器里. 不带 cookie 的 curl, 或别的 localhost 端口页面 (同站不同源) 带着 cookie 发来的请求, 都回 401 human_token_required. 设计见 `.agents/notes/implemented/feature/2026-11-01-console-on-8325.md`.

## 已知坑

1. 前端路径必须是 `/api/v1/*`, vite 代理不改写. 写成别的前缀在 8325 托管时会落到静态目录, 回 index.html 或 404.
2. 环境对象没有 `seed` 也没有 `running`. 运行态看 `runtime` 是否为 null; API 组占用看 `in_use`.
3. `store.bytes_served` 是缓存累计返回给浏览器的字节数, 不是节省字节, 页面上必须写清.
4. 服务未启动时接口返回 ok=false 而不是抛异常, 页面显示"未连接".
5. 不带 `x-bcp-lane: human` 的请求按 Agent 通道处理, 缺项目名回 400. 前端每个请求都带这个头 (`HUMAN_HEADERS`).
7. 8325 设了 `api_key` 时, `/api/*`, `/mcp*`, `/docs`, `/redoc`, `/openapi.json` 要 `x-api-key`, 静态资源不守; 人类通道请求 (本机回环, 会话 cookie 或令牌头) 免 key, `/api/v1/lane/session` 不守. 判定在 `hx_browser/api_key_gate.py`, 见 `.agents/notes/implemented/bug-fix/2026-11-15-console-api-key-401.md`.
6. TreeNav (@hx/ui v0.1.2) 不支持拖拽, 移动浏览器用 "移动到文件夹" 对话框, 见 `.review/hx-ui-issue.md`.
