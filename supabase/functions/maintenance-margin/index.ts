import {
  publicJson,
  publicPreflight,
} from "../_shared/cors.ts";
import { fetchEastmoneyMaintenanceMargin } from "../_shared/eastmoney.ts";
import { publicSupabaseClient } from "../_shared/supabase.ts";

type MarginRow = {
  trade_date: string;
  average_ratio: number;
  updated_at: string;
};

Deno.serve(async (request) => {
  const preflight = publicPreflight(request);
  if (preflight) return preflight;
  if (request.method !== "GET") {
    return publicJson(request, { error: "仅支持 GET 请求" }, 405);
  }

  const url = new URL(request.url);
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  const requestedLimit = Number(url.searchParams.get("limit") ?? 500);
  const limit = Number.isFinite(requestedLimit)
    ? Math.min(Math.max(Math.floor(requestedLimit), 1), 2000)
    : 500;

  try {
    const supabase = publicSupabaseClient();
    let query = supabase
      .from("maintenance_margin_daily")
      .select("trade_date, average_ratio, updated_at")
      .order("trade_date", { ascending: false })
      .limit(limit);
    if (from) query = query.gte("trade_date", from);
    if (to) query = query.lte("trade_date", to);
    const { data, error } = await query;
    if (error) throw error;
    const rows = (data ?? []) as MarginRow[];
    if (rows.length) {
      const fetchedAt = rows[0].updated_at;
      const day = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Shanghai",
      });
      return publicJson(request, {
        data: {
          data: rows.map(({ trade_date, average_ratio }) => ({
            trade_date,
            average_ratio,
          })).reverse(),
          observationLine: 240,
          source: "supabase",
          fetchedAt,
          stale: !to && day.format(new Date(fetchedAt)) !== day.format(new Date()),
        },
      });
    }
  } catch (error) {
    console.warn("Supabase 担保比例读取失败，尝试直连东方财富", error);
  }

  try {
    let remoteData = await fetchEastmoneyMaintenanceMargin();
    if (from) {
      remoteData = remoteData.filter((point) => point.trade_date >= from);
    }
    if (to) {
      remoteData = remoteData.filter((point) => point.trade_date <= to);
    }
    return publicJson(request, {
      data: {
        data: remoteData.slice(-limit),
        observationLine: 240,
        source: "eastmoney",
        fetchedAt: new Date().toISOString(),
      },
    });
  } catch (error) {
    return publicJson(
      request,
      {
        error: error instanceof Error
          ? error.message
          : "读取维持担保比例失败",
      },
      502,
    );
  }
});
