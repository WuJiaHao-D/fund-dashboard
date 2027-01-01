import assert from "node:assert/strict";
import test from "node:test";
import {
  calculatePurchase,
  hasClientSuppliedPricingFields,
  PurchaseError,
} from "../supabase/functions/_shared/fund-purchase.ts";
import { FundNotFoundError } from "../supabase/functions/_shared/eastmoney-quotes.ts";

// Exercise only the remote NAV preview. No owner token or real holdings are needed.
async function preview(fields = {}) {
  return calculatePurchase({ symbol: "021719", amount: "1000", ...fields });
}

test("未填收益默认按新买入等待计价，自动记录北京时间", async () => {
  const p = await preview({});
  assert.equal(p.status, "pending");
  assert.equal(p.initialGain, 0);
  assert.equal(p.quantity, null);
  assert.equal(p.costPrice, null);
  assert.equal(p.navDate, null);
  assert.equal(p.amount, 1000);
  const now = new Date(Date.now() + 8 * 3600_000);
  assert.equal(p.purchaseDate, now.toISOString().slice(0, 10));
  assert.equal(p.afterCutoff, now.getUTCHours() >= 15);
});

test("历史盈利、亏损及零收益按最新净值建仓", async () => {
  for (const gain of ["+100", "-10", "0"]) {
    const p = await preview({ initialGain: gain, existing: gain === "0" });
    assert.equal(p.status, "confirmed");
    assert.equal(p.purchaseDate, null);
    assert.equal(p.openingValue, 1000 + Number(gain));
    assert.equal(p.initialGain, Number(gain));
    assert.ok(p.navDate && p.costPrice > 0);
    assert.ok(Math.abs(p.quantity - p.openingValue / p.costPrice) <= 0.00000051);
  }
});

test("允许场外联接基金，拒绝场内 ETF 和个股", async () => {
  await preview({ symbol: "110020" });
  for (const symbol of ["510300", "159915", "600519"]) {
    await assert.rejects(
      preview({ symbol }),
      (error) => error instanceof PurchaseError || error instanceof FundNotFoundError,
    );
  }
});

test("拒绝非正市值、金额精度错误及手工指定价格和日期", async () => {
  for (const fields of [
    { amount: "0" }, { amount: "1.001" }, { initialGain: "-1000" }, { initialGain: "-1001" },
    { initialGain: "1.005" }, { initialGain: "abc" }, { existing: "false" },
  ]) await assert.rejects(preview(fields), PurchaseError);
  for (const fields of [
    { quantity: 123 }, { costPrice: 2.5 }, { purchaseDate: "2026-12-31" }, { afterCutoff: true }, { fee: "1" },
  ]) assert.equal(hasClientSuppliedPricingFields(fields), true);
});
