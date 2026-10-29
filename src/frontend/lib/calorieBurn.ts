// Calories burned per logged set / per session — estimated, not measured
// (this app has no heart-rate or motion sensor data), but built from a real,
// published methodology rather than an invented number:
//
// kcal = MET x body weight (kg) x duration (hours)
//
// This is the standard energy-expenditure formula behind the Compendium of
// Physical Activities (Ainsworth et al.) — the same reference table the
// CDC, ACSM, and virtually every fitness tracker's "calories burned"
// calculator is ultimately built on. Two inputs this app actually has for
// real:
//   - body weight: the member's own entered weight (fitness_profile,
//     src/backend/services/fitnessProfile.ts) — never a placeholder default.
//     No profile yet = no number shown anywhere, rather than guessing.
//   - MET (effort tier): resistance-training rep range is the standard way
//     every strength program already classifies effort — 1-6 reps/set is
//     the universally-used "strength/near-max effort" range, matching the
//     Compendium's own "vigorous effort" free-weight/power-lifting/body-
//     building code (MET 6.0); above that is the Compendium's general
//     "multiple exercises, 8-15 reps, moderate effort" code (MET 3.5).
//
// Duration is the genuinely estimated input, since a logged set records
// sets/reps/weight, not a stopwatch — BUT every logged set does carry a real
// logged_at timestamp, which is a far better duration signal than guessing,
// and is what estimateSessionCalories (below) actually uses for anything
// with a sibling entry to compare against: the real gap since the previous
// set that day, capped at SESSION_GAP_CAP_SECONDS so a genuine break (or two
// sets logged hours apart) doesn't get counted as continuous effort. That
// real gap naturally includes the time between exercises — walking to the
// next station, loading plates, waiting for equipment — which a model built
// only from reps and rest-between-sets has no way to know about, and which
// is exactly what was making early totals read implausibly low. The one
// place with no sibling entry to measure from — a live preview of the set
// currently being typed into the log form, before it's submitted — falls
// back to a modeled estimate: ~3 seconds/rep (within the 0.5-8s range a 2015
// Schoenfeld et al. meta-analysis found produced similar hypertrophy
// outcomes) plus rest between sets from NSCA's published rest-interval
// guidance for that effort tier (strength/power: 2-5 min; hypertrophy/
// moderate: 30-90s) — see modeledEntrySeconds.
//
// Deliberately NOT a function of the external weight lifted: at this
// exercise duration, resistance-training energy cost is dominated by effort
// tier and time (what MET classification already captures), not by the
// mechanical work of the plates themselves — this is also why MET-based
// calculators never ask "how much weight" either. Heavier loads still show
// up indirectly, through lower reps pushing the set into the vigorous tier.
export const CALORIE_METHOD_NOTE =
  "Estimated from your logged sets, reps, body weight, and the real time between sets, using the MET energy-expenditure method (Compendium of Physical Activities) — the same standard behind most fitness trackers' calorie numbers. Not a wearable-measured figure.";

const SECONDS_PER_REP = 3;
const HEAVY_REP_THRESHOLD = 6; // reps at/below this = "strength" effort tier

const MET_HEAVY = 6.0; // Compendium: free-weight/power-lifting/body-building, vigorous effort
const MET_STANDARD = 3.5; // Compendium: resistance training, multiple exercises, 8-15 reps, moderate effort

const REST_SECONDS_HEAVY = 180; // NSCA strength/power rest guidance: 2-5 min
const REST_SECONDS_STANDARD = 60; // NSCA hypertrophy rest guidance: 30-90s

// Caps how much of a gap between two logged sets counts as active session
// time — long enough to cover a real transition between exercises (loading
// plates, walking to the next station, waiting for equipment), short enough
// that a genuine break (or two sets logged hours apart on the same day)
// doesn't get billed as continuous training.
const SESSION_GAP_CAP_SECONDS = 20 * 60;

export type LoggedSetInput = { sets: number; reps: number };
export type LoggedSessionEntry = LoggedSetInput & { loggedAt: string };

function metFor(entry: LoggedSetInput): number {
  return entry.reps <= HEAVY_REP_THRESHOLD ? MET_HEAVY : MET_STANDARD;
}

function modeledEntrySeconds(entry: LoggedSetInput): number {
  const heavy = entry.reps <= HEAVY_REP_THRESHOLD;
  const restSeconds = heavy ? REST_SECONDS_HEAVY : REST_SECONDS_STANDARD;
  const workSeconds = entry.sets * entry.reps * SECONDS_PER_REP;
  return workSeconds + Math.max(0, entry.sets - 1) * restSeconds;
}

/**
 * Calories for ONE set being filled into the log form, before it's
 * submitted — no sibling entries exist yet to measure a real gap from, so
 * this is the modeled-only estimate. Returns 0 for invalid/empty input.
 */
export function estimateSetCalories(input: LoggedSetInput & { memberWeightKg: number }): number {
  const { memberWeightKg } = input;
  if (!(input.sets > 0) || !(input.reps > 0) || !(memberWeightKg > 0)) return 0;
  return Math.round(metFor(input) * memberWeightKg * (modeledEntrySeconds(input) / 3600));
}

/**
 * Calories for a full session (e.g. "today"'s logged sets), using each
 * entry's real time since the previous entry when that's longer than its
 * own modeled set+rest time — see the file header for why. Order of the
 * returned perEntryKcal matches the order entries were passed in, not
 * chronological order.
 */
export function estimateSessionCalories(
  entries: LoggedSessionEntry[],
  memberWeightKg: number
): { totalKcal: number; perEntryKcal: number[] } {
  if (!(memberWeightKg > 0) || entries.length === 0) {
    return { totalKcal: 0, perEntryKcal: entries.map(() => 0) };
  }

  const chronological = entries
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => new Date(a.entry.loggedAt).getTime() - new Date(b.entry.loggedAt).getTime());

  const perEntryKcal = new Array(entries.length).fill(0);
  let totalKcal = 0;
  let prevTimeMs: number | null = null;

  for (const { entry, index } of chronological) {
    if (!(entry.sets > 0) || !(entry.reps > 0)) continue;
    const timeMs = new Date(entry.loggedAt).getTime();
    const gapSeconds = prevTimeMs != null ? Math.min(SESSION_GAP_CAP_SECONDS, Math.max(0, (timeMs - prevTimeMs) / 1000)) : 0;
    const effectiveSeconds = Math.max(modeledEntrySeconds(entry), gapSeconds);
    const kcal = metFor(entry) * memberWeightKg * (effectiveSeconds / 3600);
    perEntryKcal[index] = Math.round(kcal);
    totalKcal += kcal;
    prevTimeMs = timeMs;
  }

  return { totalKcal: Math.round(totalKcal), perEntryKcal };
}
