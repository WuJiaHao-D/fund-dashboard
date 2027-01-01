import {
  publicJson,
  publicPreflight,
} from "../_shared/cors.ts";
import {
  fetchQuotes,
  type HoldingKind,
} from "../_shared/eastmoney-quotes.ts";

Deno.serve(async (request) => {
  const preflight = publicPreflight(request);
  if (preflight) return preflight;
  if (request.method !== "GET") {
    return publicJson(request, { error: "仅支持 GET 请求" }, 405);
  }

  const url = new URL(request.url);
  const symbols = (url.searchParams.get("symbols") ?? "")
    .split(",")
    .map((symbol) => symbol.trim())
    .filter(Boolean)
    .slice(0, 50);
  const kind = url.searchParams.get("kind") as HoldingKind | null;
  if (!symbols.length) {
    return publicJson(request, { data: [], source: "eastmoney" });
  }
  const allowed: HoldingKind[] = ["stock", "etf", "fund"];
  if (!kind || !allowed.includes(kind)) {
    return publicJson(
      request,
      { error: "kind 必须是 stock、etf 或 fund" },
      400,
    );
  }
  const date = url.searchParams.get("date") ?? undefined;
  if (
    date !== undefined &&
    (kind !== "fund" || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date)
  ) {
    return publicJson(
      request,
      { error: "仅场外基金支持按 YYYY-MM-DD 查询净值" },
      400,
    );
  }

  try {
    return publicJson(request, {
      data: await fetchQuotes(
        symbols.map((symbol) => ({ symbol, kind })),
        date,
      ),
      source: "eastmoney",
    });
  } catch (error) {
    return publicJson(
      request,
      { error: error instanceof Error ? error.message : "读取行情失败" },
      502,
    );
  }
});
