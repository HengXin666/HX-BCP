import { describe, expect, it } from "vitest";
import { connectTabs, missingToNull, type ConnectInfo } from "./connect";

describe("connect: missingToNull", () => {
	it("成功原样返回", () => {
		expect(missingToNull({ ok: true, data: { a: 1 } })).toEqual({ ok: true, data: { a: 1 } });
	});

	it.each(["HTTP 404", "HTTP 404 not_found Not Found", "HTTP 405 Method Not Allowed"])("%s 当作旧后端, 换成 null", (error) => {
		expect(missingToNull({ ok: false, error })).toEqual({ ok: true, data: null });
	});

	it.each(["HTTP 500 boom", "HTTP 401 human_token_required", "HTTP 4040", "请求超时", "Failed to fetch 404"])("%s 照常报错", (error) => {
		expect(missingToNull({ ok: false, error })).toEqual({ ok: false, error });
	});
});

describe("connect: connectTabs", () => {
	const local = { curl: "curl x", python: "py x", mcp: "{mcp}" };
	const real = { curl: "curl real", python: "py real", mcp: "{mcp real}" };

	it("没有 /connect 时只有本地三页签", () => {
		expect(connectTabs(local, real, null).map((t) => t.id)).toEqual(["curl", "python", "mcp"]);
	});

	it("有 /connect 时 MCP 用后端给的三种客户端配置", () => {
		const info: ConnectInfo = {
			base_url: "http://127.0.0.1:8325",
			openapi: "/openapi.json",
			project: "p",
			headers: {},
			mcp: { mcp_json: "{json}", claude_code: "claude mcp add", codex_toml: "[mcp]", note: "" },
		};
		const tabs = connectTabs(local, real, info);
		expect(tabs.map((t) => t.id)).toEqual(["curl", "python", "claude", "mcp", "codex"]);
		expect(tabs.find((t) => t.id === "claude")?.code).toBe("export HXB_API_KEY=<api_key>\nclaude mcp add");
		expect(tabs.find((t) => t.id === "curl")?.secret).toBe("curl real");
	});
});
