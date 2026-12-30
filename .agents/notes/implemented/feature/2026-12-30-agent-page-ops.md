# Agent Note: Agent 页面操作, 接入配置, 接口契约文件

日期: 2026-12-30 · 类别: feature · issue: HengXin666/HX-BCP#30

## Problem

维护者要求 "方便 agent 操作". 调研 (#28 research.md 2.5 节 A1-A3) 结论: REST, MCP, 双通道已有, 缺三样:

1. MCP 只能管环境, 不能操作页面; Agent 拿到 CDP 还得自己起 Playwright
2. 没有可在 CI 比对的接口契约
3. 接入配置要手抄

另外 start 遇到在跑的环境报 "已在运行", `runtime.cdp_ws` 从来没人写, Puppeteer `connect` 拿不到地址.

## Decision

- 不重做已有路由, 不另起 /api/v1/agent 门面. 新能力挂在既有 `/api/v1/environments/{id}/...` 下, lane_guard 的 ENV_PATH 归属判据原样生效
- 页面操作 `api_page.py` 只走 CDP, 不引入 Node 或 Playwright 依赖: pages, page/navigate, page/snapshot, page/click (真实鼠标事件), page/type (Input.insertText), page/evaluate, screenshot, storage. JS 片段放 `page_js.py`
- storage 读写当前标签页所在源 (页面里执行 JS), 不用 DOMStorage 域: 后者在新版 Chrome 要 storageKey, 且读不到没打开过的源也说明不了什么
- MCP 每个页面工具仍是一条 REST 的薄壳 (mcp_tools 原则); page_screenshot 回 MCP image content. 不加 get_cookies 工具: MCP 输出对 cookies 打码是既有规则
- Playwright MCP 不内嵌转发: 要 Node 运行时和每环境子进程生命周期. 改为 `connect_info` / `GET /environments/{id}/connect` 给出 `npx @playwright/mcp --cdp-endpoint <cdp_http>` 配置, Agent 自己挂. 需要内嵌时另开 issue
- 接入配置 `GET /api/v1/connect` 与 `GET /api/v1/environments/{id}/connect`: 密钥一律写 `${HXB_API_KEY}` 占位, 不回显; 项目名取调用方的 Agent 项目
- start 幂等: 在跑直接回当前 runtime 并带 `already_running: true`; 批量 start 经同一处理函数一起受益
- `fill_cdp_ws` 在 start 与 connect 时从 `/json/version` 回填 browser 级 ws
- 契约: `packages/browser/scripts/export_contract.py` 从 app 本身生成 `docs/reference/openapi.json` 与 `mcp-tools.json`, CI 作业 `browser-agent` 用 `--check` 比对. 任何改路由或 MCP 工具表的 PR 都要重跑脚本并提交
- 不加 CLI 子命令: 并行分支在改 `cli.py`, 契约导出用脚本, 配置用 HTTP 端点

## 验证

- 单测 `tests/test_agent_page_api.py` 用记录型假 CDP
- 沙箱真浏览器 (Playwright Chromium 1234, headless) 跑 `examples/agent_quickstart.py`: 新建, 启动, cdp_ws 回填, connect_over_cdp, 快照, 截图, 停止全部通过; curl 验证 navigate, type, click 后 title 变成 "clicked hello", storage 读写, 第二次 start 回 already_running
