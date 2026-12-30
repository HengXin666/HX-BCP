/**
 * 指纹自洽面板: 表单一变 (防抖 400ms) 就按 consistency-api 校验, 列出矛盾 / 少见 / 提示, 每条能修的给 修正,
 * 整体给 一键修正 (fix) 与 随机生成 (generate, 按出口对齐时区语言). 出口来自代理检测结果, 没测过时地区规则只给提示.
 */
import { useEffect, useMemo, useRef, useState, type JSX } from "react";
import { CircleAlert, CircleCheck, Dices, Info, Wand2 } from "lucide-react";
import { Badge, Button, Spinner, toast } from "../../ui";
import { SEVERITY_TEXT, consistencyApi, fixable, formFromProfile, patchForm, patchPrefs, prefsApplied, profileOf, type CheckResult, type Egress, type Issue, type Severity } from "../../lib/consistency";
import type { FpForm } from "../../lib/fp-form";

const TONE: Record<Severity, "destructive" | "warning" | "secondary"> = { error: "destructive", warn: "warning", info: "secondary" };
const ICON: Record<Severity, JSX.Element> = { error: <CircleAlert className="size-4 text-destructive" />, warn: <CircleAlert className="size-4 text-warning" />, info: <Info className="size-4 text-muted-foreground" /> };
const DEBOUNCE = 400;

function show(v: unknown): string {
	return v === null || v === undefined || v === "" ? "空" : String(v);
}

function IssueRow(props: { i: Issue; onFix: (i: Issue) => void }): JSX.Element {
	const { i } = props;
	return (
		<li className="flex items-start gap-2 py-1.5 animate-in fade-in-0 duration-200" data-testid={"consistency-issue-" + i.rule} data-severity={i.severity}>
			<span className="mt-0.5 shrink-0">{ICON[i.severity]}</span>
			<span className="flex min-w-0 flex-1 flex-col">
				<span className="t-body">{i.message}</span>
				{i.suggest !== null && i.suggest !== undefined ? <span className="t-aux text-muted-foreground">{i.field + ": " + show(i.actual) + " → " + show(i.suggest)}</span> : null}
			</span>
			<Badge variant={TONE[i.severity]} className="shrink-0">{SEVERITY_TEXT[i.severity]}</Badge>
			{fixable(i) ? (
				<Button size="xs" variant="outline" className="shrink-0" onClick={() => props.onFix(i)} data-testid={"consistency-fix-" + i.rule} aria-label={"修正 " + i.field}>
					修正
				</Button>
			) : null}
		</li>
	);
}

export function ConsistencyPanel(props: {
	form: FpForm;
	set: (p: Partial<FpForm>) => void;
	prefs: Record<string, unknown>;
	setPrefs: (p: Record<string, unknown>) => void;
	kernel: { kernel: string; browser: string } | null;
	egress: Egress | null;
}): JSX.Element {
	const profile = useMemo(() => profileOf(props.form, props.kernel, props.prefs), [props.form, props.kernel, props.prefs]);
	const apply = (patch: Record<string, unknown>): void => {
		const f = patchForm(patch);
		const p = patchPrefs(patch);
		if (Object.keys(f).length) props.set(f);
		if (Object.keys(p).length) props.setPrefs(p);
	};
	const key = JSON.stringify([profile, props.egress]);
	const [res, setRes] = useState<CheckResult | null>(null);
	const [demo, setDemo] = useState(false);
	const [err, setErr] = useState("");
	const [busy, setBusy] = useState<"" | "check" | "fix" | "gen">("check");
	const seq = useRef(0);

	useEffect(() => {
		const n = ++seq.current;
		setBusy((b) => b || "check");
		const t = setTimeout(() => {
			void consistencyApi.check(profile, { egress: props.egress }).then((r) => {
				if (n !== seq.current) return;
				setBusy("");
				if (!r.ok) return setErr(r.error);
				setErr("");
				setRes(r.data);
				setDemo(r.demo);
			});
		}, DEBOUNCE);
		return () => clearTimeout(t);
		// key 覆盖 profile 与 egress 的内容变化, 引用变化不重查
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [key]);

	const fixAll = async (): Promise<void> => {
		setBusy("fix");
		const r = await consistencyApi.fix(profile, { egress: props.egress });
		setBusy("");
		if (!r.ok) return void toast.error("一键修正失败: " + r.error);
		props.set(formFromProfile(r.data.profile));
		const p = prefsApplied(r.data.applied);
		if (Object.keys(p).length) props.setPrefs(p);
		toast.success(r.data.applied.length ? "已修正 " + r.data.applied.length + " 处" + (r.data.remaining.some((i) => i.severity !== "info") ? ", 剩下的需要人工处理" : "") : "没有可自动修正的项");
	};

	const generate = async (): Promise<void> => {
		setBusy("gen");
		const r = await consistencyApi.generate({ os: props.form.os || undefined, egress: props.egress });
		setBusy("");
		if (!r.ok) return void toast.error("随机生成失败: " + r.error);
		props.set(formFromProfile(r.data.profile));
		toast.success("已按真机 " + (r.data.device || "样例") + " 生成一组自洽的指纹" + (props.egress?.country ? ", 时区语言对齐出口 " + props.egress.country : ""));
	};

	const issues = res?.issues ?? [];
	const loud = issues.filter((i) => i.severity !== "info");
	const canFix = issues.some(fixable);
	const status = !res ? "检查中" : res.counts.error ? res.counts.error + " 处矛盾" : res.counts.warn ? res.counts.warn + " 处少见" : "自洽";

	return (
		<section className="flex flex-col gap-2 rounded-lg border border-border bg-muted/30 p-3" data-testid="consistency-panel" data-status={!res ? "pending" : res.counts.error ? "error" : res.counts.warn ? "warn" : "ok"} aria-label="指纹自洽">
			<div className="flex flex-wrap items-center gap-2">
				{busy === "check" ? <Spinner className="size-4" /> : res && !res.counts.error && !res.counts.warn ? <CircleCheck className="size-4 text-success" /> : <CircleAlert className={"size-4 " + (res?.counts.error ? "text-destructive" : "text-warning")} />}
				<span className="t-card" aria-live="polite" data-testid="consistency-status">{"指纹自洽: " + status}</span>
				{res?.device ? <Badge variant="outline" title="硬件字段整组对上的真机">{res.device}</Badge> : null}
				{demo ? <Badge variant="secondary" title="后端自洽接口未上线, 这是前端演示规则">演示数据</Badge> : null}
				<span className="ml-auto flex gap-2">
					<Button size="sm" variant="outline" onClick={() => void generate()} disabled={busy === "gen"} data-testid="consistency-generate" aria-label="随机生成一组自洽指纹">
						{busy === "gen" ? <Spinner className="size-4" /> : <Dices className="size-4" />}一键随机
					</Button>
					<Button size="sm" variant={loud.length ? "default" : "outline"} onClick={() => void fixAll()} disabled={!canFix || busy === "fix"} data-testid="consistency-fix-all" aria-label="一键修正全部">
						{busy === "fix" ? <Spinner className="size-4" /> : <Wand2 className="size-4" />}一键修正
					</Button>
				</span>
			</div>
			{err ? <p className="t-aux text-destructive" role="alert">{"自洽检查失败: " + err}</p> : null}
			{issues.length ? (
				<ul className="flex flex-col divide-y divide-border/60">
					{issues.map((i) => <IssueRow key={i.rule + i.field} i={i} onFix={(x) => apply(x.patch)} />)}
				</ul>
			) : res ? (
				<p className="t-aux text-muted-foreground">UA, 平台, 屏幕, 硬件, 语言时区与出口互相对得上</p>
			) : null}
		</section>
	);
}
