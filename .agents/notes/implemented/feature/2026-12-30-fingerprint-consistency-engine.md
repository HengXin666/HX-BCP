# Agent Note: 指纹自洽引擎, 真实机型整组取值, 启动前按出口拦截

Status: implemented (issue #29)

## Problem

用户需求 (2026-12-30): "确保指纹什么的都是自洽的". 后续补充: 业务按 B (浏览器) C (缓存代理) P (出口代理) 三层理解; 代理出口与时区/语言不符只在体检里报, 启动时不拦, 要加启动前拦截 + 一键对齐.

读代码确认的现状:

- `fingerprint.gen_random_fingerprint` 各项独立随机, 屏幕, DPR, 核数, 内存, GPU 可以拼出不存在的机器; 池里 `(1920, 1080, 1.25)` 在 Windows 上实际报 1536x864
- `device_memory` 池含 16 / 32, Chrome 147 之前桌面上限 8 (chromestatus.com/feature/6330376953921536), 注入脚本原样报出
- 注入脚本的 userAgentData 覆写受 `FP.user_agent_data` 控制, 而 `_fp_json_for` 从不给这个键, 所以 Client Hints 与 `Sec-CH-UA-Platform` 一直是宿主内核的真值; os 与宿主不同就自相矛盾
- `cloak.launch_args` / `cloak.derive` 没有调用方 (2026-11-15 ua-kernel-coherence note 已记), cloak 内核与其它 Chromium 内核一样走扩展加 CDP 注入, 不是原生种子派生
- 时区语言只有 ip 模式在启动前按出口替换; inherit / custom 与出口矛盾时照常启动

## Decision

- 引擎放 B 层 `hx_browser/consistency/`, 纯函数 check / fix / generate, 不发网络请求. P 层出口作为 `context.egress` 输入, 来源只有 `netcheck.lookup_region` (走该环境自己的代理路径) 与它写下的 `last_region`, 再退到环境自报的 `country`. C 层不改指纹, 不参与
- 规则表一条一个事实 (rules.RULES, 20 条). 已有判据直接调用: UA 与内核 `tlsprobe.ua_conflicts`, WebRTC `leakproof.webrtc_guarded`, 国家表 `locale`, 偏好互斥 `profile_rules.validate_prefs`, 生效时区语言 `profile_rules.effective_*`
- 网页读到的值只在 `consistency/derive.view` 推导; Client Hints 平台取宿主 os, 因为注入不覆写它. 覆写 userAgentData 会被原型检测到且改不了请求头, 所以不开, 改为 os 与宿主不同在 blink 上判 error
- 硬件一律取真实机型整组 (devices.py, Windows 8, Linux 5, Mac Chrome 15, Safari 15, Mac 数据来自 mac_models). fix 遇到硬件矛盾或对不上任何机型时整组换成最接近的机型, 再按 issue 的 patch 改其余字段, 最多 3 轮, 幂等
- 注入时 deviceMemory 按内核主版本的取值档报 (`derive.reported_memory`), 读不出主版本按 147 以后的档
- 启动闸门 `consistency/gate.py`, 只管自定义上游 (P 层或任意外部代理): 现场探测出口, 时区或语言 error 级矛盾即拒启, 错误里给一键对齐端点; 探测失败只记 warning 不拦 (网络问题不该让浏览器打不开). 直连与系统代理出口就是宿主, 不拦
- "仍然启动" 走 `leak_ack: ["region_mismatch"]`. leakproof 把它列为常驻确认 (STANDING_ACKS), 不随计算出的暴露面清掉

## Consequences

- 带代理启动多一次出口探测 (约 1 到 3 秒, 失败最长约 20 秒后放行). 每次都探, 不缓存, 因为代理换节点后旧结果会放过矛盾
- 已有环境若时区语言与代理出口矛盾会被拒启, 消息里给出 fix 端点与 ack 名
- `gate/consistency_claude.py` 把画像映射成 claude-env 信号离线评分, 假设宿主是中文环境; CN 出口对齐后本来就该像中国用户, 不适用该比较
