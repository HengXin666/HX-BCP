import { useCallback, useEffect, useState } from "react";
import type { EnvProxy, Result } from "./api";
import { checkExit, type ExitCheck } from "./api-write";
import { onInvalidate, onPatch, peek, type KeyedLoader } from "./cache";

/**
 * 拉一次数据并按 intervalMs 轮询 (标签页隐藏时暂停, 回到前台立刻补拉), 返回最近一次成功结果, 是否首屏加载, 最近一次轮询错误, 以及写操作后立即重拉的 reload.
 * load 带 cacheKey (见 cache.keyed) 时: 挂载先用会话缓存出数, 缓存比一个轮询周期新就不立刻发请求;
 * 该键被写操作失效时立即重拉; 被乐观更新就地改写 (cache.patch) 时直接换成缓存里的新数据, 不发请求. 卸载时取消在飞请求.
 */
export function usePoll<T>(load: (signal: AbortSignal) => Promise<Result<T>>, intervalMs = 5000) {
	const key = (load as KeyedLoader<T>).cacheKey;
	const [state, setState] = useState<{ result: Result<T> | null; loading: boolean; error: string }>(() => {
		const hit = key ? peek<T>(key) : null;
		return hit ? { result: { ok: true, data: hit.data }, loading: false, error: "" } : { result: null, loading: true, error: "" };
	});
	const [tick, setTick] = useState(0);
	const reload = useCallback(() => setTick((n) => n + 1), []);

	useEffect(() => (key ? onInvalidate(key, reload) : undefined), [key, reload]);

	useEffect(() => {
		if (!key) return undefined;
		return onPatch(key, () => {
			const hit = peek<T>(key);
			if (hit) setState((prev) => ({ ...prev, result: { ok: true, data: hit.data }, loading: false }));
		});
	}, [key]);

	useEffect(() => {
		const ctl = new AbortController();
		let timer: ReturnType<typeof setTimeout> | null = null;
		let alive = true;

		// 标签页不可见时不拉, 回到前台立刻补一次: 后台挂着的控制台不再每 5 秒拉整表
		const pull = (): void => {
			if (document.hidden) {
				timer = null;
				return;
			}
			load(ctl.signal)
				.then((result) => {
					// 轮询失败时保留上一份成功数据, 只记下错误, 表格不闪成空白; 主动取消不算错误
					if (!alive) return;
					setState((prev) => (result.ok || !prev.result?.ok ? { result, loading: false, error: "" } : { ...prev, error: result.error }));
				})
				.then(() => {
					if (alive) timer = setTimeout(pull, intervalMs);
				});
		};

		// 首轮: 缓存够新就等到它过期再拉, 切页回来不重复请求; reload 触发 (tick > 0) 时总是立刻拉
		const hit = key && tick === 0 ? peek<T>(key) : null;
		if (hit && hit.age < intervalMs) timer = setTimeout(pull, intervalMs - hit.age);
		else pull();
		const onVisible = (): void => {
			if (!document.hidden && timer === null && alive) pull();
		};
		document.addEventListener("visibilitychange", onVisible);
		return () => {
			alive = false;
			ctl.abort();
			if (timer) clearTimeout(timer);
			document.removeEventListener("visibilitychange", onVisible);
		};
	}, [load, key, intervalMs, tick]);

	return { ...state, reload };
}

/**
 * 出口检测结果按上游共享, 并且整个控制台共用一份 (模块级仓库): 状态页测过的出口, 回到浏览器页直接可用于筛选,
 * 不用再测一遍. 同一上游正在测时不重复发请求. 键是 lib/chain.upstreamKey (不含凭据).
 */
const exitStore = {
	results: {} as Record<string, ExitCheck>,
	pending: new Set<string>() as ReadonlySet<string>,
	subs: new Set<() => void>(),
	emit(): void {
		for (const f of this.subs) f();
	},
};

async function runExitChecks(items: { key: string; proxy: EnvProxy }[]): Promise<void> {
	const todo = items.filter((i) => i.key && i.proxy && !exitStore.pending.has(i.key));
	if (!todo.length) return;
	exitStore.pending = new Set([...exitStore.pending, ...todo.map((i) => i.key)]);
	exitStore.emit();
	let next = 0;
	const worker = async (): Promise<void> => {
		while (next < todo.length) {
			const item = todo[next];
			next += 1;
			const r = await checkExit(item.proxy ?? {});
			exitStore.results = { ...exitStore.results, [item.key]: r.ok ? r.data : { ok: false, error: r.error } };
			const p = new Set(exitStore.pending);
			p.delete(item.key);
			exitStore.pending = p;
			exitStore.emit();
		}
	};
	await Promise.all([0, 1, 2, 3].map(worker));
}

export function useExitChecks() {
	const [, force] = useState(0);
	useEffect(() => {
		const f = (): void => force((n) => n + 1);
		exitStore.subs.add(f);
		return () => void exitStore.subs.delete(f);
	}, []);
	const run = useCallback(runExitChecks, []);
	return { results: exitStore.results, pending: exitStore.pending, run };
}

export type ExitChecks = ReturnType<typeof useExitChecks>;
