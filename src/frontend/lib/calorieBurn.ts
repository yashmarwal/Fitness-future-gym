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
// Duration, for a full session (estimateSessionCalories), is the real
// elapsed time from the first logged set that day to the last — NOT the sum
// of individually-timed gaps between sets. An earlier version of this file
// did exactly that (treated the raw gap since the previous set as active
// training time, capped at 20 minutes), which has a real flaw: a member
// doesn't spend every second between sets lifting — they might take a call,
// chat, or scroll their phone, and that version counted all of it as burn
// time. The fix isn't to go back to timing each set in isolation either
// (sets*reps*tempo+rest alone is what undercounted the session in the first
// place, by ignoring time between exercises entirely) — it's to do what
// every real methodology for this actually does (confirmed against how
// ChatGPT itself describes computing it, which matches ACSM/Compendium
// guidance): take ONE real duration for the whole session, and apply ONE
// blended average MET across it. Published resistance-training MET values
// already assume a realistic mix of lifting and resting within that
// classification — they're session-average figures, not "continuous
// lifting only" figures — so layering a separately-measured rest estimate
// on top of them double-counts rest instead of fixing anything.
//
// The one place with no second timestamp to measure a real span from — a
// live preview of the set currently being typed into the log form, before
// it's submitted, or a session with only one logged entry — falls back to a
// modeled single-set estimate: ~3 seconds/rep (within the 0.5-8s range a
// 2015 Schoenfeld et al. meta-analysis found produced similar hypertrophy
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
  "Estimated from your logged sets, reps, body weight, and the real span of today's session, using the MET energy-expenditure method (Compendium of Physical Activities) — the same standard behind most fitness trackers' calorie numbers. Not a wearable-measured figure.";

const SECONDS_PER_REP = 3;
const HEAVY_REP_THRESHOLD = 6; // reps at/below this = "strength" effort tier

const MET_HEAVY = 6.0; // Compendium: free-weight/power-lifting/body-building, vigorous effort
const MET_STANDARD = 3.5; // Compendium: resistance training, multiple exercises, 8-15 reps, moderate effort

// ponytail: one blended MET for every duration-logged exercise (cycling,
// running, plank holds, team sports…) rather than a per-activity table —
// Compendium's own "moderate-to-vigorous general cardio" band. Good enough
// for an estimate shown next to a kcal number that's never wearable-measured
// anyway; split by activity if someone actually asks for per-sport accuracy.
const MET_DURATION_CARDIO = 6.0;

const REST_SECONDS_HEAVY = 180; // NSCA strength/power rest guidance: 2-5 min
const REST_SECONDS_STANDARD = 60; // NSCA hypertrophy rest guidance: 30-90s

// Upper bound on a single session's real span — two sets logged hours apart
// on the same calendar day are almost certainly two separate sessions, not
// one continuous workout, so the span between them shouldn't be billed as
// one long session.
const SESSION_SPAN_CAP_SECONDS = 3 * 60 * 60;

export type LoggedSetInput = { sets: number; reps: number; durationMinutes?: number | null };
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

function isDurationEntry(entry: LoggedSetInput): boolean {
  return entry.durationMinutes != null && entry.durationMinutes > 0;
}

/**
 * Calories for a duration-type exercise (cycling, running, a plank hold…) —
 * no sets/reps to model, just MET x body weight x real elapsed time. Returns
 * 0 for invalid/empty input.
 */
export function estimateDurationCalories(input: { durationMinutes: number; memberWeightKg: number }): number {
  if (!(input.durationMinutes > 0) || !(input.memberWeightKg > 0)) return 0;
  return Math.round(MET_DURATION_CARDIO * input.memberWeightKg * (input.durationMinutes / 60));
}

/**
 * Calories for ONE set being filled into the log form, before it's
 * submitted — no session to measure a real span from yet, so this is the
 * modeled-only estimate. Returns 0 for invalid/empty input.
 */
export function estimateSetCalories(input: LoggedSetInput & { memberWeightKg: number }): number {
  const { memberWeightKg } = input;
  if (isDurationEntry(input)) {
    return estimateDurationCalories({ durationMinutes: input.durationMinutes as number, memberWeightKg });
  }
  if (!(input.sets > 0) || !(input.reps > 0) || !(memberWeightKg > 0)) return 0;
  return Math.round(metFor(input) * memberWeightKg * (modeledEntrySeconds(input) / 3600));
}

/**
 * Calories for a full session (e.g. "today"'s logged sets): one real
 * duration (first logged set to last), one blended average MET (weighted by
 * each entry's modeled effort, so a session with more heavy/low-rep sets
 * skews toward the vigorous end). Per-entry figures are that session total
 * split proportionally by the same weighting — a breakdown of the real
 * total, not an independent measurement of each set. Order of the returned
 * perEntryKcal matches the order entries were passed in, not chronological
 * order. Falls back to estimateSetCalories' modeled estimate when there's
 * only one valid entry (no second timestamp to measure a span from).
 */
export function estimateSessionCalories(
  entries: LoggedSessionEntry[],
  memberWeightKg: number
): { totalKcal: number; perEntryKcal: number[] } {
  const perEntryKcal = new Array(entries.length).fill(0);
  if (!(memberWeightKg > 0) || entries.length === 0) {
    return { totalKcal: 0, perEntryKcal };
  }

  // Duration entries (cycling, running, a plank hold…) already carry a real
  // elapsed time, so each is costed on its own via estimateDurationCalories
  // and added straight into the total — the modeled-span/blended-MET
  // weighting below exists only to cover for sets/reps entries having no
  // real duration of their own, which doesn't apply here.
  let durationKcal = 0;
  const repsEntries: { entry: LoggedSessionEntry; index: number; weight: number }[] = [];
  entries.forEach((entry, index) => {
    if (isDurationEntry(entry)) {
      const kcal = estimateDurationCalories({ durationMinutes: entry.durationMinutes as number, memberWeightKg });
      perEntryKcal[index] = kcal;
      durationKcal += kcal;
    } else if (entry.sets > 0 && entry.reps > 0) {
      repsEntries.push({ entry, index, weight: modeledEntrySeconds(entry) });
    }
  });

  const totalWeight = repsEntries.reduce((sum, v) => sum + v.weight, 0);
  if (repsEntries.length === 0 || totalWeight <= 0) {
    return { totalKcal: Math.round(durationKcal), perEntryKcal };
  }

  if (repsEntries.length === 1) {
    const only = repsEntries[0];
    const kcal = estimateSetCalories({ ...only.entry, memberWeightKg });
    perEntryKcal[only.index] = kcal;
    return { totalKcal: Math.round(durationKcal + kcal), perEntryKcal };
  }

  const avgMet = repsEntries.reduce((sum, v) => sum + metFor(v.entry) * v.weight, 0) / totalWeight;

  const times = repsEntries.map((v) => new Date(v.entry.loggedAt).getTime());
  const spanSeconds = (Math.max(...times) - Math.min(...times)) / 1000;
  // Floor at the modeled total so a batch-logged session (everything entered
  // within seconds of each other, after the fact) doesn't collapse toward zero.
  const sessionSeconds = Math.min(SESSION_SPAN_CAP_SECONDS, Math.max(totalWeight, spanSeconds));

  const repsKcal = avgMet * memberWeightKg * (sessionSeconds / 3600);

  for (const v of repsEntries) {
    perEntryKcal[v.index] = Math.round(repsKcal * (v.weight / totalWeight));
  }

  return { totalKcal: Math.round(durationKcal + repsKcal), perEntryKcal };
}
