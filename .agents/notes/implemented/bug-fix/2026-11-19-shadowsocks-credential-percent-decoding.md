# Agent Note: SS 凭据必须按 URL 路径规则解码百分号

Status: implemented

Decision-ID: shadowsocks-credential-percent-decoding

## Problem

2026-11-19 数据面所有 Apply 返回 502: 候选配置里一个 `ss`
(`2022-blake3-chacha20-poly1305`) 节点的密码末尾 `=` 被写成 `%3D`, `mihomo -t` 拒绝。
`%3D` 是 URL userinfo 里的 `=`, 不是密码字节; 直接写入候选配置后密码少了 base64 的末尾填充,
mihomo 解码密钥失败。分享链接的 userinfo 是 URL 组件, 必须按百分号解码后才得到真正的
`cipher:password`。

## Code

- `internal/nodeparse/share_uri.go`

## Decision

`parseShadowsocksURI` 在识别 `cipher:password` 之前对整段 userinfo 调用 `url.PathUnescape`。
`ss://` 的两种 userinfo 形态都走这一步: 明文 `cipher:password` 与 base64 编码的 userinfo,
所以 `%3D` 既能还原明文密码的 `=`, 也能还原 base64 的填充后再交给 `decodeBase64`。

选择 `PathUnescape` 而不是 `QueryUnescape`: 前者把 `+` 保留为字面加号, 后者会把密码里的 `+`
变成空格, 而 `+` 是标准 base64 字母表的一部分。非法百分号序列保持原文, 与改动前一致, 不新增
解析失败路径。

## Alternatives considered

- **什么都不做, 让订阅源修正密码。** 最强理由: 密码由数据源生成, 上游改最省事。否决:
  `%3D` 是标准 URL userinfo 编码, 不是脏数据; 订阅每次刷新都会带回同类节点, 临时禁用单个
  节点不能阻止下一次 Apply 502。
- **用 `url.QueryUnescape`。** 最强理由: 同样能解码 `%3D`, 并且和查询参数的处理方式一致。
  否决: 它把 `+` 解码成空格; SS 密码是 base64 密钥, `+` 合法且常见, 会静默改坏本来可用的节点。
- **先按 `:` 拆分再只解码 password 段。** 最强理由: 看起来更精确, 不会碰 cipher。否决:
  base64 形态的 userinfo 在拆分前根本没有 `:`, 其 `%3D` 填充必须先还原才能通过 `decodeBase64`;
  整段一次解码覆盖两种形态, 且 cipher 同样来自 URL 组件, 也应解码。
- **改用 `url.Parse` 取 `User`。** 最强理由: 复用标准库的 userinfo 解析, 自动处理百分号编码。
  否决: `ss://` 的整段 base64 形态没有 `@`, 会被 `url.Parse` 当成主机名而失败; 现有手写解析
  正是为兼容两种形态, 不能替换。

## Consequences

- 带百分号编码凭据的 SS 节点可以被正确规范化, 候选配置不再因为它被 `mihomo -t` 整体拒绝。
- 解析器只在 userinfo 含合法百分号转义时改变结果; 无效转义回退原文, 行为不变。
- 解码正确不等于节点可用: 候选配置仍必须通过数据面的 `mihomo -t`。

## Testing

`internal/nodeparse/parser_test.go` 的 `TestParseShadowsocksPercentEncodedCredentials` 覆盖:
SIP002 明文 userinfo 的 `%3D` (32 字节 base64 密钥的末尾填充), base64 userinfo 的 `%3D`
填充, 以及 `+` 必须保留为加号。`go build ./...` 与
`go test ./internal/nodeparse/ -run 'TestParseShadowsocks'` 的真实输出见任务回执。

2026-11-19 23:19 订阅 `node-maint 非住宅节点` 自动刷新后, 目标节点
`node-4b50fa7e0a5072c3975eade2d6a004dc` 的 `version` 从 2 增到 3, `lifecycle_state` 仍为
`disabled`, 数据面保持 `running`; `internal/store/nodes.go` 的 `upsertSnapshotNode` 对
`disabled` 显式保留, 刷新不会把管理员禁用翻回 candidate。
