export type HoldingKind = "stock" | "etf" | "fund";

export type Quote = {
  symbol: string;
  name: string;
  kind: HoldingKind;
  price: number | null;
  changePercent: number | null;
  quoteDate: string | null;
  source: "eastmoney";
};

function marketId(symbol: string) {
  if (/^(6|68|688|5|51|56|58)/.test(symbol)) return "1";
  return "0";
}

async function fetchSecurityQuote(
  symbol: string,
  kind: "stock" | "etf",
): Promise<Quote> {
  const url = new URL("https://push2.eastmoney.com/api/qt/stock/get");
  url.searchParams.set("secid", `${marketId(symbol)}.${symbol}`);
  url.searchParams.set("fields", "f57,f58,f43,f59,f169,f170,f86");
  const response = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 FundWatch/1.0" },
  });
  if (!response.ok) throw new Error(`行情接口返回 ${response.status}`);
  const payload = (await response.json()) as {
    data?: Record<string, string | number | null> | null;
  };
  const data = payload.data;
  if (!data) throw new Error(`找不到标的 ${symbol}`);
  const scale = 10 ** Number(data.f59 ?? 2);
  const rawPrice = Number(data.f43);
  return {
    symbol,
    name: String(data.f58 ?? symbol),
    kind,
    price: Number.isFinite(rawPrice) ? rawPrice / scale : null,
    changePercent: Number.isFinite(Number(data.f170))
      ? Number(data.f170) / 100
      : null,
    quoteDate: data.f86
      ? new Date(Number(data.f86) * 1000).toISOString()
      : null,
    source: "eastmoney",
  };
}

type NetValue = {
  x: number;
  y: number;
  equityReturn?: number | string | null;
};

export class FundNotFoundError extends Error {}

export async function fetchFundHistory(symbol: string) {
  // Read the published NAV history as data only. Never execute provider JavaScript.
  const response = await fetch(
    `https://fund.eastmoney.com/pingzhongdata/${
      encodeURIComponent(symbol)
    }.js`,
    {
      signal: AbortSignal.timeout(10000),
    },
  );
  if (!response.ok) throw new Error(`基金接口返回 ${response.status}`);
  const text = await response.text();
  const name = text.match(/var fS_name\s*=\s*"([^"]+)"/)?.[1] || symbol;
  const code = text.match(/var fS_code\s*=\s*"(\d+)"/)?.[1];
  if (code !== symbol || name === symbol) {
    throw new FundNotFoundError("未找到对应基金，请检查六位场外基金代码");
  }
  const series = text.match(/Data_netWorthTrend\s*=\s*(\[[\s\S]*?\]);/)?.[1];
  if (!series) throw new Error(`基金 ${symbol} 暂无已公布净值`);
  const rows: NetValue[] = JSON.parse(series);
  return {
    name,
    rows: rows.filter((point) =>
      Number.isFinite(point.x) && Number.isFinite(point.y) && point.y > 0
    ),
  };
}

export function navDay(row: NetValue) {
  return new Date(row.x + 8 * 3600_000).toISOString().slice(0, 10);
}

async function fetchFundQuote(symbol: string, date?: string): Promise<Quote> {
  const { name, rows } = await fetchFundHistory(symbol);
  const row = rows.findLast((point) => !date || navDay(point) === date);
  const change = row?.equityReturn;
  return {
    symbol,
    name,
    kind: "fund",
    price: row?.y ?? null,
    changePercent: change != null &&
        String(change).trim() &&
        Number.isFinite(Number(change))
      ? Number(change)
      : null,
    quoteDate: row ? navDay(row) : null,
    source: "eastmoney",
  };
}

export function fetchQuotes(
  items: Array<{ symbol: string; kind: HoldingKind }>,
  date?: string,
) {
  return Promise.all(
    items.map((item) =>
      item.kind === "fund"
        ? fetchFundQuote(item.symbol, date)
        : fetchSecurityQuote(item.symbol, item.kind)
    ),
  );
}
