# Agent Note: HX-WebX 登录会话直接进人类通道

Status: implemented

## Problem

控制台经 HX-WebX (`/proxy/hx-browser/`) 打开时, 人已经用口令登录过 HX-WebX, 却还要再粘一次本机令牌或解锁码才能进人类通道. 维护者定的威胁模型: 能完全控制本机的进程本来就能读 `~/.config/hx-bcp/` 伪造任何凭据, 不防它; 要防的是把人类凭据主动交给 Agent 通道 (接口, 配置, 日志, 带 Bearer / api key 的请求).

## Decision

- `lane.HEADER_WEBX` = `x-bcp-webx-human`, 值等于本机 `~/.config/hx-bcp/webx.secret` (0600) 即算人类, `audit.by = "webx"`; 比较用常量时间, 没有这个文件就永远不成立.
- 密钥由 `bcp-lane webx-issue` 生成, 命令不回显密钥; 只有 HX-WebX 的凭据库 (`credentials.json`, 0600) 里有第二份.
- HX-WebX 只对口令登录会话发起, 且不带 `Authorization` / `x-api-key` 的代理请求注入这个头, 其余请求一律剥掉客户端自带的同名头 (HX-WebX 侧见它的 `.agents/notes/implemented/feature/2026-12-30-session-only-header.md`).
- 判定仍只在 `lane.decide`: 通道只由 `x-bcp-lane` 选, webx 头不能把请求切进人类通道; 带 `x-api-key` 仍先被钉在 Agent 通道 (403).
- `api_key_gate.WAIVING_PROOFS` 加 `webx`, 与会话 cookie 同级免密钥.
- 直接打开 8325 不受影响, 仍走会话 cookie / 解锁码 / 令牌.

## Alternatives considered

- **什么都不做, 每 12 小时粘一次令牌**: 最少代码; 但人已经在 HX-WebX 登录过, 这一步只是重复证明, 维护者明确要去掉.
- **HX-WebX 直接注入 `x-bcp-human-token` (复用 human.token)**: BCP 不用改; 但令牌还能换解锁码和会话, 交给另一个进程的权力大于需要, 轮换令牌也会让 HX-WebX 悄悄失效, 审计也分不出来源.
- **信任 `X-HX-Webx-Proxied-For` 或来源地址**: 任何客户端都能写这个头, 本机任何进程都是回环; 不是证明.
- **HX-WebX 给浏览器下发 BCP 会话 cookie**: cookie 会到浏览器和下游日志, 且要 HX-WebX 懂 BCP 的 hmac 格式, 两边耦合更深.

## Consequences

- 泄露或撤销: 删掉 `~/.config/hx-bcp/webx.secret` 或重跑 `bcp-lane webx-issue` 即失效, 不影响 human.token 和现有会话.
- 本机未登录 HX-WebX 的回环访问拿不到这个头 (HX-WebX 分不出人和本机脚本), 仍会弹解锁.

## 验证

packages/lane/tests/test_webx.py, packages/browser/tests/test_lane_scope.py (对头 200 且 by=webx, 错头 401, 对头加 api key 403).
