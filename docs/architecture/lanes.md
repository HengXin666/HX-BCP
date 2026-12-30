# 人机双通道

两类使用者共用同一套组件, 但**会话归属与准入不同**。本文件是判定依据, 代码实现在 `packages/lane/`。

## 两条通道

| | 人类通道 | Agent 通道 |
|---|---|---|
| 发起者 | 人 (控制台或本地 CLI) | 程序 (HTTP API) |
| 准入 | 控制台会话 (令牌或 10 分钟解锁链接换来) / HX-WebX 登录会话注入的 `x-bcp-webx-human` / 本机令牌头 | `x-api-key` + 项目名, 两者都必填 |
| 会话归属 | `lane=human` | `lane=agent`, `project=<名字>` |
| 分组 | 按时间 | 按项目名原生分组 |
| Agent 能否接管 | **否** | 是 (仅自己的项目) |
| 人能否查看 | 是 | 是 (只读) |

## 判据

0. 请求带 `x-api-key` 即属于 Agent 通道; 再声明 `lane=human` -> `403 lane_forbidden`。没带密钥的 Agent 请求 -> `401 api_key_required`。
1. 请求带 `lane=human` 时, 必须带控制台会话, `x-bcp-webx-human` (等于本机 `webx.secret`) 或人类令牌; 缺失或失效 -> `401 human_token_required`。
   `x-bcp-webx-human` 只由 HX-WebX 对口令登录会话注入, 别的请求里同名头会被它剥掉 (见 .agents/notes/implemented/feature/2026-12-30-webx-human-lane.md)。
   本机回环直接算人类只在设置 `human_loopback=true` 时生效, 默认关 (见 .agents/notes/implemented/feature/2026-11-22-lane-convergence.md)。
2. 请求带 `lane=agent` (默认) 时, 必须带项目名; 缺失 -> `400 project_required`。
3. 项目名规则: 小写字母 / 数字 / `-`, 长度 2..40; 归一化后作为分组键。
4. 任何写操作 (启动会话 / 关闭会话 / 修改环境) 都记录 `lane` 与 `project`, 审计不可改。

## 人类令牌

- 生成: `packages/lane` 的 CLI, 落 `$XDG_CONFIG_HOME/hx-bcp/human.token`, 默认 `~/.config/hx-bcp/human.token` (文件 0600, 目录 0700)。路径只在 `packages/lane/bcp_paths.py` 决定; 旧的 `~/.bcp/` 由 `hxb serve` 或 `bcp-lane` 启动时自动迁过来并删掉 (见 .agents/notes/implemented/architecture/2026-12-31-xdg-paths.md)。
- 经 HX-WebX 打开控制台: 先 `bcp-lane webx-issue` 生成 `~/.config/hx-bcp/webx.secret`, 再把它登记成 HX-WebX 里 `hx-browser` 的 `sessionOnly` 头凭据, 之后免解锁。
- 本机打开控制台: `bcp-lane unlock-url` (或 `hxb serve` 启动时打印) 给出 10 分钟有效的解锁链接, 链接里不含令牌。
- 不进仓库, 不进 Agent 环境变量; 泄露即失效并重新生成。
- 令牌只证明"这是人在这台机器上操作", 不承担其它授权。

## 为什么这样分

人手动操作的会话与 Agent 批量会话混在一起时, 排障无法区分"我点的"和"程序点的";
更实际的问题是: 若 Agent 能操作人类会话, 它就等于拿到了人在浏览器里的登录态。
把通道拆开, 两边各自可审计。

## 与链路的关系

通道决定**谁发起会话**; 链路决定**流量怎么走**。二者正交:

```text
lane=human  + chain=browser->cache->upstream
lane=agent  + chain=browser->upstream
lane=agent  + chain=browser (直连)
```
