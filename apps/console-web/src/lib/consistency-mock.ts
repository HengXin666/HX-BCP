/**
 * 后端自洽引擎没上线时的演示规则: 只覆盖契约里最常见的几条 (时区与语言对出口, 内存上限, 屏幕与核数, os 与宿主).
 * 形状与 /consistency/{check,fix,generate} 一致; 真判据在后端 hx_browser/consistency, 这里不追加新规则.
 */
import type { CheckResult, Context, Egress, FixResult, GenerateResult, Issue, Profile, Severity } from "./consistency";

/** 国家 -> [时区, 语言], 只放演示用到的几个. */
export const COUNTRY: Record<string, [string, string]> = {
	US: ["America/New_York", "en-US,en"],
	GB: ["Europe/London", "en-GB,en"],
	DE: ["Europe/Berlin", "de-DE,de"],
	FR: ["Europe/Paris", "fr-FR,fr"],
	JP: ["Asia/Tokyo", "ja-JP,ja"],
	KR: ["Asia/Seoul", "ko-KR,ko"],
	SG: ["Asia/Singapore", "en-SG,en"],
	HK: ["Asia/Hong_Kong", "zh-HK,zh"],
	CN: ["Asia/Shanghai", "zh-CN,zh"],
};

type Device = { id: string; os: string; resolution: string; cores: number; memory: number; vendor: string; renderer: string };

/** 整组取值的真机样例, 随机生成与修正只从这里挑. */
export const DEVICES: Device[] = [
	{ id: "linux-desktop-uhd630", os: "Linux", resolution: "1920x1080", cores: 8, memory: 8, vendor: "Google Inc. (Intel)", renderer: "ANGLE (Intel, Mesa Intel(R) UHD Graphics 630 (CFL GT2), OpenGL 4.6)" },
	{ id: "linux-desktop-rtx3060", os: "Linux", resolution: "2560x1440", cores: 12, memory: 8, vendor: "Google Inc. (NVIDIA)", renderer: "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060/PCIe/SSE2, OpenGL 4.5)" },
	{ id: "linux-laptop-iris", os: "Linux", resolution: "1920x1200", cores: 8, memory: 8, vendor: "Google Inc. (Intel)", renderer: "ANGLE (Intel, Mesa Intel(R) Xe Graphics (TGL GT2), OpenGL 4.6)" },
];

const HOST_OS = "Linux";

function issue(rule: string, severity: Severity, field: string, actual: unknown, suggest: unknown, patch: Record<string, unknown>, message: string): Issue {
	return { rule, severity, field, actual, suggest, patch, message };
}

function str(v: unknown): string {
	return typeof v === "string" ? v : v === undefined || v === null ? "" : String(v);
}

export function mockCheck(profile: Profile, ctx: Context): CheckResult {
	const f = profile.fingerprint ?? {};
	const out: Issue[] = [];
	const eg = ctx.egress;
	const region = eg?.country ? COUNTRY[eg.country] : undefined;
	if (region) {
		const tz = eg?.timezone || region[0];
		if (f.timezone && f.timezone !== tz)
			out.push(issue("timezone.egress", "error", "fingerprint.timezone", f.timezone, tz, { "fingerprint.timezone": tz }, "时区 " + str(f.timezone) + " 与出口 " + eg?.country + " (" + tz + ") 不一致, 网页用 IP 一查就对不上"));
		const lang = str(f.language).split(",")[0];
		if (lang && lang.split("-")[0] !== region[1].split("-")[0])
			out.push(issue("language.egress", "warn", "fingerprint.language", f.language, region[1], { "fingerprint.language": region[1] }, "语言 " + lang + " 在出口国家 " + eg?.country + " 少见"));
	} else {
		out.push(issue("egress.unknown", "info", "proxy", null, null, {}, "还不知道出口在哪, 时区与语言的检查先跳过; 填好代理点 检测出口 后再看"));
	}
	const mem = Number(f.device_memory ?? 0);
	if (mem > 8) out.push(issue("memory.cap", "error", "fingerprint.device_memory", mem, 8, { "fingerprint.device_memory": 8 }, "navigator.deviceMemory 在桌面最多报 8, 现在是 " + mem));
	const cores = Number(f.hardware_concurrency ?? 0);
	const res = str(f.resolution);
	if (cores >= 24 && (res === "1366x768" || res === "1280x720"))
		out.push(issue("device.coherent", "warn", "fingerprint.hardware_concurrency", cores, 8, { "fingerprint.hardware_concurrency": 8, "fingerprint.resolution": "1920x1080" }, res + " 小屏配 " + cores + " 线程, 真机少见"));
	if (f.os && f.os !== HOST_OS)
		out.push(issue("os.host", "warn", "fingerprint.os", f.os, HOST_OS, { "fingerprint.os": HOST_OS }, "画像 " + str(f.os) + " 与宿主 " + HOST_OS + " 不同, 原生指纹只能派生宿主平台"));
	const counts: Record<Severity, number> = { error: 0, warn: 0, info: 0 };
	for (const i of out) counts[i.severity] += 1;
	const dev = DEVICES.find((d) => d.resolution === res && d.cores === cores && d.memory === mem);
	return { ok: counts.error === 0, counts, issues: out, device: dev?.id ?? "", egress_source: eg?.country ? "form" : "none" };
}

function setPath(p: Profile, path: string, v: unknown): void {
	const [head, key] = path.split(".");
	if (head === "fingerprint" && key) p.fingerprint[key] = v;
	if (head === "prefs" && key) p.prefs = { ...(p.prefs ?? {}), [key]: v };
}

export function mockFix(profile: Profile, ctx: Context): FixResult {
	const out: Profile = { ...profile, fingerprint: { ...profile.fingerprint } };
	const applied: FixResult["applied"] = [];
	for (let round = 0; round < 3; round += 1) {
		const todo = mockCheck(out, ctx).issues.filter((i) => Object.keys(i.patch).length);
		if (!todo.length) break;
		for (const i of todo)
			for (const [k, v] of Object.entries(i.patch)) {
				applied.push({ rule: i.rule, field: k, from: i.actual, to: v });
				setPath(out, k, v);
			}
	}
	const rest = mockCheck(out, ctx);
	return { profile: out, applied, device: rest.device, remaining: rest.issues };
}

export function mockGenerate(c: { os?: string; egress?: Egress | null; country?: string; seed?: number }): GenerateResult {
	const seed = c.seed ?? Math.floor(Math.random() * 1000);
	const d = DEVICES[seed % DEVICES.length];
	const cc = c.egress?.country ?? c.country ?? "";
	const region = COUNTRY[cc];
	const fingerprint: Record<string, unknown> = {
		os: d.os,
		resolution: d.resolution,
		hardware_concurrency: d.cores,
		device_memory: d.memory,
		webgl_vendor: d.vendor,
		webgl_renderer: d.renderer,
		user_agent: "",
	};
	if (region) {
		fingerprint.timezone = c.egress?.timezone || region[0];
		fingerprint.language = region[1];
	}
	const profile: Profile = { fingerprint, prefs: region ? {} : { timezone_mode: "ip", language_mode: "ip" } };
	return { profile, device: d.id, issues: [] };
}
