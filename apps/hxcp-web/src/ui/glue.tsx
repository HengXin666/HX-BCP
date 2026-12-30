/**
 * 页面写法到 @hx/ui 2 的薄适配: 语义色徽标, 主按钮别名, 卡片底色档, 列定义表格, 搜索框, 悬停提示, 分页.
 * 只做属性映射, 外观全部来自 @hx/ui 2 组件与令牌.
 */
import { useMemo, type ComponentProps, type JSX, type ReactNode } from "react";
import { Search } from "lucide-react";
import {
	Badge as HxBadge,
	Button as HxButton,
	Card as HxCard,
	DataTable as HxDataTable,
	Input,
	PaginationBar,
	Tooltip,
	TooltipContent,
	TooltipTrigger,
	type ColumnDef,
} from "./hx";

type BadgeTone = "success" | "warning" | "destructive" | "info" | "muted";
type HxBadgeVariant = NonNullable<ComponentProps<typeof HxBadge>["variant"]>;
export type BadgeVariant = HxBadgeVariant | "success" | "warning" | "info";

const TONED: Record<string, BadgeTone> = { success: "success", warning: "warning", info: "info" };

/** 徽标: success / warning / info 用描边底加语义色点, 其余同 @hx/ui. */
export function Badge(props: Omit<ComponentProps<typeof HxBadge>, "variant"> & { variant?: BadgeVariant }): JSX.Element {
	const { variant, ...rest } = props;
	const tone = variant ? TONED[variant] : undefined;
	if (tone) return <HxBadge variant="outline" dot={rest.dot ?? tone} data-variant={variant} {...rest} />;
	return <HxBadge variant={variant as HxBadgeVariant | undefined} {...rest} />;
}

type HxButtonVariant = NonNullable<ComponentProps<typeof HxButton>["variant"]>;

/** 按钮: primary 是 default 的别名. */
export function Button(props: Omit<ComponentProps<typeof HxButton>, "variant"> & { variant?: HxButtonVariant | "primary" }): JSX.Element {
	const { variant, ...rest } = props;
	return <HxButton variant={variant === "primary" ? "default" : variant} {...rest} />;
}

/** 卡片: muted 为浅底, solid 为常规, 其余同 @hx/ui. */
export function Card(props: ComponentProps<typeof HxCard> & { variant?: "muted" | "solid" | "default" }): JSX.Element {
	const { variant, className, ...rest } = props;
	return <HxCard className={(variant === "muted" ? "bg-muted/40 " : "") + (className ?? "")} {...rest} />;
}

export type DataTableColumn<T> = {
	key: string;
	header: ReactNode;
	render?: (row: T, index: number) => ReactNode;
	width?: string | number;
	align?: "left" | "center" | "right";
	headerClassName?: string;
	cellClassName?: string;
	/** 数字列: 右对齐, 等宽数字 */
	numeric?: boolean;
};

/** 列定义表格: 不在组件里分页 (分页由页面管), 行键稳定, 空态与加载态交给 @hx/ui DataTable. */
export function DataTable<T>(props: {
	columns: DataTableColumn<T>[];
	rows: T[];
	rowKey: (row: T, index: number) => string;
	onRowClick?: (row: T) => void;
	empty?: ReactNode;
	emptyText?: string;
	loading?: boolean;
	tableClassName?: string;
	maxHeight?: string;
	bare?: boolean;
	label?: string;
	"data-testid"?: string;
}): JSX.Element {
	const cols = useMemo<ColumnDef<T, unknown>[]>(
		() =>
			props.columns.map((c) => ({
				id: c.key,
				header: () => c.header,
				cell: (ctx) => (c.render ? c.render(ctx.row.original, ctx.row.index) : ((ctx.row.original as Record<string, unknown>)[c.key] as ReactNode) ?? null),
				enableSorting: false,
				meta: { width: c.width, align: c.align ?? (c.numeric ? "right" : undefined), className: (c.numeric ? "tabular-nums " : "") + (c.cellClassName ?? ""), headerClassName: c.headerClassName },
			})),
		[props.columns],
	);
	const table = (
		<HxDataTable
			data={props.rows}
			columns={cols}
			getRowId={props.rowKey}
			onRowClick={props.onRowClick}
			pageSize={Math.max(1, props.rows.length)}
			loading={props.loading}
			empty={props.empty ?? props.emptyText}
			aria-label={props.label}
			className={props.tableClassName}
		/>
	);
	if (!props.maxHeight && !props["data-testid"]) return table;
	return <div className={props.maxHeight ? "overflow-auto" : "min-w-0"} style={props.maxHeight ? { maxHeight: props.maxHeight } : undefined} data-testid={props["data-testid"]}>{table}</div>;
}

/** 搜索框: 左侧放大镜, 受控字符串. */
export function SearchInput(props: { value: string; onChange: (v: string) => void; placeholder?: string; label?: string; className?: string; testId?: string }): JSX.Element {
	return (
		<Input
			size="sm"
			className={props.className}
			leading={<Search className="size-4 text-muted-foreground" />}
			value={props.value}
			placeholder={props.placeholder}
			aria-label={props.label ?? props.placeholder}
			data-testid={props.testId}
			onChange={(e) => props.onChange(e.target.value)}
		/>
	);
}

/** 悬停提示: 包住一个可聚焦元素. */
export function TooltipHint(props: { label: ReactNode; children: ReactNode; side?: "top" | "right" | "bottom" | "left"; delayDuration?: number }): JSX.Element {
	return (
		<Tooltip delayDuration={props.delayDuration}>
			<TooltipTrigger asChild>{props.children}</TooltipTrigger>
			<TooltipContent side={props.side}>{props.label}</TooltipContent>
		</Tooltip>
	);
}

/** 分页: page 从 1 起. */
export function Pagination(props: { page: number; pageCount: number; onPageChange: (p: number) => void; className?: string; pageSize?: number }): JSX.Element {
	const size = props.pageSize ?? 1;
	return (
		<div className={props.className}>
			<PaginationBar page={props.page} total={props.pageCount * size} pageSize={size} onPageChange={props.onPageChange} />
		</div>
	);
}

/** 按钮组: 一排紧挨的按钮. */
export function ButtonGroup(props: { children: ReactNode; className?: string }): JSX.Element {
	return <div role="group" className={"inline-flex flex-wrap items-center gap-1 " + (props.className ?? "")}>{props.children}</div>;
}
