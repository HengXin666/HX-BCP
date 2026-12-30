// 控制台的演示后端: 托管构建产物并用内存数据回答 /api/v1/*, 供截图与无后端时试界面. 不是 8325 的替代, 形状以 8325 为准
// 用法: node scripts/mock-api.mjs <构建目录> [端口, 默认 8941]
// BCP_CONSISTENCY_URL=http://127.0.0.1:8325 时 /consistency/{check,fix,generate} 转给真实引擎, 否则用下面的演示规则
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

const ROOT = process.argv[2] ?? "dist";
const PORT = Number(process.argv[3] ?? 8941);
const now = Date.now();
const MIN = 60000;

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json", ".woff2": "font/woff2" };

const fp = (o) => ({ browser: "sun", kernel: "cloak", os: "Linux", user_agent: "", language: "en-US,en", timezone: "America/New_York", resolution: "1920x1080", hardware_concurrency: 8, device_memory: 8, webgl_vendor: "Google Inc. (Intel)", webgl_renderer: "ANGLE (Intel, Mesa Intel(R) UHD Graphics 630, OpenGL 4.6)", webrtc_mode: "proxy", ...o });
const px = (host, port) => ({ type: "socks5", host, port, username: "u", has_password: true });

function env(id, name, o = {}) {
	return {
		id, name, lane: "human", project: "", folder: "", in_use: false, in_use_since: 0, readonly: false, tags: [], proxy: null,
		fingerprint: fp(o.fp), created_at: now - 9 * 86400000, last_open_at: 0, runtime: null, hxcp_enabled: false, leak: { exposures: [], acked: [], unavoidable: {}, guarded: true },
		prefs: { isolation: "sandbox" }, launch: { urls: [] }, ...o, ...(o.fp ? { fingerprint: fp(o.fp) } : {}),
	};
}

const run = (port) => ({ pid: 4000 + port, debug_port: port, cdp_http: "http://127.0.0.1:" + port, started_at: now - 23 * MIN });

const state = {
	apiKey: "bcp_00000000000000000000000000009f2a",
	humanLoopback: false,
	envs: [
		env("env_a1", "shop-us-01", { folder: "电商", tags: ["美区", "主号"], proxy: px("us.resi.example", 7890), runtime: run(9301), last_open_at: now - 23 * MIN, last_region: { ip: "203.0.113.7", country: "US", timezone: "America/Chicago" } }),
		env("env_a2", "shop-us-02", { folder: "电商", tags: ["美区"], proxy: px("us.resi.example", 7890), last_open_at: now - 3 * 3600000, last_region: { ip: "203.0.113.9", country: "US", timezone: "America/New_York" } }),
		env("env_a3", "shop-de-01", { folder: "电商", tags: ["欧区"], proxy: px("de.resi.example", 7890), fp: { timezone: "Asia/Shanghai", language: "zh-CN,zh" }, last_region: { ip: "198.51.100.4", country: "DE", timezone: "Europe/Berlin" } }),
		env("env_b1", "social-jp-01", { folder: "社媒", tags: ["日区"], proxy: px("jp.dc.example", 1080), runtime: run(9302), last_open_at: now - 5 * MIN, pending_restart: true, fp: { timezone: "Asia/Tokyo", language: "ja-JP,ja" }, last_region: { ip: "192.0.2.33", country: "JP", timezone: "Asia/Tokyo" } }),
		env("env_b2", "social-jp-02", { folder: "社媒", tags: ["日区"], proxy: px("jp.dc.example", 1080), fp: { timezone: "Asia/Tokyo", language: "ja-JP,ja", device_memory: 32, resolution: "1366x768", hardware_concurrency: 32 } }),
		env("env_c1", "调试-本机直连", { tags: ["调试"], last_open_at: now - 2 * 86400000 }),
		env("env_c2", "新环境-未启动", {}),
		env("env_g1", "crawl-001", { lane: "agent", project: "crawler-a", readonly: true, in_use: true, in_use_since: now - 12 * MIN, runtime: run(9310), proxy: px("pool.hx-pxy", 7890) }),
		env("env_g2", "crawl-002", { lane: "agent", project: "crawler-a", readonly: true, proxy: px("pool.hx-pxy", 7890) }),
	],
	folders: { human: ["电商", "社媒"], "agent:crawler-a": [] },
	proxies: [
		{ id: "px1", label: "美区住宅", type: "socks5", host: "us.resi.example", port: 7890, country: "US", latency_ms: 182, checked_at: now - 40 * MIN },
		{ id: "px2", label: "德区住宅", type: "socks5", host: "de.resi.example", port: 7890, country: "DE", latency_ms: 233, checked_at: now - 50 * MIN },
		{ id: "px3", label: "日区机房", type: "socks5", host: "jp.dc.example", port: 1080, country: "JP", latency_ms: 96, checked_at: now - 20 * MIN },
		{ id: "px4", label: "统一出口 (P)", type: "http", host: "127.0.0.1", port: 7890, country: "", latency_ms: 0, checked_at: 0 },
	],
	trash: [env("env_t1", "旧号-已弃用", { folder: "电商", tags: ["美区"], deleted_at: now - 86400000 })],
	logs: [
		{ at: now - 5 * MIN, action: "env.start", detail: { id: "env_b1" } },
		{ at: now - 12 * MIN, action: "env.start", detail: { id: "env_g1", lane: "agent", project: "crawler-a" } },
		{ at: now - 23 * MIN, action: "env.start", detail: { id: "env_a1" } },
		{ at: now - 3 * 3600000, action: "env.stop", detail: { id: "env_a2" } },
		{ at: now - 86400000, action: "env.delete", detail: { id: "env_t1" } },
	],
	extensions: [{ id: "ext1", name: "uBlock Origin", path: "~/.local/share/hx-bcp/extensions/ublock", categories: ["广告"], platforms: ["chromium"], bind_env_ids: ["env_a1", "env_a2"], created_at: now - 7 * 86400000 }],
	templates: [{ id: "tpl1", name: "美区住宅 Win11", description: "美东时区, 英文, 1920x1080", fingerprint: { os: "Windows", timezone: "America/New_York", language: "en-US,en" }, proxy_strategy: {}, extensions: ["ext1"], launch: { urls: ["https://www.amazon.com"] }, created_at: now - 5 * 86400000 }],
	seq: 1,
};

const COUNTRY = { US: ["America/New_York", "en-US,en"], DE: ["Europe/Berlin", "de-DE,de"], JP: ["Asia/Tokyo", "ja-JP,ja"], CN: ["Asia/Shanghai", "zh-CN,zh"] };
const REAL = [
	{ id: "linux-desktop-uhd630", name: "Linux 台式机 UHD 630", os: "Linux", resolution: "1920x1080", dpr: 1, color_depth: 24, cores: 8, memory_gb: 8, webgl_vendor: "Google Inc. (Intel)", webgl_renderer: "ANGLE (Intel, Mesa Intel(R) UHD Graphics 630, OpenGL 4.6)" },
	{ id: "win-laptop-iris", name: "Windows 笔记本 Iris Xe", os: "Windows", resolution: "1536x864", dpr: 1.25, color_depth: 24, cores: 8, memory_gb: 8, webgl_vendor: "Google Inc. (Intel)", webgl_renderer: "ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)" },
];

function log(action, detail = {}) {
	state.logs.unshift({ at: Date.now(), action, detail });
	state.logs.length = Math.min(state.logs.length, 200);
}

// 演示用规则: 只覆盖契约 consistency-api.md 里最常见的几条, 判据在后端 hx_browser/consistency
function check(profile, ctx) {
	const f = profile.fingerprint ?? {};
	const issues = [];
	const eg = ctx?.egress;
	if (eg?.country && COUNTRY[eg.country]) {
		const [tz, lang] = COUNTRY[eg.country];
		if (f.timezone && f.timezone !== (eg.timezone || tz))
			issues.push({ rule: "timezone.egress", severity: "error", field: "fingerprint.timezone", actual: f.timezone, suggest: eg.timezone || tz, patch: { "fingerprint.timezone": eg.timezone || tz }, message: "时区与出口不一致: " + f.timezone + ", 出口 " + eg.country + " " + (eg.timezone || tz) });
		if (f.language && f.language.split(",")[0] !== lang.split(",")[0])
			issues.push({ rule: "language.egress", severity: "warn", field: "fingerprint.language", actual: f.language, suggest: lang, patch: { "fingerprint.language": lang }, message: "语言与出口国家少见: " + f.language + ", 出口 " + eg.country });
	} else issues.push({ rule: "egress.unknown", severity: "info", field: "proxy", actual: null, suggest: null, patch: {}, message: "还没探测过出口, 地区相关规则跳过; 启动或检测代理后再看" });
	if ((f.device_memory ?? 0) > 8)
		issues.push({ rule: "memory.cap", severity: "error", field: "fingerprint.device_memory", actual: f.device_memory, suggest: 8, patch: { "fingerprint.device_memory": 8 }, message: "navigator.deviceMemory 桌面上限是 8, 现在是 " + f.device_memory });
	if ((f.hardware_concurrency ?? 0) >= 24 && f.resolution === "1366x768")
		issues.push({ rule: "device.coherent", severity: "warn", field: "fingerprint.hardware_concurrency", actual: f.hardware_concurrency, suggest: 8, patch: { "fingerprint.hardware_concurrency": 8, "fingerprint.resolution": "1920x1080" }, message: "1366x768 屏幕配 " + f.hardware_concurrency + " 核, 真机少见" });
	if (f.os && f.os !== "Linux")
		issues.push({ rule: "os.host", severity: "warn", field: "fingerprint.os", actual: f.os, suggest: null, patch: {}, message: "画像 os 与宿主 Linux 不同, 原生指纹只能派生宿主平台, 需人工确认" });
	const counts = { error: 0, warn: 0, info: 0 };
	for (const i of issues) counts[i.severity] += 1;
	const dev = REAL.find((d) => d.resolution === f.resolution && d.cores === f.hardware_concurrency && d.memory_gb === f.device_memory);
	return { ok: counts.error === 0, counts, issues, derived: { platform: "Linux x86_64", hint_platform: "Linux", device_memory: Math.min(8, f.device_memory ?? 8), screen: f.resolution, timezone: f.timezone, languages: (f.language ?? "").split(",") }, device: dev?.id ?? "" };
}

function setPath(obj, path, v) {
	const keys = path.split(".");
	let o = obj;
	for (const k of keys.slice(0, -1)) o = o[k] ??= {};
	o[keys.at(-1)] = v;
}

function fix(profile, ctx) {
	const out = structuredClone(profile);
	const applied = [];
	for (let round = 0; round < 3; round += 1) {
		const r = check(out, ctx);
		const todo = r.issues.filter((i) => Object.keys(i.patch).length);
		if (!todo.length) break;
		for (const i of todo) for (const [k, v] of Object.entries(i.patch)) {
			applied.push({ rule: i.rule, field: k, from: i.actual, to: v });
			setPath(out, k, v);
		}
	}
	const rest = check(out, ctx);
	return { profile: out, applied, device: rest.device, remaining: rest.issues };
}

function egressOf(e) {
	if (e.last_region?.country) return { ...e.last_region, source: "last_region" };
	return null;
}

const ok = (data) => ({ code: 0, msg: "success", data });

// 请求体里的 {proxy: {link}} 按 8325 的 parse_link 简化解析
function proxyOf(p) {
	if (!p?.link) return p ?? null;
	const m = /^(\w+):\/\/(?:([^:@]*)(?::([^@]*))?@)?([^:/]+):(\d+)/.exec(p.link);
	return m ? { type: m[1], host: m[4], port: Number(m[5]), username: m[2] ?? "", has_password: !!m[3] } : null;
}
const find = (id) => state.envs.find((e) => e.id === id);

// 与 8325 一样: start / stop 请求等进程起来或退出后才返回
async function transition(e, to) {
	await new Promise((res) => setTimeout(res, 1600));
	if (to === "start") {
		e.runtime ??= run(9320 + state.seq++);
		e.last_open_at = Date.now();
		e.pending_restart = false;
		if (e.proxy) e.last_region ??= { ip: "203.0.113.50", country: "US", timezone: "America/New_York" };
	} else e.runtime = null;
}

async function api(method, path, body, q) {
	const m = (re) => path.match(re);
	let r;
	if (path === "/lane/session") return ok({ human: true, ttl_s: 43200, by: "cookie", loopback: true });
	if (path === "/status") return ok({ status: "ok", version: "mock", api_port: 8325, cdp_base_port: 9300, running: state.envs.filter((e) => e.runtime?.pid).length });
	if (path === "/environments" && method === "GET") return ok({ list: state.envs, total: state.envs.length, page: 1, page_size: 1000 });
	if (path === "/environments" && method === "POST") {
		const id = "env_n" + state.seq++;
		const e = env(id, body.name || "未命名", { folder: body.folder ?? "", proxy: proxyOf(body.proxy), tags: body.tags ?? [], fp: body.fingerprint ?? {} });
		state.envs.unshift(e);
		log("env.create", { id, name: e.name });
		return ok({ id });
	}
	if (path === "/environments/login-states") return ok({});
	if (path === "/environments/batch") {
		const results = await Promise.all((body.ids ?? []).map(async (id) => {
			const e = find(id);
			if (!e) return { id, ok: false, error: "not found" };
			if (body.action === "start" || body.action === "stop") await transition(e, body.action);
			if (body.action === "move") e.folder = body.folder;
			if (body.action === "tags") e.tags = [...new Set([...e.tags, ...(body.tags ?? [])])];
			if (body.action === "delete") state.envs = state.envs.filter((x) => x.id !== id);
			if (body.action === "proxy") e.proxy = body.proxy;
			return { id, ok: true, error: "" };
		}));
		log("env.batch." + body.action, { n: results.length });
		return ok({ action: body.action, done: results.length, failed: [], results });
	}
	if ((r = m(/^\/environments\/([^/]+)\/(start|stop|restart)$/))) {
		const e = find(r[1]);
		if (!e) return [404, { code: "not_found", msg: "环境不存在" }];
		if (r[2] === "start" && e.proxy && !(e.leak_ack ?? []).includes("region_mismatch")) {
			const bad = check(e, { egress: egressOf(e) }).issues.find((i) => i.rule === "timezone.egress");
			if (bad) {
				await new Promise((res) => setTimeout(res, 600));
				return { code: -1, msg: "指纹与代理出口不自洽, 已拒绝启动: " + bad.message + ". 一键对齐: POST /api/v1/environments/" + e.id + '/consistency/fix {"apply": true}, 或把语言与时区设为跟随出口 IP; 确认要这样启动请在 leak_ack 里带上 region_mismatch' };
			}
		}
		await transition(e, r[2] === "stop" ? "stop" : "start");
		log("env." + r[2], { id: e.id });
		return ok({ id: e.id });
	}
	if ((r = m(/^\/environments\/([^/]+)\/consistency\/(check|fix)$/))) {
		const e = find(r[1]);
		const eg = egressOf(e);
		const ctx = { egress: eg };
		const res = r[2] === "check" ? check(e, ctx) : fix(e, ctx);
		if (r[2] === "fix" && body?.apply) Object.assign(e, { fingerprint: res.profile.fingerprint });
		return ok({ ...res, egress_source: eg ? "last_region" : "none" });
	}
	if ((r = m(/^\/environments\/([^/]+)\/(status)$/))) return ok(find(r[1]));
	if ((r = m(/^\/environments\/([^/]+)\/hxcp\/status$/))) return ok({ status: "absent", pid: 0 });
	if ((r = m(/^\/environments\/([^/]+)$/))) {
		const e = find(r[1]);
		if (!e) return [404, { code: "not_found", msg: "环境不存在" }];
		if (method === "PUT") {
			for (const [k, v] of Object.entries(body)) e[k] = k === "fingerprint" ? { ...e.fingerprint, ...v } : k === "proxy" ? (v.type === "no_proxy" ? null : proxyOf(v)) : v;
			if (body.proxy) delete e.last_region;
			if (e.runtime?.pid) e.pending_restart = true;
			log("env.update", { id: e.id, keys: Object.keys(body) });
		}
		if (method === "DELETE") {
			state.envs = state.envs.filter((x) => x.id !== e.id);
			state.trash.unshift({ ...e, runtime: null, deleted_at: Date.now() });
		}
		return ok(e);
	}
	if (path === "/folders" && method === "GET") return ok(state.folders);
	if (path === "/folders" && method === "POST") return (state.folders.human.push(body.name), ok({ name: body.name }));
	if (path === "/cache/stats") return { engine: { hits: 1840, misses: 620, bytes_served: 52428800, bytes_network: 18874368, saved_ratio: 0.74 }, engine_state: "running", store: { entries: 912, bytes: 73400320, hits: 18400, bytes_served: 734003200 }, flows: { records: 4120 } };
	if (path === "/fingerprint/verdict") return ok({ verdict: "yellow", checked: 12, at: new Date(now - 3600000).toISOString(), evidence: [] });
	if (path === "/proxies" && method === "GET") return ok({ list: state.proxies });
	if (path === "/proxies" && method === "POST") {
		const p = { id: "px" + state.seq++, ...body };
		state.proxies.push(p);
		return ok(p);
	}
	if (path === "/proxies/check") {
		await new Promise((res) => setTimeout(res, 700));
		if (!body.host) return ok({ ok: false, error: "缺少主机" });
		if (/fail|bad/.test(body.host)) return ok({ ok: false, error: "连接被拒绝" });
		const cc = /de\./.test(body.host) ? "DE" : /jp\./.test(body.host) ? "JP" : "US";
		return ok({ ok: true, ip: "203.0.113." + (body.port % 200), country: cc, city: cc === "US" ? "Chicago" : "", isp: "Example ISP", latency_ms: 120 + (body.port % 100) });
	}
	if (process.env.BCP_CONSISTENCY_URL && /^\/consistency\/(check|fix|generate)$/.test(path)) {
		const res = await fetch(process.env.BCP_CONSISTENCY_URL + "/api/v1" + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
		return [res.status, await res.json()];
	}
	if (path === "/consistency/check") return ok(check(body.profile ?? {}, body.context));
	if (path === "/consistency/fix") return ok(fix(body.profile ?? {}, body.context));
	if (path === "/consistency/generate") {
		const d = REAL[0];
		const cc = body.constraints?.egress?.country ?? body.constraints?.country;
		const [tz, lang] = COUNTRY[cc] ?? ["", ""];
		const profile = { fingerprint: fp({ os: d.os, resolution: d.resolution, hardware_concurrency: d.cores, device_memory: d.memory_gb, webgl_vendor: d.webgl_vendor, webgl_renderer: d.webgl_renderer, timezone: tz, language: lang }), prefs: cc ? {} : { timezone_mode: "ip", language_mode: "ip" } };
		return ok({ profile, device: d.id, issues: [] });
	}
	if (path === "/consistency/devices") return ok(REAL);
	if (path === "/kernels") return ok({ kernels: [{ id: "cloak", label: "CloakBrowser 146", family: "blink", path: "/opt/cloak/chrome", available: true, default: true, envs: 7, features: { cdp: true, live_view: true, cookies: true, sandbox: true, proxy: true } }, { id: "camoufox", label: "Camoufox 135", family: "gecko", path: "", available: false, source: "missing", envs: 0 }], default: "cloak", inherit: { envs: 0, blink: "", gecko: "" } });
	if (path === "/trash") return ok({ list: state.trash });
	if (path === "/orphans") return ok({ count: 1, orphans: [{ pid: 51234, debug_port: 9333, env_id: "env_c1", cmdline: "chromium --remote-debugging-port=9333 --user-data-dir=~/.local/share/hx-bcp/profiles/env_c1" }] });
	if (path === "/logs") return ok({ list: state.logs.slice(0, Number(q.get("limit") ?? 100)) });
	if (path === "/settings" && method === "PUT") { if (body && "human_loopback" in body) state.humanLoopback = !!body.human_loopback; return ok({ human_loopback: state.humanLoopback }); }
	if (path === "/settings") return ok({ human_loopback: state.humanLoopback, data_dir: "~/.local/share/hx-bcp", api_port: 8325, cdp_base_port: 9300, api_key: state.apiKey, default_headless: false, auto_cleanup: true, kernel_paths: { blink: "", gecko: "", webkit: "" } });
	if (path === "/extensions" && method === "GET") return ok({ list: state.extensions });
	if (path === "/templates" && method === "GET") return ok({ list: state.templates });
	if (path === "/connect") {
		const url = "http://127.0.0.1:8325/mcp";
		return ok({ base_url: "http://127.0.0.1:8325", openapi: "http://127.0.0.1:8325/openapi.json", project: "<project>", headers: { "x-api-key": "${HXB_API_KEY}", "x-bcp-project": "<project>" }, mcp: {
			mcp_json: JSON.stringify({ mcpServers: { "hx-browser": { type: "http", url, headers: { "x-api-key": "${HXB_API_KEY}" } } } }, null, 2),
			claude_code: 'claude mcp add --transport http hx-browser ' + url + ' --header "x-api-key: $HXB_API_KEY"',
			codex_toml: '[mcp_servers.hx-browser]\nurl = "' + url + '"\nenv_http_headers = { "x-api-key" = "HXB_API_KEY" }',
			note: "every tool call carries project=<project>; export HXB_API_KEY first",
		} });
	}
	if ((r = m(/^\/environments\/([^/]+)\/connect$/))) {
		const e = state.envs.find((x) => x.id === r[1]);
		if (!e) return [404, { code: 404, msg: "环境不存在" }];
		const http = e.runtime?.cdp_http ?? "";
		const head = 'H = {"x-api-key": os.environ["HXB_API_KEY"], "X-BCP-Project": "' + (e.project || "<project>") + '"}';
		return ok({ running: !!e.runtime, cdp_http: http, cdp_ws: http ? http.replace("http", "ws") + "/devtools/browser/mock" : "", cdp_port: e.runtime?.debug_port ?? 0, snippets: {
			playwright_python: ["import os, httpx", "from playwright.sync_api import sync_playwright", head, 'rt = httpx.post("http://127.0.0.1:8325/api/v1/environments/' + e.id + '/start", headers=H, timeout=180).json()["data"]["runtime"]', "with sync_playwright() as p:", '    browser = p.chromium.connect_over_cdp(rt["cdp_http"])', "    page = browser.contexts[0].pages[0]", '    page.goto("https://example.com")'].join("\n"),
			playwright_node: 'import { chromium } from "playwright";\n// ...start ' + e.id + ', then chromium.connectOverCDP(rt.cdp_http)',
			puppeteer: 'import puppeteer from "puppeteer-core";\n// ...start ' + e.id + ', then puppeteer.connect({ browserWSEndpoint: rt.cdp_ws })',
			playwright_mcp_json: http ? JSON.stringify({ mcpServers: { ["playwright-" + e.id]: { command: "npx", args: ["@playwright/mcp@latest", "--cdp-endpoint", http] } } }, null, 2) : null,
			chrome_devtools_mcp_json: http ? JSON.stringify({ mcpServers: { ["devtools-" + e.id]: { command: "npx", args: ["chrome-devtools-mcp@latest", "--browserUrl", http] } } }, null, 2) : null,
		} });
	}
	if (path === "/access" && method === "GET") return ok({
		base: "http://127.0.0.1:8325", api_key: state.apiKey, headers: { "x-api-key": "<api_key>", "x-bcp-project": "<project>" },
		project_rule: "^[a-z0-9][a-z0-9_-]{0,63}$", agent_paths: ["/api/v1/environments", "/api/v1/consistency/*", "/api/v1/environments/{id}/* (only its own project)"],
		mcp: { url: "http://127.0.0.1:8325/mcp", tools: ["list_environments", "create_environment", "start_environment", "stop_environment", "page_goto", "page_click", "page_type", "page_screenshot"] },
		human_loopback: state.humanLoopback,
		rules: ["x-api-key present means agent lane, x-bcp-lane: human is refused (403 lane_forbidden)", "agent lane needs x-bcp-project, missing gives 400 project_required", "agent sees and changes only browsers of its own project", "human lane is the console session cookie or the local token, never the api key"],
	});
	if (path === "/access/rotate-key" && method === "POST") { state.apiKey = "bcp_" + Math.random().toString(36).slice(2, 14) + "9f2a"; return ok({ api_key: state.apiKey }); }
	return [404, { code: "not_found", msg: "mock 没有这个接口: " + method + " " + path }];
}

createServer(async (req, res) => {
	const url = new URL(req.url ?? "/", "http://x");
	const at = url.pathname.indexOf("/api/v1");
	if (at >= 0) {
		const chunks = [];
		for await (const c of req) chunks.push(c);
		const text = Buffer.concat(chunks).toString();
		const out = await api(req.method ?? "GET", url.pathname.slice(at + 7), text ? JSON.parse(text) : {}, url.searchParams);
		const [status, body] = Array.isArray(out) ? out : [200, out];
		res.writeHead(status, { "content-type": "application/json" });
		return res.end(JSON.stringify(body));
	}
	const rel = normalize(url.pathname === "/" ? "/index.html" : url.pathname).replace(/^(\.\.[/\\])+/, "");
	try {
		const data = await readFile(join(ROOT, rel));
		res.writeHead(200, { "content-type": TYPES[extname(rel)] ?? "application/octet-stream" });
		res.end(data);
	} catch {
		res.writeHead(200, { "content-type": "text/html" });
		res.end(await readFile(join(ROOT, "index.html")));
	}
}).listen(PORT, "127.0.0.1", () => console.log("mock console on http://127.0.0.1:" + PORT));
