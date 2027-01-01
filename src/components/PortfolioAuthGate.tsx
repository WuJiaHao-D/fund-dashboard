import { useCallback, useState } from "react";
import {
  clearPortfolioToken,
  getPortfolioToken,
  storePortfolioToken,
} from "@/lib/portfolio-session";
import { callFunction } from "@/lib/supabase-functions";
import PortfolioPanel from "./PortfolioPanel";

export default function PortfolioAuthGate() {
  const [token, setToken] = useState<string | null>(() => getPortfolioToken());
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const lock = useCallback(() => {
    clearPortfolioToken();
    setToken(null);
  }, []);

  async function unlock(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await callFunction<{ token: string }>(
        "portfolio-session",
        {
          method: "POST",
          body: JSON.stringify({ password }),
        },
      );
      storePortfolioToken(result.token);
      setToken(result.token);
      setPassword("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "密码验证失败");
    } finally {
      setBusy(false);
    }
  }

  if (token) {
    return (
      <>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm shadow-sm">
          <span className="text-slate-600">私人看板已解锁</span>
          <button
            type="button"
            onClick={lock}
            className="rounded-lg border border-slate-200 px-3 py-1.5 text-slate-600 hover:bg-slate-50"
          >
            锁定看板
          </button>
        </div>
        <PortfolioPanel onUnauthorized={lock} />
      </>
    );
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-lg font-semibold">输入访问密码</h2>
      <p className="mt-2 text-sm leading-6 text-slate-500">
        输入共用访问密码后查看持仓。无需用户名、邮箱或注册。
      </p>
      <form
        onSubmit={unlock}
        className="mt-5 flex max-w-xl flex-col gap-3 sm:flex-row sm:items-end"
      >
        <label className="min-w-0 flex-1 text-sm text-slate-700">
          访问密码
          <input
            required
            autoFocus
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="mt-1.5 block w-full rounded-lg border border-slate-200 px-3 py-2 outline-none focus:border-cyan-600 focus:ring-2 focus:ring-cyan-100"
          />
        </label>
        <button
          disabled={busy}
          className="rounded-lg bg-slate-950 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {busy ? "验证中…" : "解锁"}
        </button>
      </form>
      {error && (
        <p role="alert" className="mt-3 text-sm text-rose-600">
          {error}
        </p>
      )}
      <p className="mt-4 text-xs leading-5 text-slate-500">
        连续输错会暂时锁定入口。解锁状态只保留在当前浏览器标签页，关闭标签页后需要重新输入。
      </p>
    </section>
  );
}
