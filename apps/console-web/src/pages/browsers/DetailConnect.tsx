/**
 * 详情 · 接入: 这个浏览器的 CDP 地址与可复制的接管代码 (GET /environments/{id}/connect).
 * 给 Agent 和脚本用: 代码里先 POST start (幂等, 已在跑直接回当前 runtime), 再 connectOverCDP; 密钥读 HXB_API_KEY.
 * 后端没有这个接口时只显示 runtime 里的 cdp_http.
 */
import { useCallback, useState, type JSX } from "react";
import { Copy } from "lucide-react";
import { Badge, Button, EmptyState, toast } from "../../ui";
import type { Env } from "../../lib/api";
import { envConnect, type EnvSnippets } from "../../lib/connect";
import { usePoll } from "../../lib/hooks";
import { KV } from "./ChainParts";
import { Section } from "./DetailParts";

const SNIPPETS: { id: keyof EnvSnippets; label: string; needsRun?: boolean }[] = [
	{ id: "playwright_python", label: "Playwright (Python)" },
	{ id: "playwright_node", label: "Playwright (Node)" },
	{ id: "puppeteer", label: "Puppeteer" },
	{ id: "playwright_mcp_json", label: "Playwright MCP", needsRun: true },
	{ id: "chrome_devtools_mcp_json", label: "DevTools MCP", needsRun: true },
];

async function copy(text: string, what: string): Promise<void> {
	try {
		await navigator.clipboard.writeText(text);
		toast.success("已复制" + what);
	} catch {
		toast.error("浏览器不允许写剪贴板, 请手动选中复制");
	}
}

export function ConnectTab(props: { env: Env }): JSX.Element {
	const id = props.env.id;
	const res = usePoll(useCallback((s: AbortSignal) => envConnect(id, s), [id]), 5000);
	const [tab, setTab] = useState<keyof EnvSnippets>("playwright_python");
	if (res.result && !res.result.ok) return <EmptyState text="读不到接入信息" hint={res.result.error} />;
	const c = res.result?.ok ? res.result.data : null;
	const rtHttp = typeof props.env.runtime?.cdp_http === "string" ? props.env.runtime.cdp_http : "";
	if (res.result?.ok && !c) {
		return (
			<Section title="CDP" right={<Badge variant="secondary">后端未提供 /connect</Badge>}>
				<KV rows={[["cdp_http", rtHttp || null]]} />
			</Section>
		);
	}
	const code = c?.snippets[tab] ?? null;
	return (
		<div className="flex flex-col gap-3" data-testid="detail-connect">
			<Section title="CDP 地址" right={<Badge variant={c?.running ? "success" : "secondary"}>{c?.running ? "运行中" : "未运行"}</Badge>}>
				<KV
					rows={[
						["cdp_http", c?.cdp_http || null],
						["cdp_ws", c?.cdp_ws || null],
						["端口", c?.cdp_port ? String(c.cdp_port) : null],
					]}
				/>
				<p className="t-aux text-muted-foreground">未运行也能复制代码: 代码先调 start (已在跑会直接复用), 再接管.</p>
			</Section>
			<Section title="接管代码" right={code ? <Button size="xs" variant="outline" onClick={() => void copy(code, "代码")} data-testid="connect-copy"><Copy className="size-4" />复制</Button> : undefined}>
				<div className="flex flex-wrap gap-1" role="tablist">
					{SNIPPETS.map((s) => (
						<Button key={s.id} size="xs" variant={tab === s.id ? "primary" : "ghost"} role="tab" aria-selected={tab === s.id} onClick={() => setTab(s.id)} data-testid={"connect-tab-" + s.id}>
							{s.label}
						</Button>
					))}
				</div>
				{code ? (
					<pre className="max-h-72 overflow-auto rounded-md border border-border bg-muted/40 p-3 font-mono t-aux" data-connect-snippet={tab}>{code}</pre>
				) : (
					<EmptyState compact text={SNIPPETS.find((s) => s.id === tab)?.needsRun ? "启动后才有 CDP 端口" : "加载中"} hint="页面级 MCP 直接挂在这个浏览器的 CDP 上" />
				)}
			</Section>
		</div>
	);
}
