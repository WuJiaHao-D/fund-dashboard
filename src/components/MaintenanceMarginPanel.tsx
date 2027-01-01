import { useMemo } from "react";
import type { MarginSummary } from "./MarginOverview";

type PanelProps = MarginSummary & {
  loading: boolean;
  error: string | null;
};

export default function MaintenanceMarginPanel({
  points, observationLine, belowLine, updated, stale, loading, error, source,
}: PanelProps) {
  const chart = useMemo(() => {
    if (!points.length) return null;
    const values = points.map((point) => Number(point.average_ratio));
    const min = Math.min(observationLine - 10, ...values);
    const max = Math.max(observationLine + 10, ...values);
    const width = 680;
    const height = 160;
    const x = (index: number) => 8 + (index / Math.max(points.length - 1, 1)) * (width - 16);
    const y = (value: number) => height - 12 - ((value - min) / Math.max(max - min, 1)) * (height - 24);
    return { width, height, lineY: y(observationLine), polyline: points.map((point, index) => `${x(index)},${y(Number(point.average_ratio))}`).join(" ") };
  }, [points, observationLine]);

  return <>
    <article className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold">平均维持担保比例</h2>
          <p className="mt-1 text-sm text-slate-500">
            历史曲线与 {observationLine}% 观察线{points.length > 0 && ` · 最新交易日 ${points.at(-1)?.trade_date}`}
          </p>
        </div>
        {points.length > 0 && (
          <div className="text-xs leading-5 text-slate-500 sm:text-right">
            <p>近 {points.length} 个交易日</p>
            <p className={stale ? "text-amber-700" : undefined}>
              {stale ? "待更新 · 上次获取" : "曲线更新于"} {updated}（北京时间）
            </p>
          </div>
        )}
      </div>
      <div className="mt-8 overflow-hidden rounded-xl bg-slate-50 p-4">
        {loading && <div className="grid h-64 place-items-center text-sm text-slate-400">正在读取数据…</div>}
        {!loading && !error && !chart && <div className="grid h-64 place-items-center text-center text-sm text-slate-400">暂无维持担保比例数据</div>}
        {!loading && error && <div className="grid h-64 place-items-center text-sm text-rose-500">{error}</div>}
        {!loading && chart && <svg viewBox={`0 0 ${chart.width} ${chart.height}`} className="h-64 w-full" role="img" aria-label="平均维持担保比例趋势图"><line x1="8" y1={chart.lineY} x2={chart.width - 8} y2={chart.lineY} stroke="#f59e0b" strokeDasharray="6 6" /><polyline points={chart.polyline} fill="none" stroke="#0891b2" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /><text x={chart.width - 112} y={chart.lineY - 7} fill="#b45309" fontSize="11">{observationLine}% 观察线</text></svg>}
      </div>
    </article>
    <article className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"><h2 className="text-lg font-semibold">风险提示</h2><div className="mt-5 rounded-xl bg-amber-50 p-4 text-sm leading-6 text-amber-800">{loading ? "正在读取统计数据…" : error || !points.length ? "暂无统计数据" : `当前样本中有 ${belowLine} 个交易日低于 ${observationLine}% 观察线。`}</div><div className="mt-6 space-y-3 text-sm"><div className="flex justify-between"><span className="text-slate-500">样本交易日</span><span className="font-medium text-slate-700">{points.length || "—"}</span></div><div className="flex justify-between"><span className="text-slate-500">观察线</span><span className="font-medium text-slate-700">{observationLine}%</span></div><div className="flex justify-between"><span className="text-slate-500">数据来源</span><span className="font-medium text-slate-700">{source}</span></div></div></article>
  </>;
}
