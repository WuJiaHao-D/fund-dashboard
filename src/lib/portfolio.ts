export type Holding = {
  id: string;
  symbol: string;
  name: string;
  fee: number | null;
  initialGain: number | null;
  purchaseDate: string | null;
  afterCutoff: boolean | null;
  price: number | null;
  previousPrice: number | null;
  changePercent: number | null;
  priceDate: string | null;
  fetchedAt: string | null;
} & (
  | { status: "pending"; amount: number; navDate: null; quantity: null; costPrice: null }
  | { status: "confirmed"; amount: number | null; navDate: string | null; quantity: number; costPrice: number }
);

export const lotCost = (lot: Holding) => lot.status === "pending" ? lot.amount : lot.amount ?? lot.quantity * lot.costPrice;

function sum<T>(rows: T[], value: (row: T) => number) {
  return rows.reduce((total, row) => total + value(row), 0);
}

// Value every new lot against its original balance and NAV. Never compound
// already rounded daily gains or apply a second return for an unchanged NAV.
type Confirmed = Extract<Holding, { status: "confirmed" }>;
function valuation(lots: Confirmed[], price: number, previous = 0) {
  const scaled = (value: number) => BigInt(Math.round(value * 1e6));
  const delta = scaled(price) - scaled(previous);
  const divisor = BigInt(1e10); // six-decimal shares × six-decimal NAV, converted to cents
  let total = BigInt(0);
  for (const lot of lots) {
    if (lot.initialGain == null || lot.amount == null) {
      total += scaled(lot.quantity) * delta;
    } else {
      const openingCents = Math.round(lot.amount * 100) + Math.round(lot.initialGain * 100);
      total += BigInt(openingCents) * delta * divisor / scaled(lot.costPrice);
    }
  }
  const absolute = total < 0 ? -total : total;
  const cents = Number((absolute + divisor / BigInt(2)) / divisor);
  return (total < 0 ? -cents : cents) / 100;
}

function moneySum<T>(rows: T[], value: (row: T) => number) {
  return sum(rows, row => Math.round(value(row) * 100)) / 100;
}

function summarizeFund(lots: Holding[]) {
  const confirmed = lots.filter(lot => lot.status === "confirmed");
  const pending = lots.filter(lot => lot.status === "pending");
  const quantity = sum(confirmed, lot => lot.quantity);
  const cost = moneySum(confirmed, lotCost);
  const quote = confirmed[0];
  const price = quote?.price ?? null;
  const date = quote?.priceDate ?? null;
  const priced = date && price !== null && confirmed.every(lot => lot.priceDate === date && lot.price === price);
  const value = priced ? valuation(confirmed, price) : null;
  const gain = value === null ? null : Math.round((value - cost) * 100) / 100;
  // A lot bought at today's NAV has no exposure to today's movement.
  const exposed = confirmed.filter(lot => date && lot.navDate && lot.navDate < date);
  let daily: number | null = null;
  if (priced && confirmed.every(lot => lot.navDate !== null)) {
    if (!exposed.length) daily = 0;
    else if (quote.previousPrice != null) daily = valuation(exposed, price, quote.previousPrice);
  }
  return {
    symbol: lots[0].symbol, name: lots[lots.length - 1].name,
    lots: [...lots].sort((a, b) => (b.purchaseDate ?? "").localeCompare(a.purchaseDate ?? "")),
    pending: moneySum(pending, lotCost), quantity, cost, value, gain, daily,
    average: quantity ? cost / quantity : null,
    rate: gain !== null && cost ? gain / cost * 100 : null,
    price: priced ? price : null, date: priced ? date : null,
    change: priced ? quote.changePercent : null, fetchedAt: priced ? quote.fetchedAt : null,
  };
}

export function summarizePortfolio(rows: Holding[]) {
  const groups = new Map<string, Holding[]>();
  for (const row of rows) {
    const lots = groups.get(row.symbol) ?? [];
    lots.push(row);
    groups.set(row.symbol, lots);
  }
  const funds = Array.from(groups.values(), summarizeFund);
  const held = funds.filter(fund => fund.quantity > 0);
  const pending = moneySum(funds, fund => fund.pending);
  const cost = moneySum(held, fund => fund.cost);
  const value = held.every(fund => fund.value !== null) ? moneySum(held, fund => fund.value!) : null;
  const gain = value === null ? null : Math.round((value - cost) * 100) / 100;
  const dates = new Set(held.map(fund => fund.date));
  const date = dates.size === 1 ? held[0].date : null;
  const daily = date && held.every(fund => fund.daily !== null) ? moneySum(held, fund => fund.daily!) : null;
  return { funds, pending, cost, value, gain, rate: gain !== null && cost ? gain / cost * 100 : null,
    daily, date, mixedDates: dates.size > 1 };
}
