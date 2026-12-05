"use client";

import { DownloadSimple } from "@phosphor-icons/react";
import { useDashboardLocale } from "@/lib/i18n";

export function DashboardHeader({
  hoursTranslated,
  totalCost,
}: {
  hoursTranslated: number;
  totalCost: string;
}) {
  const { t } = useDashboardLocale();

  return (
    <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
      <div>
        <p className="text-xs font-sans font-medium text-neutral-400 mb-1">
          {t.overview}
        </p>
        <h1 className="text-4xl lg:text-5xl font-sans font-bold text-white tracking-tight leading-none">
          {t.dashboard}
        </h1>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <div className="liquid-glass px-4 py-2 rounded-full border border-white/10 text-xs text-neutral-300 font-medium">
          <span className="text-neutral-400 mr-2">{t.totalUsage}:</span>
          <span>
            {hoursTranslated}h {t.hoursTranslated} · ₹{totalCost} {t.spent}
          </span>
        </div>
        <a
          href="/api/sessions/export"
          className="liquid-glass px-4 py-2 rounded-full border border-white/10 text-xs font-semibold text-white hover:bg-white/10 hover:border-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-saffron active:scale-[0.98] transition-colors flex items-center gap-2 cursor-pointer"
          download
        >
          <DownloadSimple className="w-3.5 h-3.5" />
          {t.exportData}
        </a>
      </div>
    </div>
  );
}
