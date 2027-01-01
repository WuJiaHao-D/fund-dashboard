import type { MarginSummary } from "./MarginOverview";

export default function DashboardMetrics({ points, observationLine, belowLine, updated, stale, source }: MarginSummary) {
  const latest = points.at(-1)?.average_ratio;
  const previous = points.at(-2)?.average_ratio;
  const change = latest !== undefined && previous !== undefined ? latest - previous : undefined;
  const metrics = [
    { label: "全市场平均维持担保比例", value: latest === undefined ? "—" : `${latest.toFixed(2)}%`, change: change === undefined ? "等待数据" : `${change >= 0 ? "+" : ""}${change.toFixed(2)}%`, tone: change !== undefined && change >= 0 ? "positive" : "warning" },
    { label: "融资保证金比例", value: "80%", change: "当前规则", tone: "neutral" },
    { label: `低于 ${observationLine}% 观察线`, value: points.length ? `${belowLine} 日` : "—", change: points.length ? `样本 ${points.length} 日` : "等待数据", tone: "warning" },
    { label: "最近获取时间（北京时间）", value: updated, change: stale ? "待更新" : source, tone: stale ? "warning" : "neutral" },
  ];

  return <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{metrics.map((metric) => <article key={metric.label} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><p className="text-sm text-slate-500">{metric.label}</p><div className="mt-4 flex flex-wrap items-end justify-between gap-3"><strong className="text-2xl font-semibold tracking-tight">{metric.value}</strong><span className={`rounded-full px-2 py-1 text-xs ${metric.tone === "positive" ? "bg-emerald-50 text-emerald-600" : metric.tone === "warning" ? "bg-amber-50 text-amber-600" : "bg-slate-100 text-slate-500"}`}>{metric.change}</span></div></article>)}</div>;
}
