/** 详情 · 概览: 链路, 出口检测, 登录态, 运行时. 从 DetailSheet 拆出. */
import { useCallback, type JSX } from "react";
import { Route, Wifi } from "lucide-react";
import { Badge, Button, Spinner } from "../../ui";
import { envStatus, type Env } from "../../lib/api";
import { STATE_TEXT, upstreamKey, type Seg } from "../../lib/chain";
import { usePoll, type ExitChecks } from "../../lib/hooks";
import { loggedIn, useLogin, type EnvLogin } from "../../lib/login";
import { KV } from "./ChainParts";
import { Section, ts } from "./DetailParts";
import { proxyLabel, whereLabel } from "./EnvCells";

export function rtv(env: Env, k: string): string | number | null {
	const v = env.runtime?.[k];
	return typeof v === "string" || typeof v === "number" ? (v === "" || v === 0 ? null : v) : null;
}

const LOGIN_TEXT: Record<string, string> = { ok: "已登录", expired: "已过期", empty: "无会话" };

/** 登录态逐站一行: 站点 -> 状态 (带账号身份); 接口没返回或这个环境没有记录写 "未上报, 环境未运行"; 最后一行写数据来源. */
function loginRows(login: EnvLogin | null | undefined, running: boolean): [string, string | null][] {
	const plats = Object.entries(login?.platforms ?? {}).sort(([, a], [, b]) => (a.state === "ok" ? 0 : 1) - (b.state === "ok" ? 0 : 1));
	if (!login || !plats.length) return [["站点", login === null ? "未上报, 接口未返回" : running ? "未检出登录会话" : "未上报, 环境未运行"]];
	return [
		...plats.map(([k, v]) => [k, (LOGIN_TEXT[v.state] ?? v.state) + (v.identity ? " (" + v.identity + ")" : "")] as [string, string]),
		["来源", login.running ? "运行中, CDP 实测" : "离线, 读 cookie 库"],
	];
}

/** 概览: 链路四段摘要 (点按钮开链路抽屉) + 出口检测 + 登录态 + 运行时 (GET /status, 5 秒轮询) + 环境基础字段. */
export function OverviewTab(props: { env: Env; segs: Seg[]; onChain: () => void; checks: ExitChecks }): JSX.Element {
	const id = props.env.id;
	const live = usePoll(useCallback((s: AbortSignal) => envStatus(id, s), [id]));
	const env = live.result?.ok ? live.result.data : props.env;
	const running = !!env.runtime;
	const fp = env.fingerprint ?? {};
	const login = useLogin(id);
	const sites = loggedIn(login);
	return (
		<div className="flex flex-col gap-3">
			<Section title="链路" right={<Button size="xs" variant="outline" onClick={props.onChain} data-open-chain=""><Route className="size-4" />链路详情</Button>}>
				<KV rows={props.segs.map((s) => [s.name, STATE_TEXT[s.state] + ": " + s.value] as [string, string])} />
			</Section>
			<ExitSection env={env} checks={props.checks} />
			<Section title="登录态" right={<Badge variant={sites.length ? "success" : "secondary"} data-login-count={login ? sites.length : ""}>{login ? sites.length + " 个已登录" : "未上报"}</Badge>}>
				<KV rows={loginRows(login, running)} />
			</Section>
			<Section title="运行时" right={<Badge variant={running ? "success" : "secondary"}>{running ? "运行中" : "未运行"}</Badge>}>
				<KV
					rows={[
						["状态接口", live.result && !live.result.ok ? "不可达: " + live.result.error : running ? "运行中" : "未运行"],
						["PID", rtv(env, "pid")],
						["调试口", rtv(env, "debug_port")],
						["实际内核", rtv(env, "kernel")],
						["配置内核", fp.kernel || fp.browser || null],
						["窗口", running ? (env.visible ? env.window_title || "可见 (无标题)" : env.visible_reason || null) : null],
						["显示", rtv(env, "display_source")],
						["隔离", rtv(env, "isolation")],
						["启动于", ts(Number(rtv(env, "started_at") ?? 0))],
						["待重启", running ? (env.pending_restart ? "是, 配置已改" : "否") : null],
					]}
				/>
			</Section>
			<Section title="基础">
				<KV
					rows={[
						["ID", env.id],
						["通道", env.lane === "agent" ? "API 组" + (env.project ? " / " + env.project : "") : "人类组"],
						["创建时间", ts(env.created_at)],
						["打开次数", env.open_count ?? null],
						["最近打开", ts(env.last_open_at)],
						["位置", whereLabel(env)],
						["代理", proxyLabel(env)],
						["出口对齐", env.last_region?.ip ? env.last_region.ip + " " + (env.last_region.country ?? "") : null],
						["标签", (env.tags ?? []).join(", ") || null],
						["备注", env.notes || null],
					]}
				/>
			</Section>
		</div>
	);
}

/** 出口检测: 读全站共用的结果, 按钮重测这个环境的上游. 直连环境没有上游可测. */
export function ExitSection(props: { env: Env; checks: ExitChecks }): JSX.Element {
	const key = upstreamKey(props.env.proxy);
	const r = key ? props.checks.results[key] : undefined;
	const testing = key ? props.checks.pending.has(key) : false;
	const badge = !key ? <Badge variant="secondary">直连</Badge> : testing ? <Badge variant="secondary">检测中</Badge> : !r ? <Badge variant="outline">未检测</Badge> : r.ok ? <Badge variant="success">通</Badge> : <Badge variant="destructive">不通</Badge>;
	const run = (): void => void props.checks.run([{ key, proxy: props.env.proxy ?? null }]);
	return (
		<Section
			title="出口检测"
			right={
				<>
					{badge}
					<Button data-testid="exit-check" size="xs" variant="outline" disabled={!key || testing} onClick={run} data-exit-check="">
						{testing ? <Spinner /> : <Wifi className="size-4" />}重测
					</Button>
				</>
			}
		>
			<KV
				rows={
					!key
						? [["上游", "未挂上游 (直连或系统代理), 无需检测"]]
						: [
								["上游", proxyLabel(props.env)],
								["出口 IP", r?.ip ?? null],
								["地区", r ? [r.country, r.region, r.city].filter(Boolean).join(" / ") || null : null],
								["运营商", r ? [r.isp, r.asn].filter(Boolean).join(" ") || null : null],
								["延迟", r?.latency_ms != null ? r.latency_ms + " ms" : null],
								["错误", r && !r.ok ? r.error || "不通" : null],
							]
				}
			/>
		</Section>
	);
}
