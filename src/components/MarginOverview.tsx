import { useEffect, useState } from "react";
import type { EastmoneyMarginPoint } from "@/lib/margin-types";
import { callFunction } from "@/lib/supabase-functions";
import DashboardMetrics from "./DashboardMetrics";
import MaintenanceMarginPanel from "./MaintenanceMarginPanel";

type MarginData = {
  data: EastmoneyMarginPoint[];
  observationLine: number;
  source: "eastmoney" | "supabase";
  fetchedAt?: string;
  stale?: boolean;
};

export type MarginSummary = {
  points: EastmoneyMarginPoint[];
  observationLine: number;
  belowLine: number;
  updated: string;
  stale: boolean;
  source: string;
};

const beijingTime = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

export default function MarginOverview() {
  const [result, setResult] = useState<MarginData | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let nextRead = 0;
    async function load() {
      if (controller.signal.aborted || Date.now() < nextRead) return;
      clearTimeout(timer);
      nextRead = Infinity;
      const started = Date.now();
      let retry = false;
      try {
        const payload = await callFunction<MarginData>(
          "maintenance-margin?limit=500",
          { signal: controller.signal },
        );
        if (controller.signal.aborted) return;
        setResult(payload);
        setFailed(false);
        retry = Boolean(payload.stale);
      } catch {
        if (controller.signal.aborted) return;
        setFailed(true);
        retry = true;
      }
      // Beijing midnight is 16:00 UTC. Allow the scheduled sync a minute to finish.
      const next = new Date(started);
      next.setUTCHours(16, 1, 0, 0);
      if (next.getTime() <= started) next.setUTCDate(next.getUTCDate() + 1);
      nextRead = retry ? Math.min(next.getTime(), Date.now() + 5 * 60_000) : next.getTime();
      timer = setTimeout(load, Math.max(0, nextRead - Date.now()));
    }
    function resume() {
      if (!document.hidden) void load();
    }
    void load();
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("pageshow", resume);
    window.addEventListener("online", resume);
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("pageshow", resume);
      window.removeEventListener("online", resume);
    };
  }, []);

  const points = result?.data ?? [];
  const observationLine = result?.observationLine ?? 240;
  const belowLine = points.filter(point => point.average_ratio < observationLine).length;
  const updated = result?.fetchedAt ? beijingTime.format(new Date(result.fetchedAt)) : "—";
  const stale = Boolean(result && (failed || result.stale));
  const source = result ? (result.source === "supabase" ? "Supabase" : "东方财富") : failed ? "暂不可用" : "读取中";
  const margin = { points, observationLine, belowLine, updated, stale, source };
  return (
    <>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-cyan-600">MARKET OVERVIEW</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">担保比例</h1>
          <p className="mt-2 text-sm text-slate-500">查看全市场平均维持担保比例、历史走势与风险提示</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm text-slate-500">
          {result?.source === "supabase" ? "担保比例 · Supabase" : result ? "担保比例 · 东方财富直连" : "全市场平均维持担保比例"}
        </div>
      </header>
      <DashboardMetrics {...margin} />
      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <MaintenanceMarginPanel {...margin} loading={!result && !failed}
          error={!result && failed ? "读取维持担保比例失败" : null} />
      </div>
    </>
  );
}
