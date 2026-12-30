/**
 * 代理输入: 粘贴链接即时校验, 或从代理库挑一条 (库里的凭据直接带上); 检测出口 走 POST /proxies/check,
 * 结果 (出口 IP, 国家, 延迟) 交给调用方, 新建对话框用它对齐时区与语言. 新建对话框与行内换代理共用.
 */
import { useMemo, useState, type JSX } from "react";
import { CircleCheck, CircleX, Radar } from "lucide-react";
import { Badge, Button, Input, SelectField, Spinner } from "../../ui";
import { checkExit, type ExitCheck } from "../../lib/api-write";
import { proxyApi, type ProxyItem } from "../../lib/api-res";
import { proxyLinkOk } from "../../lib/fp-form";
import { usePoll } from "../../lib/hooks";
import { parseProxyLine } from "../../lib/proxy-parse";

const PICK = "__pick__";

/** 代理库条目转链接, 凭据做 URL 编码. */
export function linkOf(p: ProxyItem): string {
	const cred = p.username ? encodeURIComponent(p.username) + (p.password ? ":" + encodeURIComponent(p.password) : "") + "@" : "";
	return (p.type || "http") + "://" + cred + p.host + ":" + p.port;
}

export function ExitBadge({ r }: { r: ExitCheck }): JSX.Element {
	if (!r.ok) return <Badge variant="destructive" data-testid="exit-result" data-ok="false"><CircleX className="size-3" />{r.error || "不通"}</Badge>;
	return (
		<Badge variant="success" data-testid="exit-result" data-ok="true" title={[r.ip, r.city, r.isp].filter(Boolean).join(" · ")}>
			<CircleCheck className="size-3" />
			{[r.country, r.ip, r.latency_ms ? r.latency_ms + "ms" : ""].filter(Boolean).join(" · ")}
		</Badge>
	);
}

export function ProxyField(props: { value: string; onChange: (link: string) => void; onExit?: (r: ExitCheck | null) => void; autoFocus?: boolean; idPrefix?: string; keep?: string }): JSX.Element {
	const lib = usePoll(proxyApi.list, 30000);
	const items = lib.result?.ok ? lib.result.data : [];
	const [checking, setChecking] = useState(false);
	const [exit, setExit] = useState<ExitCheck | null>(null);
	const valid = proxyLinkOk(props.value);
	const parsed = useMemo(() => parseProxyLine(props.value), [props.value]);
	const tid = (s: string): string => (props.idPrefix ?? "proxy") + "-" + s;

	const set = (link: string): void => {
		props.onChange(link);
		setExit(null);
		props.onExit?.(null);
	};
	const probe = async (): Promise<void> => {
		if (!parsed) return;
		setChecking(true);
		const r = await checkExit(parsed);
		setChecking(false);
		const out: ExitCheck = r.ok ? r.data : { ok: false, error: r.error };
		setExit(out);
		props.onExit?.(out);
	};

	return (
		<div className="flex min-w-0 flex-col gap-2">
			<div className="flex min-w-0 gap-2">
				<Input
					className="min-w-0 flex-1 font-mono"
					value={props.value}
					onChange={(e) => set(e.target.value)}
					placeholder={props.keep ? "粘贴新链接换代理, 留空不改" : "留空 = 直连; socks5://user:pass@host:port"}
					aria-label="代理链接"
					aria-invalid={!valid || undefined}
					autoFocus={props.autoFocus}
					data-testid={tid("link")}
				/>
				{items.length ? (
					<span className="w-32 shrink-0">
						<SelectField
							value={PICK}
							onChange={(v) => {
								const hit = items.find((p) => p.id === v);
								if (hit) set(linkOf(hit));
							}}
							options={[{ value: PICK, label: "从代理库选" }, ...items.map((p) => ({ value: p.id, label: (p.label || p.host) + (p.country ? " · " + p.country : "") }))]}
							aria-label="从代理库选"
							data-testid={tid("library")}
						/>
					</span>
				) : null}
				<Button type="button" variant="outline" size="sm" className="h-9 shrink-0" disabled={!parsed || checking} onClick={() => void probe()} data-testid={tid("check")} aria-label="检测出口">
					{checking ? <Spinner className="size-4" /> : <Radar className="size-4" />}检测出口
				</Button>
			</div>
			<div className="flex min-h-5 items-center gap-2 t-aux text-muted-foreground" aria-live="polite">
				{!valid ? <span className="text-destructive" data-testid={tid("error")}>认不出这个链接: 写成 socks5://user:pass@host:port, 或 host:port:user:pass</span> : null}
				{valid && parsed ? <span>{parsed.type + "://" + parsed.host + ":" + parsed.port + (parsed.username ? " · 带凭据" : "")}</span> : null}
				{valid && !props.value.trim() ? <span>{props.keep ? "留空 = 保持现在的代理 " + props.keep : "直连: 不经代理, 出口就是本机网络"}</span> : null}
				{exit ? <ExitBadge r={exit} /> : null}
			</div>
		</div>
	);
}
