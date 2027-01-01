const EASTMONEY_MARGIN_URL =
  "https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPTA_WEB_MARGIN_DAILYTRADE&columns=ALL&source=WEB&client=WEB&sortColumns=STATISTICS_DATE&sortTypes=-1&pageNumber=1&pageSize=500";

export type EastmoneyMarginPoint = {
  trade_date: string;
  average_ratio: number;
};

type EastmoneyResponse = {
  success?: boolean;
  result?: {
    data?: Array<{
      STATISTICS_DATE?: string;
      AVG_GUARANTEE_RATIO?: number | string | null;
    }>;
  } | null;
};

export async function fetchEastmoneyMaintenanceMargin(): Promise<
  EastmoneyMarginPoint[]
> {
  const response = await fetch(EASTMONEY_MARGIN_URL, {
    signal: AbortSignal.timeout(15000),
    headers: { "User-Agent": "Mozilla/5.0 FundWatch/1.0" },
  });
  if (!response.ok) throw new Error(`东方财富接口返回 ${response.status}`);

  const payload = (await response.json()) as EastmoneyResponse;
  if (!payload.success || !payload.result?.data) {
    throw new Error("东方财富接口没有返回有效数据");
  }

  const points = payload.result.data
    .flatMap((row) => {
      const date = row.STATISTICS_DATE?.slice(0, 10);
      const ratio = Number(row.AVG_GUARANTEE_RATIO);
      return date &&
          /^\d{4}-\d{2}-\d{2}$/.test(date) &&
          Number.isFinite(ratio) &&
          ratio > 0
        ? [{ trade_date: date, average_ratio: ratio }]
        : [];
    })
    .sort((a, b) => a.trade_date.localeCompare(b.trade_date));
  if (!points.length) {
    throw new Error("东方财富未返回有效的维持担保比例");
  }
  return points;
}
