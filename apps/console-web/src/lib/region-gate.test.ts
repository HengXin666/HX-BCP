import { describe, expect, it } from "vitest";
import { REGION_MISMATCH, regionRefusal } from "./api-write";

/** 与后端 hx_browser/consistency/gate.py 的拒绝文案同形. */
const HINT = '一键对齐: POST /api/v1/environments/e1/consistency/fix {"apply": true}, 或把语言与时区设为跟随出口 IP; 确认要这样启动请在 leak_ack 里带上 region_mismatch';

describe("启动闸门: regionRefusal", () => {
	it("常量与后端一致", () => {
		expect(REGION_MISMATCH).toBe("region_mismatch");
	});

	it("取出给人看的那半句, 去掉前缀和接口说明", () => {
		const err = "HTTP 400 1 指纹与代理出口不自洽, 已拒绝启动: 时区 Asia/Shanghai 与出口 US 不符; 语言 zh-CN 与出口 US 不符. " + HINT;
		expect(regionRefusal(err)).toBe("时区 Asia/Shanghai 与出口 US 不符; 语言 zh-CN 与出口 US 不符");
	});

	it("没有已拒绝启动前缀时保留整句头部", () => {
		expect(regionRefusal("出口地区不符. 一键对齐 ... region_mismatch")).toBe("出口地区不符");
	});

	it("不是地区闸门的拒绝返回 null", () => {
		expect(regionRefusal("字体隔离需要 fontconfig (fc-list); 已拒绝启动, 未降级")).toBeNull();
		expect(regionRefusal("HTTP 500")).toBeNull();
	});
});
