/**
 * 出口地区闸门: 启动 (或重启) 被后端以 region_mismatch 拒绝时, 收进 RegionGateDialog 让人选 一键对齐 或 仍然启动,
 * 选完对每个环境重跑原来的动作 (retry). 浏览器页列表, 详情抽屉, 实时预览页共用这一份逻辑.
 */
import { useRef, useState, type JSX } from "react";
import { toast } from "../../ui";
import type { Env } from "../../lib/api";
import { envApi, regionRefusal, runBatch } from "../../lib/api-write";
import { RegionGateDialog, type RegionGate } from "./RegionGateDialog";

export type GateRetry = (env: Env) => Promise<void>;

export function useRegionGate(lookup: (id: string) => Env | undefined): {
	gate: RegionGate;
	open: (failed: { id: string; error: string }[], retry: GateRetry) => boolean;
	resolve: (how: "align" | "force") => Promise<void>;
	close: () => void;
	busy: boolean;
	dialog: JSX.Element;
} {
	const [gate, setGate] = useState<RegionGate>(null);
	const [busy, setBusy] = useState(false);
	const retry = useRef<GateRetry | null>(null);

	/** 失败里属于地区闸门的收进提示框; 有就返回 true, 调用方不再弹红色报错. */
	const open = (failed: { id: string; error: string }[], again: GateRetry): boolean => {
		const items = failed.flatMap((f) => {
			const reason = regionRefusal(f.error);
			const env = lookup(f.id);
			return reason && env ? [{ env, reason }] : [];
		});
		if (!items.length) return false;
		retry.current = again;
		setGate({ items });
		return true;
	};

	/** align = 按出口对齐写回 (consistency/fix apply=true); force = 把 region_mismatch 加进 leak_ack. 然后逐个重跑. */
	const resolve = async (how: "align" | "force"): Promise<void> => {
		const items = gate?.items ?? [];
		setBusy(true);
		const prep = await runBatch(items.map((i) => i.env.id), (id) => {
			const env = lookup(id) ?? items.find((i) => i.env.id === id)?.env;
			return how === "align" ? envApi.align(id) : envApi.ackRegion(id, env?.leak_ack ?? []);
		});
		setBusy(false);
		setGate(null);
		if (prep.failed.length) toast.error((how === "align" ? "对齐" : "确认") + "失败 " + prep.failed.length + " 个: " + prep.failed[0].error);
		const again = retry.current;
		if (!again) return;
		for (const it of items) if (!prep.failed.some((f) => f.id === it.env.id)) await again(it.env);
	};

	const close = (): void => setGate(null);
	const dialog = <RegionGateDialog gate={gate} busy={busy} onClose={close} onAlign={() => void resolve("align")} onForce={() => void resolve("force")} />;
	return { gate, open, resolve, close, busy, dialog };
}
