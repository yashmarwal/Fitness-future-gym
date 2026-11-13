"use client";

import { useState, type ReactNode } from "react";

export type AdminSectionTab = { id: string; label: string; icon: string; count: number; content: ReactNode };

// A generic segmented switcher for a page with a few differently-shaped
// lists (admin actions / messages / notifications on the Activity page) —
// all tabs stay mounted (just hidden), not unmounted on switch, since their
// content is plain server-fetched props with nothing to re-fetch or reset.
export default function AdminSectionTabs({ tabs }: { tabs: AdminSectionTab[] }) {
  const [active, setActive] = useState(tabs[0]?.id);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex gap-1.5 overflow-x-auto -mx-1 px-1 sm:mx-0 sm:px-0">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActive(tab.id)}
            className={`flex items-center gap-1.5 shrink-0 font-label text-xs uppercase font-bold px-3.5 py-2 rounded-full transition-colors whitespace-nowrap ${
              active === tab.id
                ? "bg-primary-container text-on-primary-container"
                : "bg-surface-container-low text-tertiary hover:text-on-surface"
            }`}
          >
            <span className="material-symbols-outlined text-sm leading-none">{tab.icon}</span>
            {tab.label}
            <span className={active === tab.id ? "opacity-80" : "opacity-60"}>({tab.count})</span>
          </button>
        ))}
      </div>

      {tabs.map((tab) => (
        <div key={tab.id} className={active === tab.id ? "" : "hidden"}>
          {tab.content}
        </div>
      ))}
    </div>
  );
}
