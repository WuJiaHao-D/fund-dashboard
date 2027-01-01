import { useEffect } from "react";
import PortfolioAuthGate from "@/components/PortfolioAuthGate";

export default function PortfolioPage() {
  useEffect(() => {
    document.title = "场外基金持仓 · Fund Watch";
  }, []);
  return (
    <>
      <header className="mb-6">
        <p className="text-sm font-medium text-cyan-600">PORTFOLIO</p>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight">
          场外基金持仓
        </h1>
        <p className="mt-2 text-sm text-slate-500">
          记录买入，查看持仓成本、每日收益与交易明细
        </p>
      </header>
      <PortfolioAuthGate />
    </>
  );
}
