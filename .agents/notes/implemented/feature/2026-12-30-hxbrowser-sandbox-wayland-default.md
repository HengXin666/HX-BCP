# Agent Note: 沙箱副本在 Wayland 桌面上默认走原生 Wayland 窗口 (#32)

Status: implemented

## Problem

#32 排查: 新建环境默认进 bwrap 沙箱 (2026-11-15 防泄漏默认), 沙箱在有桌面时默认
`sandbox_x11=nested`, 浏览器跑在 Xephyr 里。Xephyr 没有 DRI3, 浏览器只能用 llvmpipe
软件渲染, 同负载 CPU 约为 GPU 路径的 90 倍, 帧率减半。`start_nested` 还把 plan.env
换成只剩 DISPLAY, 输入法变量丢失, 嵌套窗口里打不了中文。

钉 x11 的唯一理由 (2026-10-13) 是 xdotool 要能看到窗口来断言 visible。

## Decision

1. `window_system=auto` 只在 `display_iso.wants_wayland` 一处解析: 沙箱副本 + 显示方案是
   用户桌面 + 有 Wayland compositor socket 时取原生 Wayland, 否则照旧 x11。
   - Wayland 协议本身隔离客户端, Xephyr 要防的读窗口/全局键盘在 Wayland 上不存在,
     所以这一步不削弱沙箱的显示隔离。沙箱只绑 compositor socket, `/dev/dri` 默认已绑。
   - 进程隔离 (process) 不变: 它本来就直连宿主 Xwayland, 有 DRI3, 也要 xdotool 摆位。
   - 纯 X11 会话仍默认 nested。共享宿主 X 等于放弃显示隔离 (同一 X server 的客户端
     可互读窗口与键盘), 防泄漏默认不能悄悄放宽; 需要显卡的人在高级页选 "共享桌面 X"。
2. Wayland 档的窗口断言改走 CDP (`window.cdp_window_verdict`): `Target.getTargets` 取
   page, `Browser.getWindowForTarget` 读到非零尺寸的窗口才算 visible。位置交给合成器,
   focus 接口照旧明确返回失败。
3. 输入法: Wayland 档 Chromium 加 `--enable-wayland-ime` (主版本 >= 115, 更早的
   text-input-v1 有崩溃 crbug 1431532); 主版本 >= 129 时固定协议版本, KWin 上用 1
   (fcitx 文档: KWin 与 Chromium 的 v3 有兼容问题), 其他合成器用 3。输入法经合成器,
   沙箱不需要 D-Bus。`start_nested` 保留 xenv.SESSION_KEYS 白名单变量。
4. leakproof.sandbox_blocker 按 "假如开沙箱" 判断 (wants_wayland(sandboxed=True)): Wayland
   桌面上缺 Xephyr 不再挡沙箱。

## 局限

- 沙箱里 Chromium 仍拿宿主 `/dev/dri`; `sandbox_gpu=false` 时 Wayland 档同样软件渲染。
- 纯 X11 会话的默认仍慢。`Xephyr -glamor` 是否能给客户端 DRI3 未验证。
