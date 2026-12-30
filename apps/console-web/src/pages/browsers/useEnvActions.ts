import { createContext, useContext, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { confirmDialog, toast } from "../../ui";
import type { Env, Result } from "../../lib/api";
import { batchOp, envApi, folderApi, regionRefusal, runBatch, type BatchOp, type BatchOutcome } from "../../lib/api-write";
import { KEYS, optimistic } from "../../lib/cache";
import { kernelPatch, type Kernel } from "../../lib/kernels";
import type { BatchAction } from "./BatchBar";
import { parseTags, type DialogState, type DialogValues } from "./EnvDialogs";
import type { EnvAction } from "./EnvCells";
import type { FpTarget } from "./FpDialog";
import type { ProxyTarget } from "./ProxySwapDialog";
import type { RegionGate } from "./RegionGateDialog";

/** 每行的异步反馈: busy = 请求中 (状态格写 启动中 / 停止中), done = 刚成功 (短暂对勾), fail = 失败 (留着原因, 直到下一次操作). */
export type RowPhase = { op: string; phase: "busy" | "done" | "fail"; error?: string };
export const PendingContext = createContext<Record<string, RowPhase>>({});
export const usePending = (id: string): RowPhase | undefined => useContext(PendingContext)[id];

const FLASH_MS = 1200;

/** 乐观更新时列表的预期结果: 写请求发出前先这样改缓存, 失败回滚 (见 lib/cache.optimistic). */
type EnvsNext = (envs: Env[]) => Env[];

function editIds(ids: string[], fields: Partial<Env>): EnvsNext {
	const hit = new Set(ids);
	return (envs) => envs.map((e) => (hit.has(e.id) ? { ...e, ...fields } : e));
}

function dropIds(ids: string[]): EnvsNext {
	const hit = new Set(ids);
	return (envs) => envs.filter((e) => !hit.has(e.id));
}

function addTags(ids: string[], tags: string[]): EnvsNext {
	const hit = new Set(ids);
	return (envs) => envs.map((e) => (hit.has(e.id) ? { ...e, tags: [...new Set([...(e.tags ?? []), ...tags])] } : e));
}

function report(label: string, r: BatchOutcome): void {
	if (r.failed.length === 0) toast.success(label + " " + r.done + " 个完成");
	else toast.error(label + ": 成功 " + r.done + ", 失败 " + r.failed.length + ", 例: " + r.failed[0].error);
}

/** 删除确认的正文: 列出名字 (最多 5 个), 说明去向. 危险按钮由 confirmDialog 的 danger 档给出. */
function askDelete(names: string[]): Promise<boolean> {
	const head = names.slice(0, 5).join(", ") + (names.length > 5 ? " 等 " + names.length + " 个" : "");
	return confirmDialog({
		title: names.length > 1 ? "删除选中的 " + names.length + " 个浏览器?" : "删除 " + names[0] + "?",
		message: head,
		hint: "移入最近删除, 可以从最近删除恢复.",
		confirmLabel: "移入最近删除",
		cancelLabel: "保留",
		variant: "danger",
	});
}

/**
 * 浏览器页的全部写操作. 逐行状态进 pending (启停删按钮读它显示转圈与成功态), 结束刷新列表.
 * 改名, 移动, 改标签, 删除走乐观更新: 列表立刻变成预期结果, 失败回滚并提示; 启停以后端进程为准, 只转圈不预判.
 */
export function useEnvActions(ctx: {
	byId: Map<string, Env>;
	picked: Set<string>;
	setPicked: Dispatch<SetStateAction<Set<string>>>;
	kernels: Kernel[];
	reload: () => void;
	pickNode: (id: string) => void;
}) {
	const [busy, setBusy] = useState(false);
	const [dialog, setDialog] = useState<DialogState>(null);
	const [fp, setFp] = useState<FpTarget>(null);
	const [proxyFor, setProxyFor] = useState<ProxyTarget>(null);
	const [gate, setGate] = useState<RegionGate>(null);
	const [pending, setPending] = useState<Record<string, RowPhase>>({});
	const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

	const mark = (id: string, op: string, phase: RowPhase["phase"], error?: string): void => {
		clearTimeout(timers.current[id]);
		setPending((p) => ({ ...p, [id]: { op, phase, error } }));
		if (phase === "done") timers.current[id] = setTimeout(() => setPending(({ [id]: _, ...rest }) => rest), FLASH_MS);
	};

	const run = async (label: string, call: () => Promise<Result<unknown>>, row?: { id: string; op: string }, next?: EnvsNext): Promise<boolean> => {
		setBusy(true);
		if (row) mark(row.id, row.op, "busy");
		const r = next ? await optimistic<Env[], unknown>(KEYS.envs, next, call) : await call();
		setBusy(false);
		if (row) mark(row.id, row.op, r.ok ? "done" : "fail", r.ok ? undefined : r.error);
		if (r.ok) toast.success(label + "完成");
		else toast.error(label + "失败: " + r.error);
		ctx.reload();
		return r.ok;
	};

	/** 批量: 一次 POST /environments/batch, 每行先转圈, 回包后按 id 标成败; 汇总进 toast (成功数, 失败数, 第一条原因). */
	const runMany = async (label: string, ids: string[], op: BatchOp, extra?: { folder?: string; tags?: string[] }, next?: EnvsNext): Promise<boolean> => {
		setBusy(true);
		for (const id of ids) mark(id, op, "busy");
		const call = (): ReturnType<typeof batchOp> => batchOp(op, ids, extra);
		const r = next ? await optimistic(KEYS.envs, next, call) : await call();
		setBusy(false);
		const out: BatchOutcome = r.ok ? r.data : { done: 0, failed: ids.map((id) => ({ id, error: r.error })) };
		const bad = new Map(out.failed.map((f) => [f.id, f.error]));
		for (const id of ids) mark(id, op, bad.has(id) ? "fail" : "done", bad.get(id));
		if (op === "start") openGate(out.failed);
		report(label, out);
		ctx.setPicked(new Set());
		ctx.reload();
		return out.failed.length === 0;
	};

	/** 启动失败里属于出口地区闸门的, 收进提示框, 让人选 一键对齐 或 仍然启动. */
	const openGate = (failed: { id: string; error: string }[]): boolean => {
		const items = failed.flatMap((f) => {
			const reason = regionRefusal(f.error);
			const env = ctx.byId.get(f.id);
			return reason && env ? [{ env, reason }] : [];
		});
		if (items.length) setGate({ items });
		return items.length > 0;
	};

	/** 单个启动: 被地区闸门拒绝时不弹红色报错, 改开提示框. */
	const startOne = async (env: Env): Promise<void> => {
		mark(env.id, "start", "busy");
		const r = await envApi.start(env.id);
		mark(env.id, "start", r.ok ? "done" : "fail", r.ok ? undefined : regionRefusal(r.error) ?? r.error);
		if (r.ok) toast.success("启动完成");
		else if (!openGate([{ id: env.id, error: r.error }])) toast.error("启动失败: " + r.error);
		ctx.reload();
	};

	/** 闸门两条路: align = 按出口对齐写回再启动; force = 记 region_mismatch 确认再启动. */
	const resolveGate = async (how: "align" | "force"): Promise<void> => {
		const items = gate?.items ?? [];
		setBusy(true);
		const prep = await runBatch(items.map((i) => i.env.id), (id) => {
			const env = ctx.byId.get(id);
			return how === "align" ? envApi.align(id) : envApi.ackRegion(id, env?.leak_ack ?? []);
		});
		setBusy(false);
		setGate(null);
		if (prep.failed.length) toast.error((how === "align" ? "对齐" : "确认") + "失败 " + prep.failed.length + " 个: " + prep.failed[0].error);
		const ok = items.map((i) => i.env.id).filter((id) => !prep.failed.some((f) => f.id === id));
		for (const id of ok) {
			const env = ctx.byId.get(id);
			if (env) await startOne(env);
		}
	};

	const onAction = async (action: EnvAction, env: Env): Promise<void> => {
		const row = { id: env.id, op: action };
		if (action === "start") await startOne(env);
		if (action === "stop") await run("停止", () => envApi.stop(env.id), row);
		if (action === "edit") setFp({ mode: "edit", env });
		if (action === "rename") setDialog({ kind: "rename-env", env });
		if (action === "move") setDialog({ kind: "move-env", env });
		if (action === "tags") setDialog({ kind: "set-tags", env });
		if (action === "kernel") setDialog({ kind: "set-kernel", env });
		if (action === "proxy") setProxyFor({ envs: [env] });
		if (action === "delete" && (await askDelete([env.name]))) await run("删除", () => envApi.remove(env.id), row, dropIds([env.id]));
	};

	const onBatch = async (action: BatchAction): Promise<void> => {
		try {
			await batchOf(action);
		} catch (e) {
			// 任何异常都落成提示, 不让 void 调用吞掉
			setBusy(false);
			toast.error("批量操作出错: " + String((e as Error)?.message ?? e));
		}
	};

	const batchOf = async (action: BatchAction): Promise<void> => {
		const ids = [...ctx.picked].filter((id) => ctx.byId.has(id));
		if (!ids.length) return void toast.error("没有选中可写的浏览器, 重新勾选后再试");
		if (action === "start") await runMany("批量启动", ids, "start");
		if (action === "stop") await runMany("批量停止", ids, "stop");
		if (action === "move") setDialog({ kind: "move-many", ids });
		if (action === "tags") setDialog({ kind: "add-tags", ids });
		if (action === "proxy") setProxyFor({ envs: ids.map((id) => ctx.byId.get(id)).filter((e): e is Env => !!e) });
		if (action === "delete" && (await askDelete(ids.map((id) => ctx.byId.get(id)?.name ?? id)))) {
			await runMany("批量删除", ids, "delete", undefined, dropIds(ids));
		}
	};

	const onSubmit = async (state: NonNullable<DialogState>, v: DialogValues): Promise<void> => {
		const tagsAdded = parseTags(v.tags);
		let okAll = false;
		if (state.kind === "move-many") {
			okAll = await runMany("批量移动", state.ids, "move", { folder: v.folder }, editIds(state.ids, { folder: v.folder }));
		} else if (state.kind === "add-tags") {
			okAll = await runMany("批量加标签", state.ids, "tags", { tags: tagsAdded }, addTags(state.ids, tagsAdded));
		} else {
			const calls: Record<string, () => Promise<Result<unknown>>> = {
				"set-kernel": () => envApi.setKernel(state.kind === "set-kernel" ? state.env.id : "", kernelPatch(ctx.kernels.find((k) => k.id === v.kernel)) ?? { kernel: "", browser: "sun" }),
				"new-folder": () => folderApi.create(v.name),
				"rename-folder": () => folderApi.rename(state.kind === "rename-folder" ? state.folder : "", v.name),
				"rename-env": () => envApi.rename(state.kind === "rename-env" ? state.env.id : "", v.name),
				"move-env": () => envApi.move(state.kind === "move-env" ? state.env.id : "", v.folder),
				"set-tags": () => envApi.setTags(state.kind === "set-tags" ? state.env.id : "", tagsAdded),
			};
			const nexts: Record<string, EnvsNext | undefined> = {
				"rename-env": state.kind === "rename-env" ? editIds([state.env.id], { name: v.name }) : undefined,
				"move-env": state.kind === "move-env" ? editIds([state.env.id], { folder: v.folder }) : undefined,
				"set-tags": state.kind === "set-tags" ? editIds([state.env.id], { tags: tagsAdded }) : undefined,
			};
			okAll = await run("保存", calls[state.kind], undefined, nexts[state.kind]);
			if (okAll && state.kind === "rename-folder") ctx.pickNode("h/" + v.name);
		}
		if (okAll) setDialog(null);
	};

	const onFpSubmit = async (target: NonNullable<FpTarget>, body: Record<string, unknown>): Promise<void> => {
		const ok = target.mode === "create"
			? await run("新建", () => envApi.create(body))
			: await run("保存", () => envApi.update(target.env.id, body), { id: target.env.id, op: "edit" });
		if (ok) setFp(null);
	};

	/** 换代理: 后端批量接口没有 proxy 动作, 逐个 PUT {proxy: {link}} (并发 4); 空链接 = 直连. 在跑的由后端标待重启. */
	const applyProxy = async (ids: string[], link: string): Promise<void> => {
		const body = { proxy: link ? { link } : { type: "no_proxy", host: "", port: 0, username: "", password: "" } };
		setBusy(true);
		for (const id of ids) mark(id, "proxy", "busy");
		const out = await runBatch(ids, (id) => envApi.update(id, body));
		setBusy(false);
		const bad = new Map(out.failed.map((f) => [f.id, f.error]));
		for (const id of ids) mark(id, "proxy", bad.has(id) ? "fail" : "done", bad.get(id));
		report(ids.length > 1 ? "批量换代理" : "换代理", out);
		if (!out.failed.length) setProxyFor(null);
		ctx.reload();
	};

	const removeFolder = async (name: string): Promise<void> => {
		const yes = await confirmDialog({ title: "删除文件夹 " + name + "?", message: "只能删除空文件夹, 里面的浏览器要先移走.", confirmLabel: "删除文件夹", variant: "danger" });
		if (yes && (await run("删除文件夹", () => folderApi.remove(name)))) ctx.pickNode("all");
	};

	return { busy, dialog, setDialog, fp, setFp, proxyFor, setProxyFor, applyProxy, gate, setGate, resolveGate, pending, onAction, onBatch, onSubmit, onFpSubmit, removeFolder };
}
