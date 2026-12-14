# Agent Note: 受管 Mihomo 绑定物理出口以绕开宿主机 TUN, 无线网卡也绑定

Status: implemented

Decision-ID: egress-binding-bypasses-host-tun

## Problem

宿主机跑 Clash Verge (TUN, auto-route + auto-redirect) 时, 受管 Mihomo 的上游拨号被 TUN 捕获,
再经 Verge 的机场节点出去, 形成代理套代理。本机默认路由是 Wi-Fi (`wlo1`),
`ResolveEgressInterface("auto")` 遇到无线网卡直接返回空串, 不写 `interface-name`,
所以 HX-Pxy 的 TCP 与 UDP (hysteria2) 全部双跳; 显式 `HX_PXY_MIHOMO_EGRESS_INTERFACE=wlo1` 也同样被跳过。

无线跳过来自 2026-08-21 的 cf-worker 排障 (`docs/CF_WORKER_AGGREGATION_20260821.md` 第 3 节)。
同一提交还修了 transport 两处真正导致 reset 的问题 (`ws-opts` 缺 `network: ws`, early-data 路径),
无线绑定的结论没有单独复现过。

## Code

- `internal/dataplane/mihomo/egress.go`

## Decision

- 去掉无线网卡跳过: `auto` 与显式网卡名对 Wi-Fi 一视同仁, 写入全局 `interface-name`。
- `auto` 只在宿主机存在已启用的 TUN 设备 (`/sys/class/net/<name>/tun_flags`) 时绑定;
  没有 TUN 时不绑定, 数据面跟随系统路由, 与改动前的无 TUN 主机行为一致。
- 健康检查和延迟测试由同一个 Mihomo 进程拨号, 全局 `interface-name` 同样覆盖它们。

用 `interface-name` 而不是 `routing-mark`: Verge 的策略路由规则 (`ip rule` 9000-9010) 不含 fwmark 例外,
routing-mark 无处匹配; 而绑定网卡的套接字查路由时带 oif, 表 2022 里出口为 TUN 的默认路由不匹配,
落回 main 表。Verge 自己的 `auto-detect-interface` 也是靠这一点避免回环。

## Alternatives considered

- **什么都不做, 在 Verge 里写 `PROCESS-NAME,mihomo,DIRECT`。** 最强理由: 不动代码, 立刻生效。
  否决: 只对 auto-redirect 接管的 TCP 有效; TUN 栈上的 UDP 和部分 TCP 查不到进程, 仍然走机场;
  而且它依赖每台机器手工改 Verge 配置。
- **保留无线跳过, 只允许显式网卡名绑定无线。** 最强理由: 默认行为不变, 风险最小。
  否决: 跳过的前提 (绑定 Wi-Fi 导致 WebSocket reset) 实测不成立, 留着它等于默认带着代理套代理。
- **用 `routing-mark`。** 最强理由: 不把出口钉在某张网卡上, 网络切换后无需重启。
  否决: 需要宿主机 TUN 配合加 fwmark 例外规则, Verge 默认没有, 单边设置不起作用。
- **每次编译重新解析网卡。** 最强理由: Wi-Fi 与有线切换、TUN 晚于控制面启动时也能跟上。
  否决: 现有契约是启动时解析一次, 改成每次编译要动 Compiler 与 Manager 的状态和测试; 先保持启动时解析,
  切换网络后重启控制面即可。

## Consequences

- 有 TUN 的主机上, 受管 Mihomo 的全部出站 (含 UDP 与健康检查) 直连物理网卡, 不再经过宿主机代理。
- 节点必须从本机网络直接可达; 以前靠宿主机机场才连得上的节点 (实测 hysteria2 居多) 会被健康检查判死。
  需要旧行为时设 `HX_PXY_MIHOMO_EGRESS_INTERFACE=off`。
- 出口网卡在启动时确定; 默认路由换网卡或 TUN 在控制面之后才启动时, 需要重启控制面。

## Testing

`internal/dataplane/mihomo/egress_test.go` 的 `TestTunDevicePresentNeedsAnUpTunDevice` 覆盖:
只有物理网卡, 有启用的 TUN, TUN 未启用, 没有网卡四种情况。

2026-12-14 本机实测 (Verge TUN: auto-route, auto-redirect, strict-route false; 默认路由 wlo1):
绑定 wlo1 的 TCP 套接字本地地址为 `192.168.5.189%wlo1`, Verge `/connections` 看不到绑定的 TCP 与 UDP;
未绑定的对照组本地地址为 `198.18.0.1`, Verge 全部可见。133 个节点抽样两轮 delay 测试,
vless/ws (cf-worker) 绑定 11/30 对未绑定 14/30, 没有出现全部 reset; hysteria2 绑定 4/30 对未绑定 16/30。
