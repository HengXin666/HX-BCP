import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const SRC = fileURLToPath(new URL("./src", import.meta.url));

/**
 * 单元测试只测 src/lib 的纯逻辑与请求适配层, 跑在 node 环境; 不加载 vite.config.ts 的打包与代理设置.
 * 别名与 vite.config.ts / tsconfig.json 一致.
 */
export default defineConfig({
	resolve: {
		alias: [
			{ find: /^@lib\//, replacement: SRC + "/lib/" },
			{ find: /^@pages\//, replacement: SRC + "/pages/" },
			{ find: /^@\//, replacement: SRC + "/" },
		],
	},
	test: {
		environment: "node",
		include: ["src/**/*.test.ts"],
		setupFiles: ["src/test/setup.ts"],
		restoreMocks: true,
		unstubGlobals: true,
	},
});
