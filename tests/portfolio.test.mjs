import assert from "node:assert/strict";
import test from "node:test";
import { summarizePortfolio } from "../src/lib/portfolio.ts";

const first = {
  id: "1", symbol: "021719", name: "示例", status: "confirmed",
  purchaseDate: "2026-12-29", navDate: "2026-12-29", quantity: 1000,
  costPrice: 2.5, amount: 2501, fee: 1, price: 2.6247,
  priceDate: "2026-12-31", previousPrice: 2.5977,
};
const added = { ...first, id: "2", amount: 2624.7, fee: 0, costPrice: 2.6247,
  purchaseDate: first.priceDate, navDate: first.priceDate };
const pending = { ...first, id: "3", status: "pending", amount: 1200,
  purchaseDate: "2027-01-01", navDate: null, quantity: null, costPrice: null,
  price: null, priceDate: null, previousPrice: null };

test("待确认金额独立统计，不产生持有亏损", () => {
  const p = summarizePortfolio([pending]);
  assert.equal(p.pending, 1200);
  assert.equal(p.cost, 0);
  assert.equal(p.gain, 0);
  assert.equal(p.daily, null);
  assert.equal(p.funds[0].average, null);
});

test("加仓按总金额与总份额计算成本，新份额不计当日涨幅", () => {
  const p = summarizePortfolio([first, added, pending]);
  assert.equal(p.funds.length, 1);
  assert.equal(p.funds[0].lots.length, 3);
  assert.equal(p.funds[0].lots[0].id, "3");
  assert.equal(p.funds[0].quantity, 2000);
  assert.equal(p.funds[0].average, 5125.7 / 2000);
  assert.equal(p.pending, 1200);
  assert.equal(p.gain, 123.7);
  assert.equal(p.rate, 123.7 / 5125.7 * 100);
  assert.equal(p.daily, 27);
  assert.equal(summarizePortfolio([added]).daily, 0);
});

test("缺少净值或日期不一致时不合计单日收益", () => {
  const other = { ...first, symbol: "110020", priceDate: "2026-12-30" };
  assert.equal(summarizePortfolio([first, other]).daily, null);
  assert.equal(summarizePortfolio([{...first, previousPrice: null}]).daily, null);
  assert.equal(summarizePortfolio([{...first, price: null}]).gain, null);
  assert.equal(summarizePortfolio([first, {...other, priceDate: first.priceDate}]).daily, 54);
});

test("负收益按分取整，不把四舍五入误差算进成本", () => {
  const p = summarizePortfolio([{...first, quantity: 1, amount: 2.5, price: 2.425, previousPrice: 2.5}]);
  assert.equal(p.daily, -0.08);
  assert.equal(p.value, 2.43);
  assert.equal(p.gain, -0.07);
});

for (const [initialGain, expectedDaily, expectedGain, expectedValue] of [
  [100, 110, 210, 1210],
  [-10, 99, 89, 1089],
  [0, 100, 100, 1100],
]) {
  test(`本金 1000，已有收益 ${initialGain}，净值上涨 10% 后单日收益 ${expectedDaily}`, () => {
    const opening = { ...first, initialGain, amount: 1000, fee: 0, purchaseDate: null,
      navDate: "2026-12-30", priceDate: "2026-12-30", costPrice: 2.543, price: 2.543,
      quantity: Number(((1000 + initialGain) / 2.543).toFixed(6)) };
    const before = summarizePortfolio([opening]);
    assert.equal(before.value, 1000 + initialGain);
    assert.equal(before.daily, 0);
    assert.equal(before.gain, initialGain);
    const next = { ...opening, price: 2.7973, previousPrice: 2.543, priceDate: "2026-12-31" };
    const after = summarizePortfolio([next]);
    assert.equal(after.cost, 1000);
    assert.equal(after.daily, expectedDaily);
    assert.equal(after.gain, expectedGain);
    assert.equal(after.value, expectedValue);
    assert.deepEqual(summarizePortfolio([next]), after);
    const more = summarizePortfolio([next, { ...added, initialGain: 0, amount: 1000, costPrice: 2.7973,
      quantity: 357.49, price: 2.7973, previousPrice: 2.543 }]);
    assert.equal(more.gain, expectedGain);
    assert.equal(more.daily, expectedDaily);
    assert.equal(more.value, expectedValue + 1000);
    const following = summarizePortfolio([{ ...next, previousPrice: 2.7973, price: 3.07703, priceDate: "2027-01-04" }]);
    assert.equal(following.daily, expectedValue / 10);
    assert.equal(following.value, Math.round(expectedValue * 110) / 100);
  });
}
