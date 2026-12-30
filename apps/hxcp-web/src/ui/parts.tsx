/**
 * 控制台的常用组合: 全部由 @hx/ui 2 的组件拼成, 不自带颜色与动效, 只把各页反复出现的写法收成一个名字.
 * 状态点, 空态, 数字卡, 带标签的输入与下拉, 子页签, 命令式确认.
 */
import type * as React from "react";
import type { JSX, KeyboardEvent, ReactNode } from "react";
import { Badge, Card, CardContent, Empty, EmptyContent, EmptyDescription, EmptyTitle, Field, Input, OptionSelect, Spin, Tabs, TabsList, TabsTrigger, confirm } from "./hx";

/** 状态点的语义: ok 运行中, busy 被占用或过渡中, warn 待处理, bad 出错, idle 未运行. */
export type Tone = "ok" | "busy" | "warn" | "bad" | "idle" | "info" | "error";

const DOT: Record<Tone, "success" | "warning" | "destructive" | "info" | "muted"> = {
	ok: "success",
	busy: "info",
	warn: "warning",
	bad: "destructive",
	idle: "muted",
	info: "info",
	error: "destructive",
};

/** 状态点; 文字默认只给读屏, showLabel 为真时显示在点后. live 为真时外圈脉冲, 表示实时. */
export function StateDot(props: { tone: Tone; label: string; live?: boolean; quiet?: boolean; showLabel?: boolean; pulse?: boolean; className?: string }): JSX.Element {
	return (
		<Badge variant="ghost" dot={DOT[props.tone]} live={props.live ?? props.pulse} className={"gap-0 border-0 px-0 " + (props.className ?? "")} data-tone={props.tone}>
			{props.showLabel ? props.label : <span className="sr-only">{props.label}</span>}
		</Badge>
	);
}

/** 空态: 一句结论, 一句怎么办, 可选一个操作. */
export function EmptyState(props: { text?: string; hint?: ReactNode; action?: ReactNode; compact?: boolean; kind?: "empty" | "loading" | "error" }): JSX.Element {
	if (props.kind === "loading") return <div className="flex items-center justify-center gap-2 p-6 t-aux text-muted-foreground" data-loading=""><Spin size="sm" label="加载中" />{props.text}</div>;
	return (
		<Empty size={props.compact === false ? "page" : "compact"} animate="fade" data-empty="">
			<EmptyTitle className={props.kind === "error" ? "text-destructive" : undefined}>{props.text ?? "无"}</EmptyTitle>
			{props.hint ? <EmptyDescription>{props.hint}</EmptyDescription> : null}
			{props.action ? <EmptyContent>{props.action}</EmptyContent> : null}
		</Empty>
	);
}

const STAT_TONE: Record<string, string> = { good: "text-success", accent: "text-primary", muted: "text-muted-foreground", bad: "text-destructive", default: "" };

/** 数字卡: 标签, 大数字, 一行说明; onClick 时整卡可点. */
export function StatCard(props: { label: string; value: ReactNode; hint?: ReactNode; tone?: string; extra?: ReactNode; onClick?: () => void; testId?: string }): JSX.Element {
	const body = (
		<CardContent className="flex flex-col gap-1 p-4">
			<span className="t-aux text-muted-foreground">{props.label}</span>
			<span className="flex min-w-0 items-center gap-2">
				<span className={"t-page truncate tabular-nums " + (STAT_TONE[props.tone ?? "default"] ?? "")}>{props.value}</span>
				{props.extra}
			</span>
			{props.hint ? <span className="truncate t-aux text-muted-foreground" title={typeof props.hint === "string" ? props.hint : undefined}>{props.hint}</span> : null}
		</CardContent>
	);
	if (!props.onClick) return <Card className="min-w-0 py-0" data-testid={props.testId}>{body}</Card>;
	return (
		<Card className="min-w-0 py-0 transition-colors hover:bg-accent/40" data-testid={props.testId}>
			<button type="button" className="text-left" onClick={props.onClick} aria-label={props.label}>{body}</button>
		</Card>
	);
}

/** 数字卡网格: 窄屏两列, 宽屏四列. */
export function StatGrid(props: { children: ReactNode; columns?: number }): JSX.Element {
	return <div className={"grid grid-cols-2 gap-3 " + (props.columns === 3 ? "lg:grid-cols-3" : props.columns === 5 ? "lg:grid-cols-5" : "lg:grid-cols-4")}>{props.children}</div>;
}

/** 受控文本框, onChange 直接给字符串. */
export function InputField(props: {
	value: string | number;
	onChange: (v: string) => void;
	type?: string;
	placeholder?: string;
	className?: string;
	disabled?: boolean;
	invalid?: boolean;
	onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void;
	"aria-label"?: string;
	"data-testid"?: string;
	id?: string;
	autoFocus?: boolean;
}): JSX.Element {
	return (
		<Input
			id={props.id}
			autoFocus={props.autoFocus}
			type={props.type}
			value={props.value}
			placeholder={props.placeholder}
			className={props.className}
			disabled={props.disabled}
			aria-invalid={props.invalid || undefined}
			aria-label={props["aria-label"]}
			data-testid={props["data-testid"]}
			onKeyDown={props.onKeyDown}
			onChange={(e) => props.onChange(e.target.value)}
		/>
	);
}

export type Option = { value: string; label: string; disabled?: boolean };

/** 选项数组的下拉, 值是字符串 (空串合法). */
export function SelectField(props: { value: string; onChange: (v: string) => void; options: readonly Option[]; className?: string; size?: "sm" | "default"; "aria-label"?: string; "data-testid"?: string; disabled?: boolean }): JSX.Element {
	return (
		<span className={"contents"} data-testid={props["data-testid"]}>
			<OptionSelect
				options={props.options}
				value={props.value}
				onValueChange={props.onChange}
				className={props.className}
				size={props.size ?? "sm"}
				aria-label={props["aria-label"]}
				disabled={props.disabled}
			/>
		</span>
	);
}

/** 带标签, 说明与错误的表单项. */
export function FormRow(props: { label: string; hint?: ReactNode; error?: string; required?: boolean; children: ReactNode; aside?: ReactNode }): JSX.Element {
	return (
		<Field label={props.label} description={props.hint} error={props.error || undefined} required={props.required} aside={props.aside}>
			{props.children}
		</Field>
	);
}

/** 子页签: 值即路由第二段, 切换由调用方写进地址. */
export type NavTabItem = { id: string; label: ReactNode; icon?: React.ComponentType<{ className?: string }> };
export function NavTabs(props: { items: readonly NavTabItem[]; value: string; onChange: (id: string) => void; label?: string }): JSX.Element {
	return (
		<Tabs value={props.value} onValueChange={props.onChange}>
			<TabsList aria-label={props.label}>
				{props.items.map((t) => (
					<TabsTrigger key={t.id} value={t.id} data-testid={"tab-" + t.id}>{t.icon ? <t.icon className="size-4" /> : null}{t.label}</TabsTrigger>
				))}
			</TabsList>
		</Tabs>
	);
}

export function Spinner(props: { className?: string; label?: string }): JSX.Element {
	return <Spin size="sm" className={props.className} label={props.label ?? "加载中"} data-loading="" />;
}

/** 命令式确认: 危险操作主按钮变红; message 与 hint 合进说明. 取消得到 false. */
export function confirmDialog(o: { title: string; message?: string; hint?: string; confirmLabel?: string; cancelLabel?: string; variant?: "danger" | "default" }): Promise<boolean> {
	const desc = [o.message, o.hint].filter(Boolean).join("\n");
	return confirm({ title: o.title, description: desc || undefined, confirmLabel: o.confirmLabel, cancelLabel: o.cancelLabel, tone: o.variant === "danger" ? "destructive" : "default" });
}

/** 原生下拉 (hxcp 过滤条用): 值即字符串, 外观对齐 @hx/ui 输入框. */
export function NativeSelect(props: Omit<React.ComponentProps<"select">, "size"> & { size?: "sm" | "default" }): JSX.Element {
	const { size, className, ...rest } = props;
	return (
		<select
			className={"rounded-md border border-input bg-background px-2 text-foreground shadow-xs outline-none transition-colors focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 " + (size === "sm" ? "h-8 t-aux " : "h-9 t-body ") + (className ?? "")}
			{...rest}
		/>
	);
}
export function NativeSelectOption(props: React.ComponentProps<"option">): JSX.Element {
	return <option {...props} />;
}
