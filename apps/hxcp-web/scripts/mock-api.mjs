// hxcp 控制台的演示后端: 托管构建产物并用内存数据回答 hxcp.api 的接口, 供截图与无后端时试界面. 形状以 8898 为准
// 用法: node scripts/mock-api.mjs <构建目录, 默认 ../../packages/cache-proxy/src/hxcp/web> [端口, 默认 8942]
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

const ROOT = process.argv[2] ?? "../../packages/cache-proxy/src/hxcp/web";
const PORT = Number(process.argv[3] ?? 8942);
const now = Date.now() / 1000;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json" };

const rules = { decrypt: ["cdn.example.com"], never_decrypt: ["bank.example.com"], decrypt_all: false, updated_at: now - 600 };
const hostRow = (host, saved, mode, o = {}) => ({ host, entries: 40, bytes: 3 << 20, hits: 120, saved, conns: 18, clients: ["env_a1"], last: now - 30, mode, reason: mode === "decrypt" ? "规则: 解密" : "默认隧道", ...o });
const hosts = [hostRow("cdn.example.com", 18 << 20, "decrypt"), hostRow("img.example.com", 9 << 20, "decrypt"), hostRow("www.amazon.com", 0, "tunnel"), hostRow("bank.example.com", 0, "tunnel", { reason: "规则: 永不解密" })];
const entries = Array.from({ length: 6 }, (_, i) => ({ key: "k" + i, url: "https://cdn.example.com/static/app." + i + ".js", host: "cdn.example.com", type: "script", status: 200, size: 48000 + i * 9000, hit_count: 40 - i * 5, source: "fill", stored_at: now - 3600 * i, fresh_until: now + 86400, etag: 'W/"' + i + '"' }));
const flows = Array.from({ length: 12 }, (_, i) => ({ kind: i % 4 === 3 ? "tunnel" : i % 2 ? "hit" : "flow", verdict: i % 2 ? "hit" : "miss", url: (i % 4 === 3 ? "https://www.amazon.com/" : "https://cdn.example.com/static/app." + (i % 6) + ".js"), method: "GET", status: 200, size: 52000, type: "script", mime: "text/javascript", client: "env_a1", via: "proxy", tls: i % 4 === 3 ? "tunnel" : "decrypt", http_version: "h2", ms: 20 + i * 7, at: now - i * 40, req_headers: { "user-agent": "Mozilla/5.0" }, resp_headers: { "content-type": "text/javascript", etag: 'W/"1"' }, body_ref: { sha256: "ab" + i, size: 52000 } }));

function api(method, path, q, body) {
	if (path === "/stats") return { engine: { hits: 1840, misses: 620, bytes_served: 52428800, bytes_network: 18874368, saved_ratio: 0.74, tunnels: 210, decrypted: 96, revalidated: 31, errors: 2, reasons: { hit: 1840, miss: 520, "no-store": 80, private: 20 } }, engine_state: "running", running: 3, instances: 3, store: { entries: 912, bytes: 73400320, hits: 18400, bytes_served: 734003200, root: "~/.local/share/hx-bcp/hxcp" }, flows: { enabled: true, records: 4120, written: 4120, dropped: 0, root: "~/.local/share/hx-bcp/hxcp/flows" } };
	if (path === "/access") return { running: true, proxy_url: "http://127.0.0.1:8899", listeners: [{ name: "default", mode: "proxy", port: 8899, host: "127.0.0.1", upstream: "socks5://us.resi.example:7890", upstream_auth: true }], decrypting: true, rules, ca: { exists: true, path: "~/.local/share/hx-bcp/hxcp/ca.crt" }, snippets: { curl: "curl -x http://127.0.0.1:8899 https://example.com", chromium: "--proxy-server=http://127.0.0.1:8899" }, notes: {} };
	if (path === "/clients") return { clients: [{ client: "env_a1", kinds: ["proxy"], state: "running", updated_at: now - 20 }, { client: "env_b1", kinds: ["cdp"], state: "running", updated_at: now - 50 }] };
	if (path === "/hosts") return { hosts };
	if (path === "/rules" && method === "PUT") return Object.assign(rules, body);
	if (path === "/rules") return rules;
	if (path === "/rules/host") { const s = new Set(rules.decrypt), n = new Set(rules.never_decrypt); s.delete(body.host); n.delete(body.host); if (body.mode === "decrypt") s.add(body.host); if (body.mode === "never") n.add(body.host); rules.decrypt = [...s]; rules.never_decrypt = [...n]; return rules; }
	if (path === "/flows") return { count: flows.length, flows };
	if (path === "/flow/body") return { text: "console.log('hello')", size: 20, returned: 20, eof: true, offset: 0 };
	if (path === "/entries") return { count: entries.length, entries };
	if (path === "/body") return { sha256: "ab", size: 20, preview: "console.log('hello')" };
	if (path === "/entry") return { deleted: 1 };
	if (path === "/purge") return { purged: 3 };
	return null;
}

createServer(async (req, res) => {
	const url = new URL(req.url ?? "/", "http://x");
	const chunks = [];
	for await (const c of req) chunks.push(c);
	const text = Buffer.concat(chunks).toString();
	const out = api(req.method ?? "GET", url.pathname, url.searchParams, text ? JSON.parse(text) : {});
	if (out) {
		res.writeHead(200, { "content-type": "application/json" });
		return res.end(JSON.stringify(out));
	}
	const rel = normalize(url.pathname === "/" ? "/index.html" : url.pathname).replace(/^(\.\.[/\\])+/, "");
	try {
		const data = await readFile(join(ROOT, rel));
		res.writeHead(200, { "content-type": TYPES[extname(rel)] ?? "application/octet-stream" });
		res.end(data);
	} catch {
		res.writeHead(404);
		res.end();
	}
}).listen(PORT, "127.0.0.1", () => console.log("mock hxcp on http://127.0.0.1:" + PORT));
