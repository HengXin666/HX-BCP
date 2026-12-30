/** 详情 · 运维: 进程与窗口 (退出检测, 重启, 前置, 复制), 体检与修复, Cookie 注入; 以及操作条共用的 useEnvOps. 从 DetailSheet 拆出. */
import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from "react";
import { AppWindow, Copy, RotateCw, Stethoscope, Upload } from "lucide-react";
import {
	Badge,
	Button,
	Checkbox,
	Spinner,
	Textarea,
	toast,
} from "../../ui";
import { envStatus, type Env, type Result } from "../../lib/api";
import { opsApi, type DoctorCheck, type DoctorReport } from "../../lib/api-ops";
import { usePoll, type ExitChecks } from "../../lib/hooks";
import { KV } from "./ChainParts";
import { RO_HINT, Section, WriteButton } from "./DetailParts";
import { ExitSection, rtv } from "./DetailOverview";

const CHECK_TONE: Record<string, "success" | "warning" | "destructive" | "secondary"> = {
	ok: "success",
	pass: "success",
	green: "success",
	warn: "warning",
	warning: "warning",
	yellow: "warning",
	fail: "destructive",
	error: "destructive",
	red: "destructive",
};

/**
 * 体检: 按需跑 (要测网络, 不轮询). 列出每一项的状态, 值与说明; 可修复的项能勾选后一键修复,
 * 修完自动复检并通知列表刷新. 只读环境可以体检, 不能修复.
 */
function DoctorTab(props: { env: Env; ro: boolean; onChanged: () => void }): JSX.Element {
	const id = props.env.id;
	const [report, setReport] = useState<Result<DoctorReport> | null>(null);
	const [running, setRunning] = useState(false);
	const [fixing, setFixing] = useState(false);
	const [picked, setPicked] = useState<Set<string>>(new Set());

	const run = async (): Promise<void> => {
		setRunning(true);
		const r = await opsApi.doctor(id);
		setRunning(false);
		setReport(r);
		setPicked(new Set(r.ok ? (r.data?.checks ?? []).filter((c) => c.fixable && !isOk(c)).map((c) => c.id) : []));
	};
	const fix = async (): Promise<void> => {
		setFixing(true);
		const r = await opsApi.fix(id, [...picked]);
		setFixing(false);
		if (!r.ok) return void toast.error("修复失败: " + r.error);
		toast.success("已修复 " + picked.size + " 项, 正在复检");
		props.onChanged();
		await run();
	};

	const checks: DoctorCheck[] = report?.ok ? report.data?.checks ?? [] : [];
	const bad = checks.filter((c) => !isOk(c)).length;
	const toggle = (cid: string, v: boolean): void =>
		setPicked((p) => {
			const n = new Set(p);
			v ? n.add(cid) : n.delete(cid);
			return n;
		});

	return (
		<div className="flex flex-col gap-3">
			<Section
				title="体检"
				right={
					<>
						{report?.ok ? <Badge variant={bad ? "warning" : "success"}>{bad ? bad + " 项异常" : "全部通过"}</Badge> : null}
						<Button data-testid="doctor-run" size="sm" variant="outline" disabled={running} onClick={() => void run()} data-doctor-run="">
							{running ? <Spinner /> : <Stethoscope className="size-4" />}
							{report ? "重新体检" : "开始体检"}
						</Button>
					</>
				}
			>
				{!report ? (
					<p className="t-aux text-muted-foreground">检查代理, 出口与时区/语言对齐, 指纹一致性等, 需要访问网络, 约十几秒.</p>
				) : !report.ok ? (
					<p className="t-aux text-destructive">体检失败: {report.error}</p>
				) : (
					<ul className="flex flex-col divide-y divide-border/60" data-doctor-list="">
						{checks.map((c) => (
							<li key={c.id} className="flex items-start gap-2 py-2" data-doctor-check={c.id}>
								<span className="flex h-5 w-4 items-center">
									{c.fixable && !isOk(c) ? <Checkbox checked={picked.has(c.id)} disabled={props.ro} onCheckedChange={(v) => toggle(c.id, v === true)} aria-label={"修复 " + c.id} /> : null}
								</span>
								<div className="flex min-w-0 flex-1 flex-col gap-0.5">
									<div className="flex items-center gap-2">
										<span className="font-mono t-aux">{c.id}</span>
										<Badge variant={CHECK_TONE[c.status] ?? "secondary"} className="ml-auto shrink-0">{c.status}</Badge>
									</div>
									{c.value ? <span className="truncate" title={c.value}>{c.value}</span> : null}
									{c.detail ? <span className="t-aux text-muted-foreground">{c.detail}</span> : null}
								</div>
							</li>
						))}
					</ul>
				)}
				{report?.ok && checks.some((c) => c.fixable && !isOk(c)) ? (
					<div className="flex items-center justify-end gap-2 border-t border-border/60 pt-2">
						<span className="t-aux text-muted-foreground">修复会改写配置, 运行中的环境重启后生效</span>
						<WriteButton testId="doctor-fix" ro={props.ro} busy={fixing || picked.size === 0} onClick={() => void fix()}>
							{fixing ? <Spinner /> : null}修复选中 {picked.size || ""}
						</WriteButton>
					</div>
				) : null}
			</Section>
		</div>
	);
}

function isOk(c: DoctorCheck): boolean {
	return CHECK_TONE[c.status] === "success";
}

/** 从粘贴或文件读 cookie: 接受数组, {cookies: [...]}, 或浏览器扩展导出的同形 JSON. */
function parseCookies(text: string): unknown[] | string {
	try {
		const v: unknown = JSON.parse(text);
		const list = Array.isArray(v) ? v : v && typeof v === "object" && Array.isArray((v as { cookies?: unknown }).cookies) ? (v as { cookies: unknown[] }).cookies : null;
		if (!list) return "需要 cookie 数组, 或带 cookies 字段的对象";
		if (!list.length) return "列表是空的";
		return list;
	} catch (e) {
		return "不是合法 JSON: " + (e instanceof Error ? e.message : String(e));
	}
}

/** Cookie 注入: 粘贴 JSON 或选文件, 注入到在跑的浏览器. 只读环境不可注入. */
function InjectCookies(props: { env: Env; ro: boolean; onChanged: () => void }): JSX.Element {
	const [text, setText] = useState("");
	const [busy, setBusy] = useState(false);
	const running = !!props.env.runtime;
	const parsed = text.trim() ? parseCookies(text) : null;
	const err = typeof parsed === "string" ? parsed : "";
	const onFile = (f: File | undefined): void => void f?.text().then(setText);
	const go = async (): Promise<void> => {
		if (!Array.isArray(parsed)) return;
		setBusy(true);
		const r = await opsApi.injectCookies(props.env.id, parsed);
		setBusy(false);
		if (!r.ok) return void toast.error("注入失败: " + r.error);
		toast.success("已注入 " + (r.data?.injected ?? parsed.length) + " 条 cookie");
		setText("");
		props.onChanged();
	};
	return (
		<Section
			title="注入 Cookie"
			right={
				<label className={"inline-flex cursor-pointer items-center gap-1 t-aux text-muted-foreground hover:text-foreground" + (props.ro ? " pointer-events-none opacity-50" : "")}>
					<Upload className="size-4" />选文件
					<input type="file" accept=".json,application/json" className="hidden" disabled={props.ro} onChange={(e) => onFile(e.target.files?.[0])} />
				</label>
			}
		>
			<Textarea
				rows={5}
				className="font-mono t-aux"
				placeholder={'[{"name":"sid","value":"…","domain":".example.com","path":"/"}]'}
				value={text}
				disabled={props.ro}
				onChange={(e) => setText(e.target.value)}
				data-cookie-inject=""
			/>
			<div className="flex items-center gap-2">
				<span className={"t-aux " + (err ? "text-destructive" : "text-muted-foreground")}>
					{err || (Array.isArray(parsed) ? parsed.length + " 条待注入" : running ? "粘贴 JSON 或选文件" : "环境未运行, 注入需要先启动")}
				</span>
				<span className="ml-auto">
					<WriteButton testId="cookies-inject" ro={props.ro} busy={busy || !Array.isArray(parsed) || !running} onClick={() => void go()} variant="default">
						{busy ? <Spinner /> : null}注入
					</WriteButton>
				</span>
			</div>
		</Section>
	);
}

/** 进程退出记录: 每个环境最近一次从运行中变为未运行的时间, expected 表示是经本抽屉停止或重启引起的. */
export type ExitMark = { ms: number; expected: boolean };
export type ExitWatch = {
	at: Record<string, ExitMark>;
	observe: (id: string, running: boolean, name: string) => void;
	expect: (id: string) => void;
};

/** 进程退出检测: observe 喂当前运行态 (同一环境前后两次比较, 换环境只记基线), expect 标记接下来 30 秒内的退出是主动的. */
export function useExitWatch(onExit: (id: string, name: string, expected: boolean) => void): ExitWatch {
	const prev = useRef<{ id: string; running: boolean } | null>(null);
	const expected = useRef(new Map<string, number>());
	const cb = useRef(onExit);
	cb.current = onExit;
	const [at, setAt] = useState<Record<string, ExitMark>>({});
	const observe = useCallback((id: string, running: boolean, name: string): void => {
		const p = prev.current;
		prev.current = { id, running };
		if (!p || p.id !== id || !p.running || running) return;
		const exp = (expected.current.get(id) ?? 0) > Date.now();
		expected.current.delete(id);
		setAt((a) => ({ ...a, [id]: { ms: Date.now(), expected: exp } }));
		cb.current(id, name, exp);
	}, []);
	const expect = useCallback((id: string): void => void expected.current.set(id, Date.now() + 30_000), []);
	return useMemo(() => ({ at, observe, expect }), [at, observe, expect]);
}

/** 重启 / 前置窗口 / 复制: 操作条与运维页共用, 各自持有 busy. 复制成功后打开新环境. */
/** 重启被出口地区闸门拒绝时交给它 (详情抽屉的 useRegionGate.open); 接下返回 true, 不再弹红色报错. */
export type OnRefused = (failed: { id: string; error: string }[], retry: (env: Env) => Promise<void>) => boolean;

export function useEnvOps(env: Env, onChanged: () => void, onOpenEnv: (id: string) => void, expect: (id: string) => void, onRefused?: OnRefused) {
	const [busy, setBusy] = useState("");
	const op = async <T,>(name: string, call: () => Promise<Result<T>>, ok: (d: T) => string, retry?: (e: Env) => Promise<void>): Promise<T | undefined> => {
		setBusy(name);
		const r = await call();
		setBusy("");
		if (!r.ok) {
			if (retry && onRefused?.([{ id: env.id, error: r.error }], retry)) return undefined;
			return void toast.error(r.error);
		}
		toast.success(ok(r.data));
		onChanged();
		return r.data;
	};
	return {
		busy,
		restart: (): void => {
			expect(env.id);
			const again = async (e: Env): Promise<void> => void (await op("restart", () => opsApi.restart(e.id), () => "已重启 " + e.name));
			void op("restart", () => opsApi.restart(env.id), () => "已重启 " + env.name, again);
		},
		focus: (): void => void op("focus", () => opsApi.focus(env.id), (d) => (d?.visible_to_user === false ? "已前置, 但窗口当前对你不可见" : "窗口已前置")),
		duplicate: (): void =>
			void op("duplicate", () => opsApi.duplicate(env.id), (d) => "已复制为 " + (d?.name ?? "新环境")).then((d) => {
				if (d?.id) onOpenEnv(d.id);
			}),
	};
}

export function exitText(m: ExitMark | undefined): string {
	if (!m) return "本次打开后未检测到退出";
	return new Date(m.ms).toLocaleTimeString("zh-CN", { hour12: false }) + (m.expected ? ", 主动停止或重启" : ", 意外退出");
}

/**
 * 运维: 进程与窗口 (运行态 5 秒轮询 + 退出记录, 重启 / 前置 / 复制), 出口检测, 体检与修复, Cookie 注入.
 * 只读环境: 前置窗口, 出口检测, 体检可用; 重启, 复制, 修复, 注入禁用.
 */
export function OpsTab(props: {
	env: Env;
	ro: boolean;
	checks: ExitChecks;
	watch: ExitWatch;
	onChanged: () => void;
	onOpenEnv: (id: string) => void;
	onRefused?: OnRefused;
}): JSX.Element {
	const id = props.env.id;
	const live = usePoll(useCallback((s: AbortSignal) => envStatus(id, s), [id]));
	const env = live.result?.ok ? live.result.data : props.env;
	const running = !!env.runtime;
	const { observe, expect } = props.watch;
	useEffect(() => observe(env.id, running, env.name), [observe, env.id, running, env.name]);
	const ops = useEnvOps(env, props.onChanged, props.onOpenEnv, expect, props.onRefused);
	const mark = props.watch.at[id];
	const b = (name: string, label: string, icon: JSX.Element, onClick: () => void, disabled: boolean): JSX.Element => (
		<Button size="xs" variant="outline" disabled={disabled || !!ops.busy} onClick={onClick} data-ops={name} title={label}>
			{ops.busy === name ? <Spinner /> : icon}
			{label}
		</Button>
	);
	return (
		<div className="flex flex-col gap-3">
			<Section
				title="进程与窗口"
				right={
					<Badge variant={running ? "success" : mark && !mark.expected ? "destructive" : "secondary"}>
						{running ? "运行中" : mark && !mark.expected ? "已退出" : "未运行"}
					</Badge>
				}
			>
				<KV
					rows={[
						["状态接口", live.result && !live.result.ok ? "不可达: " + live.result.error : running ? "运行中" : "未运行"],
						["PID", running ? rtv(env, "pid") : null],
						["窗口", running ? (env.visible ? env.window_title || "可见 (无标题)" : env.visible_reason || "不可见") : null],
						["最近退出", exitText(mark)],
					]}
				/>
				<div className="flex flex-wrap items-center gap-2 pt-1">
					<span title={props.ro ? RO_HINT : running ? "重启浏览器进程" : "环境未运行"}>
						{b("restart", "重启", <RotateCw className="size-4" />, ops.restart, props.ro || !running)}
					</span>
					<span title={running ? "把浏览器窗口拉到最前" : "环境未运行"}>
						{b("focus", "前置窗口", <AppWindow className="size-4" />, ops.focus, !running)}
					</span>
					<span title={props.ro ? RO_HINT : "复制为新环境并打开"}>
						{b("duplicate", "复制", <Copy className="size-4" />, ops.duplicate, props.ro)}
					</span>
				</div>
			</Section>
			<ExitSection env={env} checks={props.checks} />
			<DoctorTab env={env} ro={props.ro} onChanged={props.onChanged} />
			<InjectCookies env={env} ro={props.ro} onChanged={props.onChanged} />
		</div>
	);
}
