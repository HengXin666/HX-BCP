# 统一出口代理: 入口方言与槽位

`packages/proxy` 是 [hx-pxy](https://github.com/HengXin666/hx-pxy) 的 git 子模块, hx-pxy 的 main 每次有新提交, 它的 `sync-consumers` 工作流就把这里的指针推到最新, 本仓库不跑同步工作流。

入口方言, 槽位, 住宅网关模板, Clash 订阅与发版的完整说明只在 hx-pxy 维护: [docs/ENTRY.md](https://github.com/HengXin666/hx-pxy/blob/main/docs/ENTRY.md)。

改代码或文档请去 hx-pxy 提 PR, 不要在 `packages/proxy` 里改, 下一次同步会覆盖。
