import Link from "next/link";
import { getMemberSession } from "@/backend/auth/session";
import { listTodaysFoodLogs } from "@/backend/services/nutrition";
import { listWorkoutLogs } from "@/backend/services/workouts";
import { getFitnessProfile } from "@/backend/services/fitnessProfile";
import { calculateBmiMacro } from "@/frontend/lib/bmiMacro";
import { estimateSessionCalories } from "@/frontend/lib/calorieBurn";
import { getIstDateString } from "@/frontend/lib/date";
import { CalorieMethodNote } from "@/frontend/components/dashboard/CalorieBurnCard";

const RING_R = 80;
const RING_C = 2 * Math.PI * RING_R;

// Food logs have no meal-type column (schema.sql) — this buckets today's
// real entries by the IST hour they were actually logged at, purely for
// grouping the list the way a member thinks about their day. The bucket
// name is inferred; the description and calories in every row are the
// member's own real logged data, never invented.
function istHourOf(iso: string): number {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Kolkata", hour: "numeric", hour12: false }).formatToParts(new Date(iso));
  return Number(parts.find((p) => p.type === "hour")?.value ?? "0") % 24;
}

function mealBucketFor(hour: number): "Breakfast" | "Lunch" | "Snack" | "Dinner" {
  if (hour >= 4 && hour < 11) return "Breakfast";
  if (hour >= 11 && hour < 16) return "Lunch";
  if (hour >= 16 && hour < 19) return "Snack";
  return "Dinner";
}

const MEAL_ORDER = ["Breakfast", "Lunch", "Snack", "Dinner"] as const;

export default async function CaloriesPage() {
  const session = await getMemberSession();
  const [todaysFood, allLogs, fitnessProfile] = await Promise.all([
    listTodaysFoodLogs(session!.memberId),
    listWorkoutLogs(session!.memberId, 400),
    getFitnessProfile(session!.memberId),
  ]);

  const todaysWorkoutLogs = allLogs.filter((log) => getIstDateString(new Date(log.loggedAt)) === getIstDateString());
  const consumedKcal = todaysFood.reduce((sum, f) => sum + f.calories, 0);
  const burnedKcal = fitnessProfile ? estimateSessionCalories(todaysWorkoutLogs, fitnessProfile.weightKg).totalKcal : 0;

  const macro = fitnessProfile ? calculateBmiMacro(fitnessProfile) : null;
  const goalKcal = macro?.targetCalories ?? null;
  // Net balance, not just a food budget: a workout earns back eating room,
  // same as the "eat back your exercise calories" model most calorie
  // trackers use — Left = (Goal + Burned) - Consumed.
  const adjustedGoalKcal = goalKcal != null ? goalKcal + burnedKcal : null;
  const leftKcal = adjustedGoalKcal != null ? adjustedGoalKcal - consumedKcal : null;
  const goalPct = adjustedGoalKcal ? Math.min(100, Math.round((consumedKcal / adjustedGoalKcal) * 100)) : 0;
  const ringOffset = RING_C * (1 - goalPct / 100);

  const totalProtein = todaysFood.reduce((sum, f) => sum + (f.proteinG ?? 0), 0);
  const totalCarbs = todaysFood.reduce((sum, f) => sum + (f.carbsG ?? 0), 0);
  const totalFat = todaysFood.reduce((sum, f) => sum + (f.fatG ?? 0), 0);

  const buckets = new Map<string, typeof todaysFood>();
  for (const food of todaysFood) {
    const bucket = mealBucketFor(istHourOf(food.loggedAt));
    const list = buckets.get(bucket);
    if (list) list.push(food);
    else buckets.set(bucket, [food]);
  }

  return (
    <div className="px-gutter-mobile lg:px-gutter-desktop py-8 max-w-2xl mx-auto">
      <h1 className="font-display text-2xl text-on-surface uppercase tracking-wide mb-2">Calories</h1>
      <p className="font-body text-sm text-tertiary mb-6">Today&apos;s balance — what you ate against what you burned.</p>

      {/* Balance — consumed / ring / burned, plus a goal bar when there's a real daily target to measure against. */}
      <div className="relative overflow-hidden card-corner-glow card-glow-border bg-surface-container-low border rounded-2xl p-5 mb-6">
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-col items-start gap-1 w-20">
            <span className="material-symbols-outlined text-xl leading-none text-secondary">restaurant</span>
            <p className="font-display text-2xl text-on-surface leading-none tabular-nums">{consumedKcal.toLocaleString("en-IN")}</p>
            <p className="font-label text-[9px] uppercase tracking-wider text-tertiary">Consumed</p>
          </div>

          <div className="relative w-40 h-40 shrink-0 flex items-center justify-center">
            <svg className="absolute inset-0 -rotate-90" viewBox="0 0 180 180" aria-hidden="true">
              <circle cx="90" cy="90" r={RING_R} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="10" />
              {goalKcal != null && (
                <circle
                  cx="90"
                  cy="90"
                  r={RING_R}
                  fill="none"
                  stroke="var(--color-primary-container)"
                  strokeWidth="10"
                  strokeLinecap="round"
                  strokeDasharray={RING_C}
                  strokeDashoffset={ringOffset}
                  style={{ filter: "drop-shadow(0 0 8px rgba(255,90,31,0.5))" }}
                />
              )}
            </svg>
            <div className="relative flex flex-col items-center text-center px-4">
              <span className="material-symbols-outlined text-lg leading-none text-primary-container mb-1">local_fire_department</span>
              {leftKcal != null ? (
                <>
                  <p className="font-display text-3xl text-on-surface leading-none tabular-nums">
                    {Math.abs(leftKcal).toLocaleString("en-IN")}
                  </p>
                  <p className="font-label text-[9px] uppercase tracking-wider text-tertiary mt-1">
                    {leftKcal >= 0 ? "Left To Eat" : "Over Budget"}
                  </p>
                </>
              ) : (
                <>
                  <p className="font-display text-2xl text-on-surface leading-none tabular-nums">{consumedKcal.toLocaleString("en-IN")}</p>
                  <p className="font-label text-[9px] uppercase tracking-wider text-tertiary mt-1">kcal Today</p>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-col items-end gap-1 w-20">
            <span className="material-symbols-outlined text-xl leading-none text-primary-container">local_fire_department</span>
            <p className="font-display text-2xl text-on-surface leading-none tabular-nums">{burnedKcal.toLocaleString("en-IN")}</p>
            <p className="font-label text-[9px] uppercase tracking-wider text-tertiary">Burned</p>
          </div>
        </div>

        {goalKcal != null ? (
          <>
            <div className="flex items-center gap-3 mt-5 bg-surface-container rounded-full pl-4 pr-1.5 py-1.5">
              <span className="font-label text-[10px] uppercase tracking-wider text-tertiary whitespace-nowrap">
                Goal: {goalKcal.toLocaleString("en-IN")} kcal
              </span>
              <div className="flex-1 h-2 bg-surface-container-high rounded-full overflow-hidden">
                <div className="h-full bg-primary-container rounded-full" style={{ width: `${goalPct}%` }} />
              </div>
              <span className="font-label text-[10px] font-bold text-primary-container pr-2 whitespace-nowrap">{goalPct}%</span>
            </div>
            {burnedKcal > 0 && (
              <p className="font-body text-[11px] text-tertiary mt-2">+{burnedKcal.toLocaleString("en-IN")} kcal earned from training</p>
            )}
          </>
        ) : (
          <p className="font-body text-xs text-tertiary mt-4">
            No daily calorie goal set yet —{" "}
            <Link href="/onboarding" className="text-primary-container underline">
              complete your fitness profile
            </Link>{" "}
            for a personalized target.
          </p>
        )}
      </div>

      {/* Macros */}
      {(totalProtein > 0 || totalCarbs > 0 || totalFat > 0) && (
        <div className="relative overflow-hidden card-corner-glow bg-surface-container-low shadow-soft rounded-2xl p-5 mb-6">
          <span className="font-label text-[10px] uppercase tracking-widest text-primary-container">Macronutrients</span>
          <div className="grid grid-cols-3 gap-3 mt-3">
            {[
              { label: "Protein", value: totalProtein, target: macro?.proteinGrams, color: "bg-primary-container" },
              { label: "Carbs", value: totalCarbs, target: macro?.carbsGrams, color: "bg-primary" },
              { label: "Fat", value: totalFat, target: macro?.fatsGrams, color: "bg-tertiary" },
            ].map((m) => (
              <div key={m.label} className="flex flex-col gap-1.5">
                <p className="font-body text-xs text-on-surface">
                  {m.label}{" "}
                  <span className="text-tertiary">
                    {Math.round(m.value)}
                    {m.target ? ` / ${m.target}g` : "g"}
                  </span>
                </p>
                <div className="h-1.5 w-full bg-surface-container-high rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full ${m.color}`}
                    style={{ width: `${m.target ? Math.min(100, Math.round((m.value / m.target) * 100)) : 100}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Burned — this app only has a real signal for logged workout sets
          (no wearable/step data), so this is one honest figure, not a
          wearable-style "workout + daily activity" split. */}
      {burnedKcal > 0 && (
        <Link
          href="/dashboard/workouts"
          className="relative overflow-hidden card-corner-glow bg-surface-container-low shadow-soft rounded-2xl p-5 mb-6 flex items-center gap-4 hover:border-primary-container/40 border border-transparent transition-colors"
        >
          <span className="w-12 h-12 rounded-xl flex items-center justify-center bg-primary-container/15 text-primary-container shrink-0">
            <span className="material-symbols-outlined text-2xl leading-none">fitness_center</span>
          </span>
          <div className="flex-1 min-w-0">
            <p className="font-label text-[10px] uppercase tracking-wider text-tertiary">Calories Burned — Workout</p>
            <p className="font-display text-2xl text-on-surface leading-none mt-1">{burnedKcal.toLocaleString("en-IN")} kcal</p>
          </div>
          <span className="font-label text-[9px] uppercase tracking-wider text-primary-container shrink-0 flex items-center gap-1">
            See Sets
            <span className="material-symbols-outlined text-sm leading-none">chevron_right</span>
          </span>
        </Link>
      )}

      {/* Meals */}
      {todaysFood.length === 0 ? (
        <div className="flex flex-col items-center gap-2 text-center bg-surface-container-low/60 border border-dashed border-surface-variant rounded-2xl px-6 py-10 shadow-soft mb-6">
          <span className="material-symbols-outlined text-3xl text-outline">restaurant</span>
          <p className="font-body text-sm text-tertiary max-w-xs">Nothing logged yet today.</p>
        </div>
      ) : (
        <div className="flex flex-col gap-4 mb-6">
          {MEAL_ORDER.filter((name) => buckets.has(name)).map((name) => (
            <div key={name} className="bg-surface-container-low shadow-soft rounded-2xl border border-surface-variant/40 overflow-hidden">
              <div className="px-5 py-3 border-b border-surface-variant/40">
                <span className="font-label text-xs uppercase tracking-widest text-primary-container">{name}</span>
              </div>
              <div className="flex flex-col divide-y divide-surface-variant/40">
                {buckets.get(name)!.map((food) => (
                  <div key={food.id} className="flex items-center gap-3 px-5 py-3">
                    <span className="material-symbols-outlined text-lg text-primary-container leading-none shrink-0">restaurant</span>
                    <p className="flex-1 min-w-0 font-body text-sm text-on-surface truncate">{food.description}</p>
                    <p className="font-display text-base text-primary-container tabular-nums shrink-0">{food.calories} kcal</p>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      <Link
        href="/dashboard/nutrition"
        className="flex items-center justify-center gap-2 font-label text-xs uppercase font-bold px-4 py-3.5 rounded-2xl border border-dashed border-primary-container/50 text-primary-container hover:bg-surface-container-low transition-colors mb-6"
      >
        <span className="material-symbols-outlined text-base leading-none">add</span>
        Log A Meal
      </Link>

      {burnedKcal > 0 && <CalorieMethodNote />}
    </div>
  );
}
