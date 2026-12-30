/** 换代理: 一个或多个人类组浏览器换成同一条代理 (或直连). 先检测出口再应用, 在跑的浏览器标待重启, 下次启动生效. */
import { useEffect, useState, type JSX } from "react";
import { Network } from "lucide-react";
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Spinner } from "../../ui";
import type { Env } from "../../lib/api";
import { proxyLinkOk } from "../../lib/fp-form";
import { ProxyField } from "./ProxyField";
import { proxyLabel } from "./EnvCells";

export type ProxyTarget = { envs: Env[] } | null;

export function ProxySwapDialog(props: { target: ProxyTarget; busy: boolean; onClose: () => void; onApply: (ids: string[], link: string) => void }): JSX.Element {
	const [link, setLink] = useState("");
	useEffect(() => setLink(""), [props.target]);
	const envs = props.target?.envs ?? [];
	const one = envs.length === 1 ? envs[0] : null;
	const ok = proxyLinkOk(link);
	return (
		<Dialog open={props.target !== null} onOpenChange={(o) => (o ? undefined : props.onClose())}>
			<DialogContent className="sm:max-w-xl" data-testid="proxy-swap-dialog">
				<DialogHeader>
					<DialogTitle>{one ? "换代理: " + one.name : "给 " + envs.length + " 个浏览器换代理"}</DialogTitle>
					<DialogDescription>{one ? "现在: " + proxyLabel(one) + ". " : ""}粘贴链接或从代理库选, 建议先检测出口; 留空 = 直连. 在跑的浏览器下次启动生效.</DialogDescription>
				</DialogHeader>
				<ProxyField value={link} onChange={setLink} autoFocus idPrefix="swap-proxy" />
				<DialogFooter>
					<Button variant="ghost" onClick={props.onClose} data-testid="proxy-swap-cancel">取消</Button>
					<Button disabled={!ok || props.busy} onClick={() => props.onApply(envs.map((e) => e.id), link.trim())} data-testid="proxy-swap-apply">
						{props.busy ? <Spinner className="size-4" /> : <Network className="size-4" />}
						{link.trim() ? "应用" : "改为直连"}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
