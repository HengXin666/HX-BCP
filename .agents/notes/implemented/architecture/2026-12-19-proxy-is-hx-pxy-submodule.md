# Agent Note: packages/proxy 是 hx-pxy 的子模块, 自动跟随

Status: implemented

## Problem

`packages/proxy` 原是 hx-pxy 的 git subtree 副本 (2026-11-23 并入), 之后又在副本里单独加了统一入口, 槽位和 Mihomo hub。
hx-pxy 的修复要手工 subtree 拉取, 两边经常只更新一边, 源码已分叉。

## Decision

- 统一入口与槽位已并回 hx-pxy (hx-pxy#12), 决策记录随代码在 hx-pxy 的 `.agents/notes/implemented/architecture/2026-11-23-proxy-unified-entry.md`
- `packages/proxy` 改为指向 hx-pxy main 的 git 子模块 (`branch = main`), 本仓库不再改其中代码
- `.github/workflows/bump-hx-pxy.yml` 收到 hx-pxy 发来的 `hx-pxy-updated` 事件, 或每 30 分钟定时, 执行 `git submodule update --remote` 并把新指针推到 main
- 根 `ci.yml` 的 `proxy` 作业 checkout 带子模块; `proxy-release.yml` 删除, 发版只走 hx-pxy 的 `v*` tag (`install.sh` 本来就从 hx-pxy Releases 下载, 本仓库从未发过 `proxy-v*`)
- `docs/architecture/proxy-entry.md` 只留指向 hx-pxy `docs/ENTRY.md` 的说明, 不再维护两份

## Alternatives considered

- **什么都不做, 继续 subtree 手工拉取。** 最强理由: 仓库自包含, 克隆不用带子模块。否决: 已经分叉过, 靠人记得拉取不可靠.
- **Go module 依赖。** 最强理由: Go 的标准做法。否决: 这里消费的是整个程序 (web 前端, 脚本, 发版包), 不是库.
- **Dependabot gitsubmodule。** 最强理由: 零配置。否决: 最快每天一次且要手动合 PR, 达不到同时更新.

## Consequences

- 克隆后要 `git submodule update --init packages/proxy`
- 机器人推送的指针提交不触发本仓库 CI; 代码已在 hx-pxy CI 测过
- 在 `packages/proxy` 里改代码会在下一次自动更新时被覆盖, 必须去 hx-pxy 提 PR
