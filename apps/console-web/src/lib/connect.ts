/**
 * 接入配置: GET /connect (hx-browser MCP 给 Claude Code, Cursor, Codex 的配置, 密钥写成 ${HXB_API_KEY} 占位)
 * 与 GET /environments/{id}/connect (某个浏览器的 CDP 地址, Playwright / Puppeteer 代码, 页面级 MCP 配置). 契约见 docs/agent-api.md.
 * 后端没有这两个接口 (旧版 8325) 时返回 null, 页面退回本地拼的示例.
 */
import { API, getEnvelope, type Result } from "./api";
import { KEYS, cachedRead, keyed } from "./cache";

export type McpConfigs = { mcp_json: string; claude_code: string; codex_toml: string; note: string };
export type ConnectInfo = { base_url: string; openapi: string; project: string; headers: Record<string, string>; mcp: McpConfigs };

export type EnvSnippets = {
	playwright_python: string;
	playwright_node: string;
	puppeteer: string;
	playwright_mcp_json: string | null;
	chrome_devtools_mcp_json: string | null;
};
export type EnvConnect = { running: boolean; cdp_http: string; cdp_ws: string; cdp_port: number; snippets: EnvSnippets };

/** 404 / 405 (没有这个路由) 当作旧后端, 换成 null; 其余失败照常报. */
export function missingToNull<T>(r: Result<T>): Result<T | null> {
	if (r.ok) return r;
	return /^HTTP (404|405)\b/.test(r.error) ? { ok: true, data: null } : r;
}

export const connectInfo = keyed<ConnectInfo | null>(KEYS.settings + ":connect", 60000, (signal) => getEnvelope<ConnectInfo>(API + "/connect", signal).then(missingToNull));

/** 运行态会变 (cdp 端口), 缓存只留 3 秒. */
export function envConnect(id: string, signal?: AbortSignal): Promise<Result<EnvConnect | null>> {
	return cachedRead(KEYS.env(id) + ":connect", 3000, (s) => getEnvelope<EnvConnect>(API + "/environments/" + encodeURIComponent(id) + "/connect", s).then(missingToNull), signal);
}

/** 接入示例的页签: 有 /connect 时 MCP 三种客户端用后端给的配置, 否则只有本地拼的 MCP JSON. */
export type SnippetTab = { id: string; label: string; code: string; secret?: string };

export function connectTabs(local: Record<"curl" | "python" | "mcp", string>, localReal: Record<"curl" | "python" | "mcp", string>, info: ConnectInfo | null): SnippetTab[] {
	const tabs: SnippetTab[] = [
		{ id: "curl", label: "curl", code: local.curl, secret: localReal.curl },
		{ id: "python", label: "Python", code: local.python, secret: localReal.python },
	];
	if (!info) return [...tabs, { id: "mcp", label: "MCP 客户端", code: local.mcp, secret: localReal.mcp }];
	return [
		...tabs,
		{ id: "claude", label: "Claude Code", code: "export HXB_API_KEY=<api_key>\n" + info.mcp.claude_code },
		{ id: "mcp", label: "Cursor 等 (JSON)", code: info.mcp.mcp_json },
		{ id: "codex", label: "Codex (TOML)", code: info.mcp.codex_toml },
	];
}
