import { vi } from "vitest";

/** 一次假响应: status 与 JSON 体. */
export type Fake = { status: number; body?: unknown };

/** 按顺序回放假响应 (用完后重复最后一个), 返回 mock 以便断言调用次数与 url. */
export function stubFetch(...replies: Fake[]) {
	let i = 0;
	const fn = vi.fn(async (_url: string, _init?: RequestInit) => {
		const r = replies[Math.min(i, replies.length - 1)];
		i += 1;
		return new Response(r.body === undefined ? "" : JSON.stringify(r.body), { status: r.status, headers: { "Content-Type": "application/json" } });
	});
	vi.stubGlobal("fetch", fn);
	return fn;
}

export const ok = <T>(data: T): Fake => ({ status: 200, body: { code: 0, msg: "ok", data } });
