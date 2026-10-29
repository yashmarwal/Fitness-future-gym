import Link from "next/link";
import Image from "next/image";
import { CALORIE_METHOD_NOTE } from "@/frontend/lib/calorieBurn";

// Drop-shadow repeated on every text/icon span below — same treatment
// StatCard (Primitives.tsx) uses for its own image-backed tiles, so text
// stays readable over the photo regardless of which part of it lands behind
// a given word.
const TEXT_SHADOW = "drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]";

// "Calorie Meter" — a sleek, tappable pill (not a full card) shown on the
// dashboard home and the Log Workout page, so "today's burn vs. taken" is
// always one glance away without taking up a full card's worth of space.
// Tapping it opens the full breakdown at /dashboard/calories (ring, macros,
// meals). Only ever rendered by the caller when there's real body-weight
// data behind the burned figure (no fitness profile = no pill, never a
// guessed default weight) — takenKcal has no such dependency (a real food-
// log sum needs no profile), so it's shown whenever the caller has it,
// including 0, which is just true: nothing logged yet.
export default function CalorieBurnCard({ kcal, takenKcal }: { kcal: number; takenKcal: number | null }) {
  return (
    <Link
      href="/dashboard/calories"
      className="relative flex items-center gap-1 h-14 overflow-hidden rounded-full pl-4 pr-2.5 shadow-soft bg-black mb-6"
    >
      <Image
        src="/images/dashboard-stats/calorie-meter.png"
        alt=""
        fill
        sizes="100vw"
        priority
        className="object-cover pointer-events-none"
      />
      {/* Scrim so the pill's text reads cleanly over whichever part of the
          photo (bright food, dark background) sits behind it. */}
      <div className="absolute inset-0 bg-black/45" aria-hidden="true" />

      <span className="relative z-10 flex items-center gap-1.5 shrink-0">
        <span className={`material-symbols-outlined text-base leading-none text-primary-container ${TEXT_SHADOW}`}>
          local_fire_department
        </span>
        <span className={`font-label text-xs font-bold text-white tabular-nums ${TEXT_SHADOW}`}>{kcal.toLocaleString("en-IN")}</span>
        <span className={`font-label text-[9px] uppercase tracking-wide text-white/80 ${TEXT_SHADOW}`}>Burned</span>
      </span>

      {takenKcal !== null && (
        <>
          <span className="relative z-10 w-px h-3.5 bg-white/30 shrink-0 mx-1.5" aria-hidden="true" />
          <span className="relative z-10 flex items-center gap-1.5 shrink-0">
            <span className={`material-symbols-outlined text-base leading-none text-secondary ${TEXT_SHADOW}`}>restaurant</span>
            <span className={`font-label text-xs font-bold text-white tabular-nums ${TEXT_SHADOW}`}>
              {takenKcal.toLocaleString("en-IN")}
            </span>
            <span className={`font-label text-[9px] uppercase tracking-wide text-white/80 ${TEXT_SHADOW}`}>Taken</span>
          </span>
        </>
      )}

      <span className="relative z-10 flex-1 min-w-2" aria-hidden="true" />

      <span
        className={`relative z-10 flex items-center gap-0.5 shrink-0 font-label text-[9px] uppercase tracking-wider text-white ${TEXT_SHADOW}`}
      >
        Calorie Meter
        <span className="material-symbols-outlined text-sm leading-none">chevron_right</span>
      </span>
    </Link>
  );
}

/** The methodology line, shown once under wherever calorie numbers appear on a page. */
export function CalorieMethodNote() {
  return <p className="font-body text-[10px] text-outline/80 leading-relaxed mb-6">{CALORIE_METHOD_NOTE}</p>;
}
