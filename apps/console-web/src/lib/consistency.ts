/**
 * 指纹自洽: 按 docs/reference/consistency-api.md 调 8325 的 /consistency/{check,fix,generate}.
 * 后端还没有这组路由时 (404, 405, 501) 自动换成 consistency-mock.ts 的前端演示规则, demo 为真, 界面标 "演示数据".
 * 判据只在后端 hx_browser/consistency; 这里只搬运, 再把 patch 落回表单.
 */
import { API, requestEnvelope, type HttpResult } from "./http";
import { mockCheck, mockFix, mockGenerate } from "./consistency-mock";
import type { FpForm } from "./fp-form";

export type Severity = "error" | "warn" | "info";

export type Issue = {
	rule: string;
	severity: Severity;
	field: string;
	actual: unknown;
	suggest: unknown;
	patch: Record<string, unknown>;
	message: string;
};

export type Egress = { ip?: string; country?: string; timezone?: string };

export type Profile = {
	fingerprint: Record<string, unknown>;
	prefs?: Record<string, unknown>;
	country?: string;
	leak_ack?: string[];
};

export type Context = { egress?: Egress | null; kernel?: { family?: string; major?: number }; host_os?: string };

export type CheckResult = { ok: boolean; counts: Record<Severity, number>; issues: Issue[]; derived?: Record<string, unknown>; device?: string; egress_source?: string };
export type FixResult = { profile: Profile; applied: { rule: string; field: string; from: unknown; to: unknown }[]; device?: string; remaining: Issue[] };
export type GenerateResult = { profile: Profile; device?: string; issues: Issue[] };

export type Outcome<T> = { ok: true; data: T; demo: boolean } | { ok: false; error: string };

/** 后端没有这组路由时记住, 不再每次先打一枪 404. */
let backendMissing = false;

const MISSING = new Set([404, 405, 501]);

async function call<T>(path: string, body: unknown, mock: () => T): Promise<Outcome<T>> {
	if (!backendMissing) {
		const r: HttpResult<T> = await requestEnvelope<T>(API + path, { method: "POST", body, timeoutMs: 8000 });
		if (r.ok) return { ok: true, data: r.data, demo: false };
		if (!(r.error.kind === "http" && r.error.status !== undefined && MISSING.has(r.error.status))) return { ok: false, error: r.error.message || "自洽检查失败" };
		backendMissing = true;
	}
	return { ok: true, data: mock(), demo: true };
}

export const consistencyApi = {
	check: (profile: Profile, context: Context) => call<CheckResult>("/consistency/check", { profile, context }, () => mockCheck(profile, context)),
	fix: (profile: Profile, context: Context) => call<FixResult>("/consistency/fix", { profile, context }, () => mockFix(profile, context)),
	generate: (constraints: { os?: string; family?: string; egress?: Egress | null; country?: string; seed?: number }) =>
		call<GenerateResult>("/consistency/generate", { constraints }, () => mockGenerate(constraints)),
};

/** 表单里与自洽有关的字段 -> profile. 留空的字段不进 profile, 由引擎按缺省推导. */
const TEXT = ["os", "device_type", "user_agent", "language", "timezone", "resolution", "webgl_vendor", "webgl_renderer", "webrtc_mode", "webrtc_public_ip"] as const;
const NUM = ["color_depth", "hardware_concurrency", "device_memory"] as const;

export function profileOf(f: FpForm, kernel: { kernel: string; browser: string } | null, prefs: Record<string, unknown> = {}): Profile {
	const fp: Record<string, unknown> = {};
	for (const k of TEXT) if (f[k]) fp[k] = f[k];
	for (const k of NUM) if (f[k]) fp[k] = Number(f[k]);
	if (kernel) Object.assign(fp, kernel);
	return { fingerprint: fp, prefs: { ...prefs } };
}

/** patch 里的 prefs.<键> (字体隔离, WebRTC 档位等), 表单没有这些字段, 由对话框另存一份随提交带上. */
export function patchPrefs(patch: Record<string, unknown>): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	for (const [path, v] of Object.entries(patch)) {
		const [head, key] = path.split(".");
		if (head === "prefs" && key) out[key] = v;
	}
	return out;
}

/** fix 实际改过的 prefs 字段 (applied 里 field 以 prefs. 开头的), 不搬整份 prefs, 免得把缺省值写回. */
export function prefsApplied(applied: FixResult["applied"]): Record<string, unknown> {
	return patchPrefs(Object.fromEntries(applied.filter((a) => a.field.startsWith("prefs.")).map((a) => [a.field, a.to])));
}

/** 引擎给的 patch (点分路径) 落回表单: 只认 fingerprint.<表单字段>, 其余 (prefs.*) 留给后端. 返回落了几项. */
export function patchForm(patch: Record<string, unknown>): Partial<FpForm> {
	const out: Partial<FpForm> = {};
	for (const [path, v] of Object.entries(patch)) {
		const [head, key] = path.split(".");
		if (head !== "fingerprint" || !key) continue;
		if ((TEXT as readonly string[]).includes(key) || (NUM as readonly string[]).includes(key)) (out as Record<string, string>)[key] = v === null || v === undefined ? "" : String(v);
	}
	return out;
}

/** fix / generate 回来的整份 profile 落回表单. */
export function formFromProfile(p: Profile): Partial<FpForm> {
	const fp = p.fingerprint ?? {};
	const patch: Record<string, unknown> = {};
	for (const k of [...TEXT, ...NUM]) if (fp[k] !== undefined) patch["fingerprint." + k] = fp[k];
	return patchForm(patch);
}

/** 问题能否一键修: patch 里至少有一项能落回表单或 prefs. */
export function fixable(i: Issue): boolean {
	return Object.keys(patchForm(i.patch)).length > 0 || Object.keys(patchPrefs(i.patch)).length > 0;
}

export const SEVERITY_TEXT: Record<Severity, string> = { error: "矛盾", warn: "少见", info: "提示" };
