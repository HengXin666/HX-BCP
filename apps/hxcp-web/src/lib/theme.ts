/** 主题: 深色, 浅色, 跟随系统. 由 @hx/ui 2 的 ThemeProvider 管 (html 的 dark 类与强调色), 这里只给中文名与首屏脚本. */
import { THEME_STORAGE_KEY } from "@hx/ui/theme";

export { ThemeProvider, useTheme, type ThemeMode } from "@hx/ui/theme";

export const THEME_LABEL: Record<"dark" | "light" | "system", string> = { dark: "深色", light: "浅色", system: "跟随系统" };

/** 挂载前落一次主题, 首屏不闪色; 从没选过时默认深色. */
export function applyTheme(): void {
	if (!localStorage.getItem(THEME_STORAGE_KEY)) localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify({ mode: "dark", accent: "indigo" }));
	const saved = JSON.parse(localStorage.getItem(THEME_STORAGE_KEY) ?? "{}") as { mode?: string; accent?: string };
	const dark = saved.mode === "dark" || (saved.mode === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
	document.documentElement.classList.toggle("dark", dark);
	document.documentElement.dataset.theme = saved.accent ?? "indigo";
}
