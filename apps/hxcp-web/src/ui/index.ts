/** 页面统一从这里引界面件: @hx/ui 2 组件, 薄适配与hxcp 控制台的组合 (与 apps/console-web/src/ui 同源, 两边改动要同步). 适配层同名导出覆盖原件. */
export * from "./hx";
export * from "./parts";
export { Badge, Button, ButtonGroup, Card, DataTable, Pagination, SearchInput, TooltipHint, type BadgeVariant, type DataTableColumn } from "./glue";
export { PageTitle } from "./page-title";
