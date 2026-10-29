import Link from "next/link";
import { CALORIE_METHOD_NOTE } from "@/frontend/lib/calorieBurn";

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
      className="flex items-center gap-1 bg-surface-container-low border border-surface-variant/50 rounded-full pl-3.5 pr-2 py-2 shadow-soft hover:border-primary-container/50 transition-colors mb-6"
    >
      <span className="flex items-center gap-1.5 shrink-0">
        <span className="material-symbols-outlined text-base leading-none text-primary-container">local_fire_department</span>
        <span className="font-label text-xs font-bold text-on-surface tabular-nums">{kcal.toLocaleString("en-IN")}</span>
        <span className="font-label text-[9px] uppercase tracking-wide text-tertiary">Burned</span>
      </span>

      {takenKcal !== null && (
        <>
          <span className="w-px h-3.5 bg-surface-variant shrink-0 mx-1.5" aria-hidden="true" />
          <span className="flex items-center gap-1.5 shrink-0">
            <span className="material-symbols-outlined text-base leading-none text-secondary">restaurant</span>
            <span className="font-label text-xs font-bold text-on-surface tabular-nums">{takenKcal.toLocaleString("en-IN")}</span>
            <span className="font-label text-[9px] uppercase tracking-wide text-tertiary">Taken</span>
          </span>
        </>
      )}

      <span className="flex-1 min-w-2" aria-hidden="true" />

      <span className="flex items-center gap-0.5 shrink-0 font-label text-[9px] uppercase tracking-wider text-primary-container">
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
