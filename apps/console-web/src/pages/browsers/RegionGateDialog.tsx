/**
 * 启动被出口地区闸门拒绝时的提示: 说清哪里对不上, 给两条路. 一键对齐 = 按出口改时区语言并写回再启动;
 * 仍然启动 = 记下 region_mismatch 确认再启动. 判据在后端启动闸门 (consistency-api.md 启动闸门一节).
 */
import type { JSX } from "react";
import { Play, Wand2 } from "lucide-react";
import { Alert, AlertDescription, AlertTitle, Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Spinner } from "../../ui";
import type { Env } from "../../lib/api";

export type RegionGate = { items: { env: Env; reason: string }[] } | null;

export function RegionGateDialog(props: { gate: RegionGate; busy: boolean; onClose: () => void; onAlign: () => void; onForce: () => void }): JSX.Element {
	const items = props.gate?.items ?? [];
	return (
		<Dialog open={props.gate !== null} onOpenChange={(o) => (o ? undefined : props.onClose())}>
			<DialogContent className="sm:max-w-lg" data-testid="region-gate-dialog">
				<DialogHeader>
					<DialogTitle>{items.length > 1 ? items.length + " 个浏览器的指纹与出口地区对不上" : "指纹与出口地区对不上, 没有启动"}</DialogTitle>
					<DialogDescription>网页拿出口 IP 一查就能看出时区或语言不对. 建议先对齐再启动.</DialogDescription>
				</DialogHeader>
				<div className="flex max-h-60 flex-col gap-2 overflow-y-auto">
					{items.map((it) => (
						<Alert key={it.env.id} variant="warning" data-testid={"region-gate-item-" + it.env.id}>
							<AlertTitle className="font-mono">{it.env.name}</AlertTitle>
							<AlertDescription>{it.reason}</AlertDescription>
						</Alert>
					))}
				</div>
				<DialogFooter className="flex-row sm:justify-between">
					<Button variant="ghost" onClick={props.onClose} data-testid="region-gate-cancel">先不启动</Button>
					<span className="flex gap-2">
						<Button variant="outline" disabled={props.busy} onClick={props.onForce} data-testid="region-gate-force" title="记下确认 (region_mismatch) 后按现有指纹启动">
							<Play className="size-4" />仍然启动
						</Button>
						<Button disabled={props.busy} onClick={props.onAlign} data-testid="region-gate-align">
							{props.busy ? <Spinner className="size-4" /> : <Wand2 className="size-4" />}一键对齐并启动
						</Button>
					</span>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
