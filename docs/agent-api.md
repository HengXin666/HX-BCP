# Agent 接口

HX-BCP 给 Agent 的本地接口: HTTP JSON (`/api/v1`) + MCP (`/mcp`) + CDP. 契约以生成物为准:

- `docs/reference/openapi.json`: 8325 全部 REST 路由
- `docs/reference/mcp-tools.json`: MCP 工具目录
- 改路由或 MCP 工具表后在 `packages/browser` 跑 `uv run python scripts/export_contract.py` 并提交; CI 作业 `browser-agent` 用 `--check` 比对, 漂移即红

## 通道与鉴权

- 每个请求带 `x-api-key` (控制台 系统 / 外部接入 页看得到, 本机 `settings.json` 的 `api_key`) 和项目名 `X-BCP-Project: <项目>` (或 `?project=`). 缺项目名 400 `project_required`, 缺密钥 401 `api_key_required`, 碰别的项目或人类的环境 403 `lane_forbidden`. 判据只在 `packages/lane`
- `/api/v1/status` 免鉴权
- 信封 `{code, msg, data}`: `code: 0` 成功; 业务拒绝回 200 + `code: -1` + `msg`; 通道拒绝回 4xx + 字符串 code
- 截图默认回图片字节, `?encoding=base64` 回 `{mime, data}`

## 分层

HX-BCP = **B** 指纹浏览器 (`packages/browser`, 8325) + **C** 省流缓存代理 (`packages/cache-proxy`, hxcp, 8898) + **P** 统一出口代理 (`packages/proxy`, hx-pxy, 7890). 三段可独立使用. 8325 是 Agent 的唯一入口, C 和 P 通过 B 的路由操作. 表中 ★ 为本次新增或改动.

### B 浏览器实例

| 方法 路径 | 作用 | MCP 工具 |
|---|---|---|
| GET `/environments` · GET `/profiles` | 列表, `search` `tag` `folder` `deleted` | list_profiles |
| POST `/environments` | 新建 (name, folder, tags, fingerprint, proxy, prefs, leak_ack) | create_profile |
| GET · PUT · DELETE `/environments/{id}` | 详情, 修改, 移到回收站 (`?purge=true` 彻底删) | get_profile, update_profile, delete_profile |
| POST `/environments/{id}/restore` · `/purge` · `/duplicate` | 恢复, 彻底删除, 复制 | restore_profile, purge_profile |
| POST `/environments/batch` | `{action: start\|stop\|move\|tags\|delete, ids, folder, tags}`, 逐个回结果 | |
| GET · POST · PUT · DELETE `/folders` | 分组 (只在本项目内) | list_folders, create_folder |
| GET `/tags` | 标签计数 | |
| POST `/environments/{id}/start` ★ | 启动; 已在跑直接回当前 runtime 并带 `already_running: true` | start_profile |
| POST `/environments/{id}/stop` · `/restart` | 停止, 重启 | stop_profile, restart_profile |
| GET `/environments/{id}/status` | 详情 + runtime | get_profile |
| GET `/environments/{id}/connect` ★ | `cdp_http` `cdp_ws` `cdp_port` + 可复制片段 | connect_info |
| GET `/environments/{id}/pages` ★ | 标签页 `id url title ws` | list_pages |
| POST `/environments/{id}/page/navigate` ★ | `{url, target_id?, new_tab?}`, 等 load (最多 15 秒) | page_navigate |
| GET `/environments/{id}/page/snapshot` ★ | url, 标题, 可见文本, 可交互元素及 selector | page_snapshot |
| POST `/environments/{id}/page/click` ★ | `{selector}`, 真实鼠标事件点中心 | page_click |
| POST `/environments/{id}/page/type` ★ | `{selector, text, clear?, submit?}` | page_type |
| POST `/environments/{id}/page/evaluate` ★ | `{expression}`, promise 会等待, 回 JSON 值 | page_evaluate |
| GET `/environments/{id}/screenshot` ★ | `format` `quality` `full_page` `target_id` `encoding` | page_screenshot (回 image) |
| GET · POST `/environments/{id}/cookies` | 导出, 导入 (CDP 列表, JSON, Netscape, 原始串; `domains` 过滤) | set_cookies ★ (导出不进 MCP, 输出打码) |
| GET · PUT `/environments/{id}/storage` ★ | 当前标签页所在源的 localStorage 与 sessionStorage; 写前先 navigate 到该源 | get_storage, set_storage |
| POST `/environments/{id}/account-pack/export` · `/account-packs/import` | 账号包 (含 cookie, 可加密) | |

runtime 里 `cdp_http` 给 Playwright `connectOverCDP`, `cdp_ws` ★ 给 Puppeteer `connect({browserWSEndpoint})`; WebKit 族内核没有 CDP, 页面路由回 `code: -1`.

### C 缓存代理 (hxcp)

| 方法 路径 | 作用 | MCP 工具 |
|---|---|---|
| POST `/environments/{id}/hxcp/start` · `/stop` | 给运行中的环境挂 / 卸 hxcp (CDP 档) | start_hxcp, stop_hxcp |
| GET `/environments/{id}/hxcp/status` | 挂载状态 | hxcp_status |
| GET `/cache/stats` | 8898 命中率与省流字节 (只读透传, 仅人类通道) | |

### P 出口代理

| 方法 路径 | 作用 | MCP 工具 |
|---|---|---|
| POST `/proxies/parse` | 解析代理链接 (http, https, socks5, `hxpxy://身份`, direct, system), 不回显密码 | parse_proxy |
| PUT `/environments/{id}` `{proxy: {link}}` | 绑定代理, 运行中显示 `pending_restart` | update_profile (`proxy_link`) |
| POST `/environments/{id}/proxy/test` | 按该环境自己的出网路径测出口 IP 与地区 | |
| GET · POST · PUT · DELETE `/proxies`, POST `/proxies/check` | 代理池与检测 (仅人类通道) | |

### 指纹 (读 B 实例)

| 方法 路径 | 作用 | MCP 工具 |
|---|---|---|
| GET `/environments/{id}/fingerprint/check` | 网页实际读到的 UA, 平台, 语言, 时区, 屏幕, WebGL | fingerprint_check |
| GET `/environments/{id}/doctor` · POST `/doctor/fix` | 网络, 语言, 时区, 时钟, WebRTC, DNS, 字体体检与修复 | check_profile, repair_profile |
| GET · POST `/environments/{id}/site-checks[/{kind}]` | 检测站点评分 | |
| GET `/consistency/{rules,devices}` · POST `/consistency/{check,fix,generate}` · POST `/environments/{id}/consistency/{check,fix}` | 指纹自洽引擎 (已实现): 规则与机型库, 校验, 一键修正, 按出口生成自洽指纹, 契约见 `docs/reference/consistency-api.md` | |

## 接入配置 ★

`GET /api/v1/connect` 回 hx-browser MCP 的三种客户端配置, 密钥写成 `${HXB_API_KEY}` 占位:

```sh
export HXB_API_KEY=...   # 控制台 系统 / 外部接入
claude mcp add --transport http hx-browser http://127.0.0.1:8325/mcp --header "x-api-key: $HXB_API_KEY"
```

```json
{"mcpServers": {"hx-browser": {"type": "http", "url": "http://127.0.0.1:8325/mcp", "headers": {"x-api-key": "${HXB_API_KEY}"}}}}
```

```toml
[mcp_servers.hx-browser]
url = "http://127.0.0.1:8325/mcp"
env_http_headers = { "x-api-key" = "HXB_API_KEY" }
```

MCP 每次调用带 `project` 参数. 要完整的 Playwright 工具集时, 用 `GET /environments/{id}/connect` 给的配置把 Playwright MCP 挂到该环境的 CDP 上:

```json
{"mcpServers": {"playwright-env_xxx": {"command": "npx", "args": ["@playwright/mcp@latest", "--cdp-endpoint", "http://127.0.0.1:43001"]}}}
```

同一响应还有 `playwright_python` `playwright_node` `puppeteer` `chrome_devtools_mcp_json` 片段, 已填好项目名与环境 id.

## 最小流程

`packages/browser/examples/agent_quickstart.py`: 新建 -> 启动 -> 拿 CDP -> Playwright 打开页面 -> 快照 -> 截图 -> 停止 -> 进回收站.

```sh
cd packages/browser
HXB_API_KEY=... HXB_PROJECT=quickstart uv run python examples/agent_quickstart.py --url https://example.com
```

同样的事用 curl:

```sh
H=(-H "x-api-key: $HXB_API_KEY" -H "X-BCP-Project: quickstart" -H "content-type: application/json")
B=http://127.0.0.1:8325/api/v1
ID=$(curl -s "${H[@]}" -X POST $B/environments -d '{"name":"demo"}' | jq -r .data.id)
curl -s "${H[@]}" -X POST $B/environments/$ID/start | jq .data.runtime.cdp_http
curl -s "${H[@]}" -X POST $B/environments/$ID/page/navigate -d '{"url":"https://example.com"}'
curl -s "${H[@]}" $B/environments/$ID/page/snapshot | jq '.data.elements[:5]'
curl -s "${H[@]}" $B/environments/$ID/screenshot -o shot.png
curl -s "${H[@]}" -X POST $B/environments/$ID/stop
```

本机设了 `HTTP_PROXY` 时, 连 CDP 的客户端要把 `127.0.0.1` 放进 `NO_PROXY`.
