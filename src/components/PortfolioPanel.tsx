import { useEffect, useRef, useState } from "react";
import type { Purchase, PurchaseInput } from "@/lib/fund-purchase";
import { lotCost, summarizePortfolio, type Holding } from "@/lib/portfolio";
import { callFunction, FunctionError } from "@/lib/supabase-functions";

type Change = (PurchaseInput & { operation: "purchase"; id: string; expectedDate: string; expectedPrice: number | null; expectedCutoff: boolean | null })
  | { operation: "remove"; id: string };
const emptyForm = { symbol: "", amount: "", initialGain: "0", existing: false };
const percent = (n: number | null) => n === null ? "—" : (n > 0 ? "+" : "") + n.toFixed(2) + "%";
const tone = (n: number | null) => !n ? "neutral" : n > 0 ? "positive" : "negative";
const color = { neutral: "text-slate-800", positive: "text-emerald-600", negative: "text-rose-600" };
const navFormat = new Intl.NumberFormat("zh-CN", { minimumFractionDigits: 4, maximumFractionDigits: 6 });
const navText = (value: number) => "¥" + navFormat.format(value);
const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" });
const money = (value: number) => "¥" + value.toFixed(2);
const profitText = (n: number | null) => n === null ? "—" : (n >= 0 ? "+" : "−") + money(Math.abs(n));
const field = "mt-1.5 block w-full min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm";

async function portfolio(change: PurchaseInput & { operation: "preview" }, signal?: AbortSignal, onUnauthorized?: () => void): Promise<Purchase>;
async function portfolio(change?: Change, signal?: AbortSignal, onUnauthorized?: () => void): Promise<Holding[]>;
async function portfolio(change?: Change | (PurchaseInput & { operation: "preview" }), signal?: AbortSignal, onUnauthorized?: () => void) {
  try {
    const data = await callFunction<Purchase | Holding[]>("portfolio", {
      method: change ? "POST" : "GET",
      signal,
      body: change ? JSON.stringify(change) : undefined,
      requireAuth: true,
    });
    if (change?.operation === "preview" ? !data || Array.isArray(data) : !Array.isArray(data)) {
      throw new Error("持仓接口返回格式错误");
    }
    return data as Purchase | Holding[];
  } catch (error) {
    if (error instanceof FunctionError && (error.status === 401 || error.status === 403)) {
      onUnauthorized?.();
    }
    throw error;
  }
}

export default function PortfolioPanel({ onUnauthorized }: { onUnauthorized?: () => void }) {
  const [holdings, setHoldings] = useState<Holding[] | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [preview, setPreview] = useState<(Purchase & { id: string }) | null>(null);
  const [formError, setFormError] = useState("");
  const [hasLegacy, setHasLegacy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const revision = useRef(0);
  const amountInput = useRef<HTMLInputElement>(null);
  // Retain the same ID for a retry if the response is lost after the database commit.
  const purchaseId = useRef<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let due = 0;
    async function read() {
      if (Date.now() < due || controller.signal.aborted) return;
      const version = revision.current;
      due = Infinity;
      clearTimeout(timer);
      const started = Date.now();
      try {
        const rows = await portfolio(undefined, controller.signal, onUnauthorized);
        if (controller.signal.aborted) return;
        // Old browser lots have no order amounts or dates. Keep the originals untouched.
        try {
          const old = JSON.parse(localStorage.getItem("fund-watch-holdings") ?? "[]");
          setHasLegacy(Array.isArray(old) && old.some(lot => lot.kind === "fund" && !rows.some(row => row.id === lot.id)));
        } catch { /* Storage may be disabled. Cloud holdings are still available. */ }
        if (version === revision.current) {
          setHoldings(rows);
          setError("");
        }
      } catch (reason) {
        if (controller.signal.aborted) return;
        setError(reason instanceof Error ? reason.message : "持仓读取失败");
      }
      // Only re-read the database after the midnight job. No intraday price polling.
      const next = new Date(started);
      next.setUTCHours(16, 2, 0, 0);
      if (+next <= started) next.setUTCDate(next.getUTCDate() + 1);
      due = +next;
      timer = setTimeout(read, Math.max(0, due - Date.now()));
    }
    function resume() { if (!document.hidden) void read(); }
    void read();
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("pageshow", resume);
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("pageshow", resume);
    };
  }, [onUnauthorized, reload]);

  async function changeHoldings(change: Change) {
    revision.current++;
    setBusy(true);
    setError("");
    try {
      const rows = await portfolio(change);
      revision.current++;
      setHoldings(rows);
      if (change.operation === "purchase") {
        setPreview(null);
        setForm(emptyForm);
        setShowForm(false);
      }
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "未能保存持仓";
      if (change.operation === "purchase") {
        setFormError(message);
        setPreview(null);
      } else setError(message);
    } finally {
      setBusy(false);
    }
  }

  function edit(fields: Partial<typeof emptyForm>) {
    purchaseId.current = null;
    setForm({ ...form, ...fields });
    setPreview(null);
    setFormError("");
  }

  async function addHolding(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    const input = form;
    if (preview) {
      await changeHoldings({ ...input, operation: "purchase", id: preview.id,
        expectedDate: preview.navDate ?? preview.purchaseDate, expectedPrice: preview.costPrice, expectedCutoff: preview.afterCutoff });
      return;
    }
    setBusy(true);
    setFormError("");
    try {
      const result = await portfolio({ ...input, operation: "preview" });
      purchaseId.current ??= crypto.randomUUID();
      setPreview({ ...result, id: purchaseId.current });
    } catch (reason) {
      setFormError(reason instanceof Error ? reason.message : "净值查询失败，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  const { funds, cost, pending, value, gain, rate, daily, date, mixedDates } = summarizePortfolio(holdings ?? []);
  const today = holdings ? day.format(new Date()) : "";
  const yesterday = today ? new Date(Date.parse(today) - 86400000).toISOString().slice(0, 10) : "";
  const existing = form.existing || Number(form.initialGain) !== 0;
  const openingValue = Number(form.amount) + Number(form.initialGain);
  const dailyLabel = date === yesterday ? "昨日收益" : "最近交易日收益";

  return <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h2 className="text-lg font-semibold">我的持仓</h2>
        <p className="mt-1 text-sm text-slate-500">每天北京时间 00:00 同步净值，更新持有收益和待确认份额</p>
      </div>
      <button disabled={busy || !holdings} onClick={() => { setShowForm(!showForm); edit(emptyForm); }}
        className="rounded-xl bg-slate-950 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
        {showForm ? "取消添加" : "添加持仓"}
      </button>
    </div>
    {error && <p role="alert" className="mt-4 text-sm text-rose-600">{error}
      <button className="ml-3 underline" disabled={busy} onClick={() => setReload(n => n + 1)}>重新读取</button>
    </p>}
    {hasLegacy && <p className="mt-3 text-sm text-amber-700">本机仍有旧持仓，请按当前本金和持有收益补录。</p>}
    {showForm && <form onSubmit={addHolding} className="mt-5 rounded-xl bg-slate-50 p-4 text-sm text-slate-700">
      <fieldset disabled={busy} className="min-w-0">
        <div className="grid gap-3 sm:grid-cols-3">
          <label>基金代码
            <input required pattern="[0-9]{6}" inputMode="numeric" maxLength={6} placeholder="如 021719"
              value={form.symbol} onChange={e => edit({ symbol: e.target.value })} className={field} />
          </label>
          <label>买入金额（本金，元）
            <input ref={amountInput} required type="number" inputMode="decimal" min="0.01" max="9999999999.99" step="0.01" placeholder="仅填投入的本金"
              value={form.amount} onChange={e => edit({ amount: e.target.value })} className={field} />
          </label>
          <label>持有收益（元）
            <input required type="text" maxLength={14} placeholder="盈利填正数，亏损填负数"
              value={form.initialGain} onFocus={e => { if (e.target.value === "0") e.target.select(); }}
              onChange={e => edit({ initialGain: e.target.value, existing: false })} className={field} />
          </label>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-slate-500">新买入填 0，已有持仓填当前盈亏。加仓只填本次新增的本金和收益。</p>
          {Number(form.initialGain) === 0 && <details className="text-xs text-slate-600">
            <summary className="cursor-pointer">{form.existing ? "按已有持仓录入" : "零收益的已有持仓"}</summary>
            <label className="mt-2 flex items-center gap-2">
              <input type="checkbox" checked={form.existing} onChange={e => edit({ existing: e.target.checked })} />
              按最新已公布净值导入
            </label>
          </details>}
        </div>
        {Number(form.amount) > 0 && Number.isFinite(openingValue) && form.initialGain.trim() !== "" &&
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 font-medium">
            <span>{existing ? "本次持有金额" : "本次买入本金"} {money(openingValue)}</span>
            {existing && <span className={color[tone(Number(form.initialGain))]}>
              持有收益率 {percent(Number(form.initialGain) / Number(form.amount) * 100)}
            </span>}
          </div>}
      </fieldset>
      {preview && <div role="status" className="mt-4 rounded-lg border border-cyan-100 bg-white p-4">
        <div className="font-semibold text-slate-900">{preview.name} · {preview.symbol}</div>
        {preview.status === "pending" ? <div className="mt-2 text-amber-800">
          <strong>新买入 · 待确认 {money(preview.amount)}</strong>
          <p className="mt-1 text-xs">按北京时间 {preview.purchaseDate} {preview.afterCutoff ? "15:00 及以后" : "15:00 前"}录入，取{preview.afterCutoff ? "次日" : "当日"}起首个公布的净值计算份额。每天零点自动查询。</p>
        </div> : <>
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
            <span>已有持仓 · 基准日 {preview.navDate}</span>
            <span>基准净值 {navText(preview.costPrice)}</span>
            <span>估算份额 {preview.quantity.toFixed(2)} 份</span>
            <span>初始收益 {profitText(preview.initialGain)}</span>
          </div>
          <p className="mt-2 text-xs text-slate-500">请确认填写的收益已包含基准日的涨跌。后续收益按 {money(preview.openingValue)} 和基准日之后的净值变化计算。</p>
          {funds.some(fund => fund.symbol === preview.symbol) && <p className="mt-2 text-xs text-amber-700">
            这只基金已有记录，本次金额会合并计入，请勿重复录入。
          </p>}
        </>}
      </div>}
      {formError && <p role="alert" className="mt-3 text-sm text-rose-600">{formError}</p>}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-slate-500">系统自动记录时间。份额为估算值，以交易确认单为准。</p>
        <button disabled={busy} className="rounded-lg bg-cyan-700 px-4 py-2 font-medium text-white disabled:opacity-50">
          {preview ? (busy ? "保存中…" : preview.status === "pending" ? "保存为待确认" : "确认保存") : (busy ? "查询中…" : "预览持仓")}
        </button>
      </div>
    </form>}
    <div className="mt-5 grid grid-cols-2 gap-3 tabular-nums xl:grid-cols-4">
      <Metric label="持仓市值" value={holdings && value !== null ? money(value) : "—"} />
      <Metric label={dailyLabel} value={profitText(daily)} amount={daily} note={date} />
      <Metric label="持有收益" value={holdings ? profitText(gain) : "—"} amount={gain}
        note={rate === null ? null : "收益率 " + percent(rate)} />
      <Metric label="持仓成本" value={holdings ? money(cost) : "—"} />
    </div>
    {pending > 0 && <div className="mt-3 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900">
      <strong>待确认 {money(pending)}</strong> · 份额确定后计入持仓成本、市值与收益
    </div>}
    {holdings && value === null && <p className="mt-3 text-sm text-amber-700">部分持仓缺少有效净值，暂不汇总市值与收益。</p>}
    {value !== null && mixedDates && <p className="mt-3 text-sm text-amber-700">基金的最新净值日期不同，暂不合计单日收益。</p>}
    {!holdings && !error && <p className="mt-5 text-sm text-slate-500">正在读取持仓…</p>}
    {holdings && !showForm && !funds.length && <div className="mt-5 rounded-xl border border-dashed border-slate-300 p-10 text-center text-sm text-slate-500">
      还没有持仓，点击“添加持仓”记录买入。净值未公布也可以先保存。
    </div>}
    {funds.map(fund => <article key={fund.symbol} className="mt-4 rounded-xl border border-slate-200 text-sm tabular-nums">
      <div className="flex flex-wrap items-start justify-between gap-3 px-4 pt-4">
        <div>
          <h3 className="font-semibold text-slate-900">{fund.name}</h3>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span>{fund.symbol}</span>
            {fund.quantity > 0 && <span>{fund.quantity.toFixed(2)} 份</span>}
            {fund.pending > 0 && <span className="rounded bg-amber-50 px-2 py-1 text-amber-800">待确认 {money(fund.pending)}</span>}
          </div>
        </div>
        <div className="flex items-center gap-4">
          {fund.quantity > 0 && <div className="sm:text-right">
            <div>{fund.price === null ? "净值待更新" : <>净值 {navText(fund.price)} <span className={color[tone(fund.change)]}>{percent(fund.change)}</span></>}</div>
            <div className="mt-1 text-xs text-slate-500">{fund.date}
              {fund.fetchedAt && day.format(new Date(fund.fetchedAt)) !== today && " · 上次有效净值"}
            </div>
          </div>}
          <button disabled={busy || showForm} className="rounded-lg border border-cyan-200 px-3 py-1.5 text-sm font-medium text-cyan-800 hover:bg-cyan-50 disabled:opacity-50"
            onClick={() => {
              edit({ ...emptyForm, symbol: fund.symbol });
              setShowForm(true);
              requestAnimationFrame(() => amountInput.current?.focus());
            }}>加仓</button>
        </div>
      </div>
      {fund.quantity > 0 && <dl className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3 xl:grid-cols-6">
        <Figure label="市值" value={fund.value === null ? "—" : money(fund.value)} />
        <Figure label={fund.date === yesterday ? "昨日收益" : "最近交易日收益"} value={profitText(fund.daily)} amount={fund.daily} />
        <Figure label="持有收益" value={profitText(fund.gain)} amount={fund.gain} />
        <Figure label="持有收益率" value={percent(fund.rate)} amount={fund.rate} />
        <Figure label="持仓成本" value={money(fund.cost)} />
        <Figure label="平均成本价" value={fund.average === null ? "—" : navText(fund.average)} />
      </dl>}
      <details className={fund.quantity ? "" : "mt-3"}>
        <summary className="cursor-pointer rounded-b-xl bg-slate-50 px-4 py-3 text-xs font-medium text-slate-600">
          交易记录（{fund.lots.length} 笔）
        </summary>
        <ul className="divide-y divide-slate-100 px-4">
          {fund.lots.map(item => <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div>
              <div>{item.purchaseDate ?? "已有持仓导入"} · 本金 {money(lotCost(item))}</div>
              <div className="mt-1 text-xs text-slate-500">
                {item.purchaseDate === null && item.initialGain != null
                  ? <>导入收益 {profitText(item.initialGain)} · 导入市值 {money(lotCost(item) + item.initialGain)}</>
                  : <>
                    {item.afterCutoff !== null && (item.afterCutoff ? "15:00 及以后" : "15:00 前")}
                    {!!item.fee && " · 申购费 " + money(item.fee)}
                  </>}
              </div>
            </div>
            {item.status === "pending"
              ? <div className="text-amber-700">待确认 · 等待净值公布</div>
              : <div>
                <div>已计价 · {item.amount === null ? item.quantity : item.quantity.toFixed(2)} 份</div>
                <div className="mt-1 text-xs text-slate-500">{item.navDate} {item.purchaseDate ? "买入净值" : "基准净值"} {navText(item.costPrice)}</div>
              </div>}
            <button disabled={busy} aria-label={`删除 ${item.symbol} ${item.purchaseDate ?? ""} 买入记录`}
              onClick={() => {
                if (window.confirm(`删除 ${item.name} ${item.purchaseDate ?? ""} 的 ${money(lotCost(item))} 买入记录？`))
                  void changeHoldings({ operation: "remove", id: item.id });
              }} className="text-xs text-slate-500 hover:text-rose-600">删除</button>
          </li>)}
        </ul>
      </details>
    </article>)}
    <p className="mt-4 text-xs leading-5 text-slate-500">已有持仓从基准日后的净值变化开始计算收益。新买入从计价日之后开始计算，默认申购费为 0。暂未处理分红、拆分和赎回。数据来自东方财富，持仓保存在 Supabase。</p>
  </section>;
}

type FigureProps = { label: string; value: string; amount?: number | null };

function Figure({ label, value, amount = null }: FigureProps) {
  return <div>
    <dt className="text-xs text-slate-500">{label}</dt>
    <dd className={`mt-1 break-all font-medium ${color[tone(amount)]}`}>{value}</dd>
  </div>;
}

function Metric({ label, value, amount = null, note }: FigureProps & { note?: string | null }) {
  return <div className="rounded-xl bg-slate-50 p-4">
    <div className="text-xs text-slate-500">{label}</div>
    <div className={`mt-2 break-all text-lg font-semibold sm:text-xl ${color[tone(amount)]}`}>{value}</div>
    {note && <div className="mt-1 text-xs text-slate-500">{note}</div>}
  </div>;
}
