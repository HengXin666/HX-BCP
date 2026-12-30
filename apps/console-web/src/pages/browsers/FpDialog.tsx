import { useEffect, useMemo, useState, type JSX } from "react";
import { Plus, Save } from "lucide-react";
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Spinner, Tabs, TabsContent, TabsList, TabsTrigger } from "../../ui";
import type { Env } from "../../lib/api";
import { BLANK_FORM, bodyOf, formOf, problems, type FpForm } from "../../lib/fp-form";
import { defaultKernel, envFamily, kernelPatch, type Kernel } from "../../lib/kernels";
import type { Egress } from "../../lib/consistency";
import type { ExitCheck } from "../../lib/api-write";
import { ConsistencyPanel } from "./ConsistencyPanel";
import { proxyLabel } from "./EnvCells";
import { AdvancedSection, BasicSection, DeviceSection, FingerprintSection, LeakConfirm } from "./FpSections";

/** 新建 (env 为空, 带初始文件夹) 或编辑一个人类组浏览器. */
export type FpTarget = { mode: "create"; folder: string } | { mode: "edit"; env: Env } | null;

const STEPS = [
	{ id: "basic", label: "基础" },
	{ id: "device", label: "内核与设备" },
	{ id: "fp", label: "指纹" },
	{ id: "adv", label: "高级" },
] as const;

/** 代理检测结果或环境上次的出口 -> 自洽引擎的 egress. */
function egressOf(r: ExitCheck | null, env: Env | null): Egress | null {
	if (r?.ok && r.country) return { ip: r.ip, country: r.country };
	if (env?.last_region?.country) return { ip: env.last_region.ip, country: env.last_region.country, timezone: env.last_region.timezone };
	return null;
}

/**
 * 新建与编辑共用的对话框: 四节 (基础, 内核与设备, 指纹, 高级) 随时可切, 任何一节都能直接创建, 不填的字段交给后端默认.
 * 只填名称 (甚至不填) 就能建; 代理粘贴即校验, 可当场检测出口. 下方常驻自洽面板, 编辑时实时提示矛盾并给一键修正与一键随机.
 * 四节都挂在 DOM 里 (forceMount), 切节不丢输入; Ctrl+Enter 提交. 提交交给调用方 (onSubmit 收到请求体).
 */
export function FpDialog(props: {
	target: FpTarget;
	folders: string[];
	kernels: Kernel[];
	busy: boolean;
	onClose: () => void;
	onSubmit: (target: NonNullable<FpTarget>, body: Record<string, unknown>) => void;
}): JSX.Element {
	const { target } = props;
	const before = useMemo(() => (target?.mode === "edit" ? formOf(target.env) : null), [target]);
	const fresh = (): FpForm => before ?? { ...BLANK_FORM, folder: target?.mode === "create" ? target.folder : "", kernel: defaultKernel(props.kernels) };
	const [form, setForm] = useState<FpForm>(fresh);
	const [step, setStep] = useState(0);
	const [exit, setExit] = useState<ExitCheck | null>(null);
	/** 自洽修正改到的 prefs (字体隔离, WebRTC 档位等), 表单里没有这些字段, 提交时并进 body.prefs (后端按键合并). */
	const [extraPrefs, setExtraPrefs] = useState<Record<string, unknown>>({});
	// 只在打开或换目标时重置; 内核列表会轮询, 不能因此冲掉输入
	// eslint-disable-next-line react-hooks/exhaustive-deps
	useEffect(() => (setForm(fresh()), setStep(0), setExit(null), setExtraPrefs({})), [target]);
	const env = target?.mode === "edit" ? target.env : null;
	const prefs = useMemo(() => ({ ...(env?.prefs ?? {}), ...extraPrefs }), [env, extraPrefs]);
	const egress = egressOf(exit, env);
	const kernel = kernelPatch(props.kernels.find((k) => k.id === form.kernel));

	const set = (patch: Partial<FpForm>): void => setForm((f) => ({ ...f, ...patch }));
	const issues = problems(form, before);
	const kernelOk = !form.kernel || props.kernels.some((k) => k.id === form.kernel && k.available);
	const formBody = bodyOf(form, before, props.kernels);
	const body = Object.keys(extraPrefs).length ? { ...formBody, prefs: { ...((formBody.prefs as Record<string, unknown> | undefined) ?? {}), ...extraPrefs } } : formBody;
	const empty = target?.mode === "edit" && Object.keys(body).length === 0;
	const canSubmit = !props.busy && issues.length === 0 && kernelOk && !empty;
	const lockFamily = target?.mode === "edit" ? envFamily(target.env, props.kernels) : undefined;
	const title = target?.mode === "edit" ? "编辑 " + target.env.name : "新建浏览器";

	return (
		<Dialog open={target !== null} onOpenChange={(open) => (open ? undefined : props.onClose())}>
			<DialogContent
				showCloseButton={false}
				className="sm:max-w-3xl"
				data-fp-dialog=""
				data-testid="fp-dialog"
				onKeyDown={(e) => {
					if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && canSubmit && target) props.onSubmit(target, body);
				}}
			>
				<DialogHeader>
					<DialogTitle>{title}</DialogTitle>
					<DialogDescription>{target?.mode === "edit" ? "只发改过的字段; 在跑的浏览器下次启动生效." : "只填名称就能创建, 其余留空由后端按内核与出口补齐. 填了代理点 检测出口, 时区语言会对着出口校验."}</DialogDescription>
				</DialogHeader>
				<Tabs value={STEPS[step].id} onValueChange={(v) => setStep(STEPS.findIndex((s) => s.id === v))}>
					<TabsList>
						{STEPS.map((s, i) => (
							<TabsTrigger key={s.id} value={s.id} data-testid={"fp-tab-" + s.id}>{i + 1 + " " + s.label}</TabsTrigger>
						))}
					</TabsList>
					<div className="mt-3 max-h-[46dvh] overflow-y-auto pr-1">
						<TabsContent forceMount value="basic" className="data-[state=inactive]:hidden data-[state=active]:animate-in data-[state=active]:fade-in-0 duration-150">
							<BasicSection form={form} set={set} folders={props.folders} onExit={setExit} keep={env?.proxy?.host ? proxyLabel(env) : undefined} />
						</TabsContent>
						<TabsContent forceMount value="device" className="data-[state=inactive]:hidden data-[state=active]:animate-in data-[state=active]:fade-in-0 duration-150">
							<DeviceSection form={form} set={set} kernels={props.kernels} lockFamily={lockFamily} />
						</TabsContent>
						<TabsContent forceMount value="fp" className="data-[state=inactive]:hidden data-[state=active]:animate-in data-[state=active]:fade-in-0 duration-150">
							<FingerprintSection form={form} set={set} />
						</TabsContent>
						<TabsContent forceMount value="adv" className="data-[state=inactive]:hidden data-[state=active]:animate-in data-[state=active]:fade-in-0 duration-150">
							<AdvancedSection form={form} set={set} before={before} />
						</TabsContent>
					</div>
				</Tabs>
				<ConsistencyPanel form={form} set={set} prefs={prefs} setPrefs={(p) => setExtraPrefs((x) => ({ ...x, ...p }))} kernel={kernel} egress={egress} />
				<LeakConfirm form={form} set={set} before={before} />
				{issues.length ? <p className="t-aux text-destructive" role="alert">{issues.join("; ")}</p> : null}
				<DialogFooter className="flex-row items-center sm:justify-between">
					<span className="t-aux text-muted-foreground">{empty ? "还没有改动" : "Ctrl+Enter 提交"}</span>
					<span className="flex gap-2">
						<Button variant="ghost" onClick={props.onClose} data-testid="fp-cancel">取消</Button>
						<Button variant="primary" disabled={!canSubmit} onClick={() => (target ? props.onSubmit(target, body) : undefined)} data-fp-submit="" data-testid="fp-submit">
							{props.busy ? <Spinner className="size-4" /> : target?.mode === "edit" ? <Save className="size-4" /> : <Plus className="size-4" />}
							{target?.mode === "edit" ? "保存" : "创建"}
						</Button>
					</span>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
