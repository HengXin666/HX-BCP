/** 资源绑定或应用到环境时的多选: 只列人类组可写的环境 (API 组只读, 不出现在候选里); 弹层里可搜索, 勾选即生效. */
import { useMemo, type JSX } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { Badge, Button, Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, Popover, PopoverContent, PopoverTrigger } from "../../ui";
import { listEnvs, type Env } from "../../lib/api";
import { usePoll } from "../../lib/hooks";

/** 人类组可写环境的列表, 资源页共用. */
export function useHumanEnvs(): { envs: Env[]; error: string } {
	const res = usePoll(listEnvs, 15000);
	const envs = useMemo(() => (res.result?.ok ? res.result.data.filter((e) => e.lane === "human" && !e.readonly) : []), [res.result]);
	return { envs, error: res.result && !res.result.ok ? res.result.error : "" };
}

export function EnvPicker(props: { envs: Env[]; value: string[]; onChange: (ids: string[]) => void; disabled?: boolean }): JSX.Element {
	const picked = new Set(props.value);
	const toggle = (id: string): void => props.onChange(picked.has(id) ? props.value.filter((x) => x !== id) : [...props.value, id]);
	const names = props.envs.filter((e) => picked.has(e.id)).map((e) => e.name);
	return (
		<Popover>
			<PopoverTrigger asChild>
				<Button variant="outline" className="w-full justify-between" disabled={props.disabled} data-testid="env-picker" aria-label="选择人类组环境">
					<span className="flex min-w-0 items-center gap-1 truncate">
						{names.length ? names.slice(0, 3).map((n) => <Badge key={n} variant="secondary" className="max-w-24 truncate">{n}</Badge>) : <span className="text-muted-foreground">选择人类组环境</span>}
						{names.length > 3 ? <Badge variant="outline">{"+" + (names.length - 3)}</Badge> : null}
					</span>
					<ChevronsUpDown className="size-4 opacity-50" />
				</Button>
			</PopoverTrigger>
			<PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
				<Command>
					<CommandInput placeholder="按名称, id, 文件夹, 标签搜索" />
					<CommandList>
						<CommandEmpty>没有可写的人类组环境</CommandEmpty>
						<CommandGroup>
							{props.envs.map((e) => (
								<CommandItem key={e.id} value={[e.name, e.id, e.folder, ...(e.tags ?? [])].join(" ")} onSelect={() => toggle(e.id)} data-testid={"env-picker-item-" + e.id}>
									<Check className={"size-4 " + (picked.has(e.id) ? "opacity-100" : "opacity-0")} />
									<span className="truncate">{e.name}</span>
									{e.folder ? <span className="ml-auto t-aux text-muted-foreground">{e.folder}</span> : null}
								</CommandItem>
							))}
						</CommandGroup>
					</CommandList>
				</Command>
			</PopoverContent>
		</Popover>
	);
}
