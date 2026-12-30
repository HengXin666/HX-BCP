import { beforeEach, describe, expect, it, vi } from "vitest";
import { ok, stubFetch } from "../test/fetch";
import { fixable, formFromProfile, patchForm, patchPrefs, prefsApplied, profileOf, type Issue } from "./consistency";
import { BLANK_FORM } from "./fp-form";

/** consistency.ts 用模块级变量记住 "后端没有这组路由", 每个用例重新加载模块. */
async function load() {
	vi.resetModules();
	return import("./consistency");
}

const profile = { fingerprint: { timezone: "Asia/Shanghai", language: "zh-CN,zh" } };
const context = { egress: { ip: "1.2.3.4", country: "US", timezone: "America/New_York" } };

describe("自洽适配层: 回退与记住", () => {
	beforeEach(() => vi.resetModules());

	it("后端成功时用后端数据, demo 为假", async () => {
		const { consistencyApi } = await load();
		const data = { ok: true, counts: { error: 0, warn: 0, info: 0 }, issues: [] };
		const f = stubFetch(ok(data));
		const r = await consistencyApi.check(profile, context);
		expect(r).toEqual({ ok: true, data, demo: false });
		expect(f).toHaveBeenCalledTimes(1);
		const [url, init] = f.mock.calls[0];
		expect(url).toBe("api/v1/consistency/check");
		expect(init?.method).toBe("POST");
		expect(JSON.parse(String(init?.body))).toEqual({ profile, context });
	});

	it.each([404, 405, 501])("HTTP %i 回退演示规则, 并记住不再请求后端", async (status) => {
		const { consistencyApi } = await load();
		const { mockCheck, mockFix } = await import("./consistency-mock");
		const f = stubFetch({ status, body: { code: status, msg: "Not Found" } });
		const r1 = await consistencyApi.check(profile, context);
		expect(r1).toEqual({ ok: true, data: mockCheck(profile, context), demo: true });
		expect(f).toHaveBeenCalledTimes(1);
		// 第二次 (换一个接口也一样) 直接走演示, 不再先打一枪
		const r2 = await consistencyApi.fix(profile, context);
		expect(r2).toEqual({ ok: true, data: mockFix(profile, context), demo: true });
		expect(f).toHaveBeenCalledTimes(1);
	});

	it("generate 回退时把约束交给演示生成", async () => {
		const { consistencyApi } = await load();
		const { mockGenerate } = await import("./consistency-mock");
		stubFetch({ status: 404 });
		const c = { country: "JP", seed: 7 };
		const r = await consistencyApi.generate(c);
		expect(r).toEqual({ ok: true, data: mockGenerate(c), demo: true });
	});

	it("HTTP 500 不回退, 报后端的错, 也不记住", async () => {
		const { consistencyApi } = await load();
		const f = stubFetch({ status: 500, body: { code: "boom", msg: "引擎崩了" } }, ok({ ok: true, counts: { error: 0, warn: 0, info: 0 }, issues: [] }));
		const r = await consistencyApi.check(profile, context);
		expect(r).toEqual({ ok: false, error: "引擎崩了" });
		expect(f).toHaveBeenCalledTimes(1); // 写请求不重试
		const r2 = await consistencyApi.check(profile, context);
		expect(r2.ok && r2.demo).toBe(false);
		expect(f).toHaveBeenCalledTimes(2);
	});

	it("HTTP 500 无 msg 时给缺省文案", async () => {
		const { consistencyApi } = await load();
		stubFetch({ status: 500 });
		expect(await consistencyApi.check(profile, context)).toEqual({ ok: false, error: "自洽检查失败" });
	});

	it("信封 code 非 0 不回退", async () => {
		const { consistencyApi } = await load();
		stubFetch({ status: 200, body: { code: 1, msg: "参数不对" } });
		expect(await consistencyApi.check(profile, context)).toEqual({ ok: false, error: "参数不对" });
	});

	it("网络错误不回退", async () => {
		const { consistencyApi } = await load();
		vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
		expect(await consistencyApi.check(profile, context)).toEqual({ ok: false, error: "Failed to fetch" });
	});
});

describe("patchForm / patchPrefs / prefsApplied / fixable", () => {

	it("patchForm 只认 fingerprint.<表单字段>, 数字转字符串, null 清空", () => {
		expect(
			patchForm({
				"fingerprint.timezone": "America/New_York",
				"fingerprint.hardware_concurrency": 8,
				"fingerprint.device_memory": null,
				"fingerprint.not_a_form_field": "x",
				"prefs.font_isolation": true,
				fingerprint: "bare",
			}),
		).toEqual({ timezone: "America/New_York", hardware_concurrency: "8", device_memory: "" });
	});

	it("patchPrefs 只取 prefs.<键>", () => {
		expect(patchPrefs({ "prefs.webrtc_policy": "proxy_only", "prefs.font_isolation": true, "fingerprint.os": "Linux", prefs: 1 })).toEqual({
			webrtc_policy: "proxy_only",
			font_isolation: true,
		});
	});

	it("prefsApplied 只搬 fix 实际改过的 prefs 字段, 取 to", () => {
		expect(
			prefsApplied([
				{ rule: "font", field: "prefs.font_isolation", from: false, to: true },
				{ rule: "tz", field: "fingerprint.timezone", from: "Asia/Shanghai", to: "America/New_York" },
			]),
		).toEqual({ font_isolation: true });
		expect(prefsApplied([])).toEqual({});
	});

	const base: Omit<Issue, "patch"> = { rule: "r", severity: "error", field: "f", actual: 1, suggest: 2, message: "m" };
	it("fixable: patch 能落回表单或 prefs 才算可修", () => {
		expect(fixable({ ...base, patch: { "fingerprint.timezone": "UTC" } })).toBe(true);
		expect(fixable({ ...base, patch: { "prefs.font_isolation": true } })).toBe(true);
		expect(fixable({ ...base, patch: { "fingerprint.canvas_seed": 1 } })).toBe(false);
		expect(fixable({ ...base, patch: {} })).toBe(false);
	});

	it("formFromProfile 只取表单字段", () => {
		const form = formFromProfile({ fingerprint: { timezone: "Asia/Tokyo", color_depth: 24, extra: "x" } });
		expect(form).toEqual({ timezone: "Asia/Tokyo", color_depth: "24" });
	});

	it("profileOf 留空字段不进 profile, 数字字段转数字, 带上内核与 prefs 副本", () => {
		const prefs = { font_isolation: true };
		const p = profileOf({ ...BLANK_FORM, os: "", timezone: "UTC", hardware_concurrency: "8" }, { kernel: "chromium", browser: "chrome" }, prefs);
		expect(p.fingerprint).toMatchObject({ timezone: "UTC", hardware_concurrency: 8, kernel: "chromium", browser: "chrome" });
		expect(p.fingerprint).not.toHaveProperty("os");
		expect(p.prefs).toEqual(prefs);
		expect(p.prefs).not.toBe(prefs);
	});
});
