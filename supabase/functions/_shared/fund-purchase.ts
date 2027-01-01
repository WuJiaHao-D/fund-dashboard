import { fetchFundHistory, navDay } from "./eastmoney-quotes.ts";

export type PurchaseInput = {
  symbol: string;
  amount: string;
  initialGain?: string;
  existing?: boolean;
};

export type Purchase = {
  symbol: string;
  name: string;
  amount: number;
  initialGain: number;
  openingValue: number;
} & (
  | {
    status: "pending";
    purchaseDate: string;
    afterCutoff: boolean;
    navDate: null;
    costPrice: null;
    quantity: null;
  }
  | {
    status: "confirmed";
    purchaseDate: null;
    afterCutoff: null;
    navDate: string;
    costPrice: number;
    quantity: number;
    previousPrice: number | null;
    changePercent: number | null;
  }
);

export class PurchaseError extends Error {}

const CLIENT_SUPPLIED_PRICING_FIELDS = [
  "items",
  "kind",
  "quantity",
  "costPrice",
  "name",
  "purchaseDate",
  "afterCutoff",
  "navDate",
  "fee",
] as const;

export function hasClientSuppliedPricingFields(
  input: Record<string, unknown>,
) {
  return CLIENT_SUPPLIED_PRICING_FIELDS.some((key) => key in input);
}

function cents(value: unknown) {
  if (typeof value !== "string" && typeof value !== "number") return NaN;
  const raw = String(value).trim();
  if (!/^[+-]?\d{1,10}(?:\.\d{1,2})?$/.test(raw)) return NaN;
  const [yuan, fen = ""] = raw.replace(/^[+-]/, "").split(".");
  return (raw.startsWith("-") ? -1 : 1) *
    (Number(yuan) * 100 + Number(fen.padEnd(2, "0")));
}

export async function calculatePurchase(input: PurchaseInput): Promise<Purchase> {
  const { symbol, existing = false } = input;
  if (
    typeof symbol !== "string" || !/^\d{6}$/.test(symbol) ||
    typeof existing !== "boolean"
  ) {
    throw new PurchaseError("请填写六位场外基金代码并核对录入方式");
  }
  const amount = cents(input.amount);
  const gain = cents(input.initialGain === undefined ? "0" : input.initialGain);
  if (!(amount > 0)) {
    throw new PurchaseError("买入本金须大于 0，最多保留两位小数");
  }
  if (!Number.isFinite(gain)) {
    throw new PurchaseError("持有收益请填写正数、负数或 0，最多保留两位小数");
  }
  if (amount + gain <= 0) {
    throw new PurchaseError("本金加持有收益后，当前持有金额须大于 0");
  }
  const beijing = new Date(Date.now() + 8 * 3600_000);
  const today = beijing.toISOString().slice(0, 10);
  const { name, rows } = await fetchFundHistory(symbol);
  if (
    /^(159|51[0-8]|56|58)/.test(symbol) ||
    (/ETF/i.test(name) && !/联接|连接/.test(name))
  ) {
    throw new PurchaseError("仅支持场外基金，请核对是否填写了场内 ETF 代码");
  }
  const index = rows.findLastIndex((point) => navDay(point) <= today);
  if (index < 0) {
    throw new PurchaseError("暂无可用的基金净值，请核对基金代码");
  }
  const order = {
    symbol,
    name,
    amount: amount / 100,
    initialGain: gain / 100,
    openingValue: (amount + gain) / 100,
  };

  if (gain === 0 && !existing) {
    return {
      ...order,
      status: "pending",
      purchaseDate: today,
      afterCutoff: beijing.getUTCHours() >= 15,
      navDate: null,
      costPrice: null,
      quantity: null,
    };
  }

  const row = rows[index];
  const nav = Math.round(row.y * 1_000_000);
  if (nav <= 0 || nav / 1_000_000 !== row.y) {
    throw new PurchaseError("净值精度异常，请核对基金");
  }
  const units = Number(
    (BigInt(amount + gain) * BigInt(10_000_000_000) +
      BigInt(Math.floor(nav / 2))) / BigInt(nav),
  );
  if (!Number.isSafeInteger(units) || units < 1) {
    throw new PurchaseError("计算份额超出范围，请核对本金和收益");
  }
  const change = row.equityReturn;
  return {
    ...order,
    status: "confirmed",
    purchaseDate: null,
    afterCutoff: null,
    navDate: navDay(row),
    costPrice: row.y,
    quantity: units / 1_000_000,
    previousPrice: rows[index - 1]?.y ?? null,
    changePercent: change != null &&
        String(change).trim() &&
        Number.isFinite(Number(change))
      ? Number(change)
      : null,
  };
}
