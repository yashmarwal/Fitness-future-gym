"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import AdminModal from "@/frontend/components/admin/AdminModal";

const TABS = [
  { href: "/", label: "Home", icon: "home" },
  { href: "/programs", label: "Programs", icon: "fitness_center" },
  { href: "/membership", label: "Passes", icon: "badge" },
  { href: "/dashboard", label: "Dashboard", icon: "dashboard" },
  { href: "/calculator", label: "Calc", icon: "calculate" },
];

export default function MobileTabBar() {
  const pathname = usePathname();
  const router = useRouter();
  // The Dashboard tab is reachable from a visitor who isn't logged in at
  // all — the route itself already redirects an unauthenticated tap to
  // /login, but that reads as a dead end to someone who was just browsing
  // and has no account. Asking first gives a non-member an actual answer
  // ("this is for members") instead of a surprise login wall. A member
  // just taps through — /dashboard's own session check (dashboard/layout.tsx)
  // still gates the real thing, this is only a friendlier front door.
  const [gateStep, setGateStep] = useState<"ask" | "not-a-member" | null>(null);
  // Exact-match only (sub-routes don't highlight a tab) — same behavior as
  // before, just now also driving the sliding pill's position instead of a
  // plain boolean per tab.
  const activeIndex = TABS.findIndex((tab) => tab.href === pathname);

  return (
    <>
      <nav className="xl:hidden fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-4 right-4 z-50">
        <div className="relative grid grid-cols-5 bg-surface-container-lowest/95 backdrop-blur-md border border-surface-variant/50 rounded-full shadow-soft-lg px-1 py-1">
          {/* Same sliding-pill treatment as the dashboard's tab bar (see
              DashboardTabBar.tsx) — `left`/`width` as percent of the parent so
              it lands on the right column regardless of container width. */}
          {activeIndex >= 0 && (
            <span
              aria-hidden="true"
              className="absolute top-1 bottom-1 rounded-full bg-primary-container/15 transition-[left] duration-300 ease-out"
              style={{ left: `calc(${activeIndex} * 20% + 0.25rem)`, width: "calc(20% - 0.5rem)" }}
            />
          )}
          {TABS.map((tab) => {
            const isActive = pathname === tab.href;
            // Only intercept the tap when they're not already somewhere
            // inside /dashboard — already being there means the session
            // check already passed, so asking again would be pointless.
            const needsGate = tab.href === "/dashboard" && !pathname.startsWith("/dashboard");
            return (
              <Link
                key={tab.href}
                href={tab.href}
                aria-current={isActive ? "page" : undefined}
                onClick={
                  needsGate
                    ? (e) => {
                        e.preventDefault();
                        setGateStep("ask");
                      }
                    : undefined
                }
                className={`relative z-10 flex flex-col items-center justify-center gap-0.5 py-2 transition-colors ${
                  isActive ? "text-primary-container" : "text-on-surface-variant hover:text-on-surface"
                }`}
              >
                <span className="material-symbols-outlined text-xl leading-none">
                  {tab.icon}
                </span>
                <span className="font-label-sm text-[10px] uppercase tracking-wider">
                  {tab.label}
                </span>
              </Link>
            );
          })}
        </div>
      </nav>

      {gateStep && (
        <AdminModal title="Dashboard Access" icon="dashboard" onClose={() => setGateStep(null)}>
          {gateStep === "ask" ? (
            <div className="flex flex-col gap-4">
              <p className="font-body text-sm text-on-surface">Are you a Fitness Future Gym member?</p>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => router.push("/dashboard")}
                  className="flex-1 rounded-xl bg-primary-container text-on-primary-container font-label text-xs uppercase tracking-wider font-bold px-4 py-3 shadow-soft transition-colors hover:bg-primary-container/90"
                >
                  Yes, I&apos;m a Member
                </button>
                <button
                  type="button"
                  onClick={() => setGateStep("not-a-member")}
                  className="flex-1 rounded-xl bg-surface-container text-on-surface font-label text-xs uppercase tracking-wider font-bold px-4 py-3 transition-colors hover:bg-surface-container-high"
                >
                  No
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-3 text-center py-2">
              <span className="w-12 h-12 rounded-full flex items-center justify-center bg-white/6 text-tertiary">
                <span className="material-symbols-outlined text-2xl leading-none">lock</span>
              </span>
              <p className="font-body text-sm text-on-surface">
                The dashboard is for Fitness Future Gym members only.
              </p>
              <Link
                href="/membership"
                onClick={() => setGateStep(null)}
                className="mt-1 rounded-xl bg-primary-container text-on-primary-container font-label text-xs uppercase tracking-wider font-bold px-5 py-3 shadow-soft transition-colors hover:bg-primary-container/90"
              >
                See Membership Plans
              </Link>
            </div>
          )}
        </AdminModal>
      )}
    </>
  );
}
