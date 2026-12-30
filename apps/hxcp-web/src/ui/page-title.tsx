/** 页头: 标题 20px 600, 说明 12px muted, 右侧放主操作; 与 console-web 的 PageTitle 同一写法. */
import type { JSX, ReactNode } from "react";
import { PageHeader } from "./hx";

export function PageTitle(props: { title: string; desc?: string; right?: ReactNode; extra?: ReactNode }): JSX.Element {
	return (
		<div className="flex flex-col gap-2">
			<PageHeader className="px-0" title={<span className="t-page block" data-page-title="">{props.title}</span>} subtitle={props.desc} actions={props.right} />
			{props.extra}
		</div>
	);
}
