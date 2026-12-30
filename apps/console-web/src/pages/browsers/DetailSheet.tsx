/**
 * 环境详情抽屉: 右侧滑出, 约 520px 宽, 内容在抽屉内滚动. 非模态不带遮罩, 列表仍可滚可点, 点另一行直接换成那一行.
 * 顶部是常驻操作条 (启停 / 重启 / 窗口前置 / 复制 / 编辑 / 删除), 下面六页: 概览, 运维, 指纹, Cookies, 缓存, 账号包.
 * 运维页集中 opsApi 的六项: 进程退出检测, 重启, 窗口前置, 复制, 出口检测, 体检与修复, Cookie 注入.
 * 进程退出检测在抽屉层常驻 (看列表刷新的 env.runtime, 运维页打开时再加 5 秒状态轮询): 运行中变未运行即记一次退出,
 * 经本抽屉停止或重启的 30 秒内算主动, 其余算意外退出, 弹提示并让列表刷新.
 * 打开哪个环境由 BrowsersPage 决定 (hash 的 env=), 命令面板的 "打开环境" 也落在这里.
 * API 组 (lane=agent) 或 readonly 环境只读: 写按钮 disabled 带提示; 窗口前置与出口检测不改配置, 只读也可用.
 * 新能力全部走 lib/api-ops 的 opsApi, 出口检测走 lib/hooks 的 useExitChecks (全站共用结果), 不另起请求层.
 */
import { useEffect, type JSX } from "react";
import { Activity, AppWindow, Copy, Lock, Pencil, Play, RotateCw, Route, Square, Trash2 } from "lucide-react";
import {
	Badge,
	Button,
	Sheet,
	SheetContent,
	SheetDescription,
	SheetHeader,
	SheetTitle,
	Spinner,
	Tabs,
	TabsContent,
	TabsList,
	TabsTrigger,
	toast,
} from "../../ui";
import { type Env } from "../../lib/api";
import { type Seg } from "../../lib/chain";
import { type ExitChecks } from "../../lib/hooks";
import { CookiesTab, FingerprintTab } from "./DetailFp";
import { CacheTab, PackTab } from "./DetailOps";
import { ConnectTab } from "./DetailConnect";
import { RO_HINT, readOnly } from "./DetailParts";
import type { EnvAction } from "./EnvTable";
import { whereLabel } from "./EnvCells";
import { OverviewTab } from "./DetailOverview";
import { OpsTab, exitText, useEnvOps, useExitWatch, type OnRefused } from "./DetailOpsTab";
import { useRegionGate } from "./useRegionGate";

/** 抽屉顶部常驻操作条. 启停 / 编辑 / 删除交给页面的 useEnvActions (统一确认与行内状态), 其余直接调 opsApi. */
function ActionBar(props: {
	env: Env;
	ro: boolean;
	onAction: (a: EnvAction, env: Env) => void;
	onOpenEnv: (id: string) => void;
	onChanged: () => void;
	expect: (id: string) => void;
	onRefused: OnRefused;
}): JSX.Element {
	const { env, ro } = props;
	const running = !!env.runtime;
	const ops = useEnvOps(env, props.onChanged, props.onOpenEnv, props.expect, props.onRefused);
	const busy = ops.busy;
	const btn = (name: string, label: string, icon: JSX.Element, onClick: () => void, opts: { write?: boolean; disabled?: boolean } = {}): JSX.Element => (
		<span title={opts.write && ro ? RO_HINT : label}>
			<Button size="sm" variant="ghost" className="gap-1 px-2" disabled={(opts.write && ro) || opts.disabled || !!busy} onClick={onClick} data-detail-op={name}>
				{busy === name ? <Spinner /> : icon}
				<span className="hidden sm:inline">{label}</span>
			</Button>
		</span>
	);
	return (
		<div className="flex flex-wrap items-center gap-0.5 border-y border-border/60 px-2 py-1" data-detail-actions="">
			{running
				? btn("stop", "停止", <Square className="size-4" />, () => {
						props.expect(env.id);
						props.onAction("stop", env);
					}, { write: true })
				: btn("start", "启动", <Play className="size-4" />, () => props.onAction("start", env), { write: true })}
			{btn("restart", "重启", <RotateCw className="size-4" />, ops.restart, { write: true, disabled: !running })}
			{btn("focus", "前置窗口", <AppWindow className="size-4" />, ops.focus, { disabled: !running })}
			{btn("duplicate", "复制", <Copy className="size-4" />, ops.duplicate, { write: true })}
			{btn("edit", "编辑", <Pencil className="size-4" />, () => props.onAction("edit", env), { write: true })}
			<span className="ml-auto">{btn("delete", "删除", <Trash2 className="size-4" />, () => props.onAction("delete", env), { write: true })}</span>
		</div>
	);
}

const TABS = [
	{ id: "overview", label: "概览" },
	{ id: "ops", label: "运维" },
	{ id: "fp", label: "指纹" },
	{ id: "cookies", label: "Cookies" },
	{ id: "cache", label: "缓存" },
	{ id: "pack", label: "账号包" },
	{ id: "connect", label: "接入" },
] as const;

/** 右侧详情抽屉. env 为 null 时关闭; 只挂当前 Tab 的内容, 切走即停止该页轮询. */
export function DetailSheet(props: {
	env: Env | null;
	onClose: () => void;
	segs: Seg[];
	onChain: () => void;
	onAction: (a: EnvAction, env: Env) => void;
	onOpenEnv: (id: string) => void;
	onChanged: () => void;
	checks: ExitChecks;
}): JSX.Element {
	const env = props.env;
	const ro = env ? readOnly(env) : true;
	const onChanged = props.onChanged;
	const watch = useExitWatch((_id, name, expected) => {
		if (expected) return;
		toast.error("浏览器进程已退出: " + name);
		onChanged();
	});
	const { observe } = watch;
	const envId = env?.id;
	const envRunning = !!env?.runtime;
	const envName = env?.name ?? "";
	useEffect(() => {
		if (envId) observe(envId, envRunning, envName);
	}, [observe, envId, envRunning, envName]);
	const mark = env ? watch.at[env.id] : undefined;
	// 启动走页面的 useEnvActions (列表那份闸门); 重启在抽屉里直接调 opsApi, 被闸门拒绝时用这一份
	const region = useRegionGate((id) => (env && env.id === id ? env : undefined));
	return (
		<Sheet open={!!env} onOpenChange={(o) => (o ? undefined : props.onClose())} modal={false}>
			<SheetContent
				side="right"
				className="w-full gap-0 sm:w-[520px] sm:max-w-[520px]"
				onInteractOutside={(e) => e.preventDefault()}
				onOpenAutoFocus={(e) => e.preventDefault()}
				data-detail-sheet=""
			>
				<SheetHeader className="pb-2">
					<SheetTitle className="flex items-center gap-2 truncate font-mono">
						<span className={"size-2 shrink-0 rounded-full " + (env?.runtime ? "bg-success" : "bg-muted-foreground/40")} />
						<span className="truncate">{env?.name ?? ""}</span>
						{env?.pending_restart ? <Badge variant="warning" className="shrink-0">待重启</Badge> : null}
						{env && !env.runtime && mark && !mark.expected ? (
							<Badge variant="destructive" className="shrink-0" title={exitText(mark)}>
								<Activity className="size-3" />已退出
							</Badge>
						) : null}
					</SheetTitle>
					<SheetDescription className="flex items-center gap-2">
						{ro ? <Lock className="size-4" /> : null}
						{env ? (ro ? "API 组, " + RO_HINT + ", 本页只读" : "人类组, " + whereLabel(env)) : ""}
						{env ? (
							<Button size="xs" variant="ghost" className="ml-auto" onClick={props.onChain} data-open-chain="">
								<Route className="size-4" />链路
							</Button>
						) : null}
					</SheetDescription>
				</SheetHeader>
				{env ? <ActionBar env={env} ro={ro} onAction={props.onAction} onOpenEnv={props.onOpenEnv} onChanged={props.onChanged} expect={watch.expect} onRefused={region.open} /> : null}
				{env ? (
					<Tabs key={env.id} defaultValue="overview" className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 pb-6 pt-3">
						<TabsList className="self-start">
							{TABS.map((t) => (
								<TabsTrigger key={t.id} value={t.id} data-detail-tab={t.id}>
									{t.label}
								</TabsTrigger>
							))}
						</TabsList>
						<TabsContent value="overview"><OverviewTab env={env} segs={props.segs} onChain={props.onChain} checks={props.checks} /></TabsContent>
						<TabsContent value="ops">
							<OpsTab env={env} ro={ro} checks={props.checks} watch={watch} onChanged={props.onChanged} onOpenEnv={props.onOpenEnv} onRefused={region.open} />
						</TabsContent>
						<TabsContent value="fp"><FingerprintTab env={env} /></TabsContent>
						<TabsContent value="cookies"><CookiesTab env={env} /></TabsContent>
						<TabsContent value="cache"><CacheTab env={env} ro={ro} /></TabsContent>
						<TabsContent value="pack"><PackTab env={env} ro={ro} /></TabsContent>
						<TabsContent value="connect"><ConnectTab env={env} /></TabsContent>
					</Tabs>
				) : null}
				{region.dialog}
			</SheetContent>
		</Sheet>
	);
}
