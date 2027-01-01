import { Navigate, Route, Routes } from "react-router-dom";
import DashboardNav from "@/components/DashboardNav";
import MarginPage from "@/pages/MarginPage";
import PortfolioPage from "@/pages/PortfolioPage";

export default function App() {
  return (
    <div className="mx-auto flex max-w-[1440px] flex-col gap-6 px-4 py-4 text-slate-900 sm:px-6 sm:py-6 lg:flex-row lg:px-10">
      <DashboardNav />
      <main className="min-w-0 flex-1">
        <Routes>
          <Route path="/" element={<MarginPage />} />
          <Route path="/portfolio" element={<PortfolioPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}
