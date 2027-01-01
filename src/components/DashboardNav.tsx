import { Link, useLocation } from "react-router-dom";

const pages = [
  { href: "/", label: "担保比例", icon: "M3 3v18h18M6 15l5-6 4 4 6-8" },
  { href: "/portfolio", label: "场外基金持仓", icon: "M4 6h15a2 2 0 0 1 2 2v11H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2l12-2v4M21 11h-5a2 2 0 0 0 0 4h5" },
];

export default function DashboardNav() {
  const { pathname } = useLocation();
  const normalizedPathname =
    pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;

  return (
    <aside className="flex flex-col gap-4 rounded-2xl bg-slate-950 p-3 text-white sm:flex-row sm:items-center sm:justify-between lg:sticky lg:top-6 lg:h-[calc(100dvh-3rem)] lg:w-60 lg:shrink-0 lg:flex-col lg:items-stretch lg:justify-start lg:gap-10 lg:overflow-y-auto lg:rounded-3xl lg:p-5">
      <div className="flex items-center gap-3 px-2">
        <div className="grid size-9 place-items-center rounded-xl bg-cyan-400 font-bold text-slate-950">F</div>
        <div>
          <div className="font-semibold">Fund Watch</div>
          <div className="text-xs text-slate-400">市场监控面板</div>
        </div>
      </div>
      <nav aria-label="看板导航" className="grid grid-cols-2 gap-2 text-sm lg:grid-cols-1">
        {pages.map(({ href, label, icon }) => {
          const active = normalizedPathname === href;
          return (
            <Link
              key={href}
              to={href}
              aria-current={active ? "page" : undefined}
              className={`flex items-center justify-center gap-2 rounded-xl px-2 py-3 transition-colors focus-visible:outline-2 focus-visible:outline-cyan-300 sm:px-4 lg:justify-start lg:gap-3 ${active
                ? "bg-white/10 font-medium text-cyan-300"
                : "text-slate-300 hover:bg-white/5 hover:text-white"}`}
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" className="size-[18px] shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d={icon} />
              </svg>
              {label}
            </Link>
          );
        })}
      </nav>
      <div className="mt-auto hidden px-2 text-xs leading-5 text-slate-400 lg:block">
        数据来源<br />东方财富公开行情接口
      </div>
    </aside>
  );
}
