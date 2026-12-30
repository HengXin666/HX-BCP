import { describe, expect, it } from "vitest";
import { parseProxyLine, proxyAddr } from "./proxy-parse";

describe("parseProxyLine", () => {
	it.each([
		["http://u:p@1.2.3.4:8080", { type: "http", host: "1.2.3.4", port: 8080, username: "u", password: "p" }],
		["socks5://h.example:1080", { type: "socks5", host: "h.example", port: 1080, username: "", password: "" }],
		["socks://h:1080", { type: "socks5", host: "h", port: 1080, username: "", password: "" }],
		["SOCKS5H://h:1080/", { type: "socks5", host: "h", port: 1080, username: "", password: "" }],
		["https://h:443", { type: "https", host: "h", port: 443, username: "", password: "" }],
		["u:p@h:3128", { type: "http", host: "h", port: 3128, username: "u", password: "p" }],
		["h:3128", { type: "http", host: "h", port: 3128, username: "", password: "" }],
		["h:3128:user:pass", { type: "http", host: "h", port: 3128, username: "user", password: "pass" }],
		["  h:3128  ", { type: "http", host: "h", port: 3128, username: "", password: "" }],
		["http://us%40er:p%3Aw@h:1", { type: "http", host: "h", port: 1, username: "us@er", password: "p:w" }],
		["http://a@b:c@h:1", { type: "http", host: "h", port: 1, username: "a@b", password: "c" }],
		["http://onlyuser@h:1", { type: "http", host: "h", port: 1, username: "onlyuser", password: "" }],
	])("%s", (raw, want) => {
		expect(parseProxyLine(raw)).toEqual(want);
	});

	it.each(["", "   ", "ftp://h:21", "h", "h:0", "h:65536", "h:abc", ":8080", "h:1:2", "u:p@h:1:x:y", "h:1.5"])("认不出: %j", (raw) => {
		expect(parseProxyLine(raw)).toBeNull();
	});
});

describe("proxyAddr", () => {
	it("不带凭据, 缺省 http", () => {
		expect(proxyAddr({ type: "socks5", host: "h", port: 1080 })).toBe("socks5://h:1080");
		expect(proxyAddr({ host: "h" })).toBe("http://h");
		expect(proxyAddr({})).toBe("http://?");
	});
});
