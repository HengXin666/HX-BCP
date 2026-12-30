# 指纹自洽引擎接口

B 层 (`packages/browser`) 的指纹自洽校验, 修正与生成. 控制台和 Agent 都调这里, 判据只在 `hx_browser/consistency/` 一处

- 引擎是纯函数, 不发网络请求, 不读写环境库
- P 层出口地区由调用方给 (`context.egress`); 走环境接口时由服务端按该环境自己的代理路径探测 (`netcheck.lookup_region`), 或读上次探测结果 `last_region`
- C 层缓存代理不改指纹, 与本接口无关

## 数据形状

### profile

环境记录 (`models.Environment`) 的子集, 只认下面这些键, 其余忽略. 缺省值同 `Environment`

```json
{
  "fingerprint": {
    "browser": "sun", "kernel": "chrome", "os": "Linux", "device_type": "desktop",
    "user_agent": "", "language": "en-US,en", "timezone": "America/New_York",
    "resolution": "1920x1080", "device_scale_factor": 1.0, "color_depth": 24,
    "hardware_concurrency": 12, "device_memory": 16,
    "webgl_vendor": "Google Inc. (NVIDIA)", "webgl_renderer": "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 OpenGL 4.5)",
    "webrtc_mode": "proxy", "webrtc_public_ip": ""
  },
  "prefs": { "language_mode": "inherit", "languages": [], "timezone_mode": "inherit", "timezone": "",
             "webrtc": "inherit", "font_isolation": "strict", "firefox_resist_fingerprinting": false },
  "country": "",
  "leak_ack": []
}
```

`user_agent` 为空表示启动时按内核真实主版本与 `os` 生成, 这是推荐值

### context

```json
{
  "egress": { "ip": "203.0.113.7", "country": "US", "timezone": "America/Chicago" },
  "kernel": { "family": "blink", "major": 146 },
  "host_os": "Linux"
}
```

| 键 | 含义 | 缺省 |
|---|---|---|
| egress | P 层出口. `country` 两位国家码, `timezone` IANA 名, `ip` 出口地址 | 无出口时地区组规则只出 info |
| kernel.family | blink / gecko / webkit | 按 `fingerprint.kernel` 与 `browser` 推断 |
| kernel.major | 内核真实主版本 | 0 = 未知, 版本相关规则放宽 |
| host_os | 宿主 os, Windows / macOS / Linux | 服务端所在机器 |

### issue

```json
{
  "rule": "timezone.egress",
  "severity": "error",
  "field": "fingerprint.timezone",
  "actual": "Asia/Shanghai",
  "suggest": "America/Chicago",
  "patch": { "fingerprint.timezone": "America/Chicago" },
  "message": "时区与出口不一致: Asia/Shanghai, 出口 US America/Chicago"
}
```

- `severity`: `error` 网页能直接读出矛盾, `warn` 可疑或真机少见, `info` 提示不扣分
- `field`: 主字段, 点分路径
- `suggest`: 主字段的建议值, 没有可自动给的值时为 null
- `patch`: 修正要改的全部字段 (一条规则可能要同时改 mode 和值), `fix` 按它改; 为空表示只能人处理

## 端点

都在 `/api/v1` 下, 响应外壳同其它接口 `{"code": 0, "msg": "success", "data": ...}`. Agent 通道照常要带项目名

### GET /consistency/rules

规则表. `data`: `[{"id", "group", "severity", "fields": [..], "title"}]`

### GET /consistency/devices?os=&family=

真实设备预置库, 可按 os 与内核族过滤. `data`: `[{"id", "name", "os", "families": [..], "resolution", "dpr", "color_depth", "cores", "memory_gb", "webgl_vendor", "webgl_renderer"}]`

### POST /consistency/check

body `{"profile": {...}, "context": {...}}`

```json
{ "ok": false, "counts": { "error": 1, "warn": 2, "info": 0 },
  "issues": [ ... ],
  "derived": { "user_agent": "...", "platform": "Linux x86_64", "hint_platform": "Linux",
               "brands": [ ... ], "device_memory": 8, "screen": "1920x1080", "dpr": 1.0, "timezone": "...", "languages": ["en-US", "en"] },
  "device": "linux-desktop-rtx3060" }
```

`ok` = 没有 error. `derived` 是网页实际会读到的值 (与注入脚本同一套推导). `device` 是硬件字段整组对上的预置机型, 对不上为 ""

### POST /consistency/fix

body 同 check. 先把硬件字段整组换成最接近的真实机型, 再按每条 issue 的 `patch` 改, 最多 3 轮. 幂等: 对结果再 fix 不再改动

```json
{ "profile": { ... }, "applied": [ { "rule": "...", "field": "...", "from": ..., "to": ... } ],
  "device": "linux-desktop-rtx3060", "remaining": [ ... ] }
```

`remaining` 是修完还剩的 issue (多为只能人处理的, 例如宿主与 os 不同)

### POST /consistency/generate

body `{"constraints": {...}}`, 全部可选

| 键 | 含义 |
|---|---|
| os | Windows / macOS / Linux, 缺省 = host_os (画像与宿主同源) |
| family | blink / gecko / webkit, 缺省 blink; webkit 只有 macOS |
| kernel / major | 内核 id 与主版本 |
| device | 指定预置机型 id |
| egress | 同 context.egress, 给了就按它定时区与语言 |
| country | 没有 egress 时按国家定时区与语言 |
| host_os | 同 context |
| seed | 整数, 同 seed 同结果 |

既没有 egress 也没有 country 时, 时区与语言设为跟随出口 (`prefs.timezone_mode = language_mode = "ip"`), 启动时按该环境自己的出口对齐

```json
{ "profile": { ... }, "device": "linux-laptop-uhd630", "issues": [ ... ] }
```

### POST /environments/{id}/consistency/check

body `{"probe_egress": false}`. 用已存环境做 profile. 出口取值顺序: `probe_egress=true` 时现场探测 (经该环境自己的代理, 失败返回错误), 否则 `last_region`, 否则 `country`. 响应同 check, 多一个 `egress_source`: `probe` / `last_region` / `country` / `none`

### POST /environments/{id}/consistency/fix

body `{"probe_egress": false, "apply": false}`. 响应同 fix 加 `egress_source`; `apply=true` 时把修正写回环境 (要写权限), 运行中的环境下次启动生效

## 启动闸门

环境用自定义上游代理 (P 层或任意外部代理) 启动时, 服务端先按该环境自己的代理路径探测出口, 时区或语言与出口有 error 级矛盾 (`timezone.egress`, `language.egress`) 就拒绝启动, 错误信息形如

```
指纹与代理出口不自洽, 已拒绝启动: 时区与出口 US America/Chicago 不一致: Asia/Tokyo. 一键对齐: POST /api/v1/environments/<id>/consistency/fix {"apply": true}, 或把语言与时区设为跟随出口 IP; 确认要这样启动请在 leak_ack 里带上 region_mismatch
```

- 直连与系统代理不拦 (出口就是宿主)
- 探测失败不拦, 记一条 warning
- 界面的 "对齐并启动" = 调一次 fix `apply=true` 再启动; "仍然启动" = 把 `region_mismatch` 加进环境的 `leak_ack` (PUT /environments/{id}) 再启动

## 命令行

```sh
hxb consistency rules
hxb consistency devices [--os Linux] [--family blink]
hxb consistency check    [-f profile.json] [--egress-country US] [--egress-tz America/Chicago] [--egress-ip IP] [--kernel-family blink] [--kernel-major 146] [--host-os Linux]
hxb consistency fix      (同 check)
hxb consistency generate [--os Linux] [--family blink] [--device ID] [--country US] [--seed 1] (以及 --egress-*)
```

`-f` 缺省读 stdin; 输入可以是 profile, 也可以是 `{"profile", "context"}`. 输出 JSON 到 stdout. check 的退出码 0 = 无问题, 1 = 只有 warn, 2 = 有 error
