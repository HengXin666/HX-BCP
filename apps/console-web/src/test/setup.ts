/**
 * api.ts 在模块顶层读 window.location 求 PAGE_BASE; node 环境没有 window, 这里给一个最小的.
 * 不引 jsdom: 被测的都是纯函数与 fetch 适配层, fetch 在各测试里 vi.stubGlobal.
 */
const g = globalThis as unknown as { window?: { location: { href: string } } };
if (!g.window) g.window = { location: { href: "http://127.0.0.1:8325/" } };
