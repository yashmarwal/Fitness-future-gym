import { NextResponse, after } from "next/server";
import { getMemberSession } from "@/backend/auth/session";
import { logWorkout } from "@/backend/services/workouts";
import { awardWorkoutXp } from "@/backend/services/muscleProgress";
import { checkAndRecordPr } from "@/backend/services/personalRecords";
import { checkAndAwardBadges } from "@/backend/services/badges";

export async function POST(request: Request) {
  const session = await getMemberSession();
  if (!session) {
    return NextResponse.json({ status: "error", message: "Not signed in." }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const exerciseName = body?.exerciseName?.trim();
  const sets = Number(body?.sets);
  const reps = Number(body?.reps);
  const weightKg = body?.weightKg ? Number(body.weightKg) : undefined;
  const durationMinutes = body?.durationMinutes ? Number(body.durationMinutes) : undefined;
  // A duration-type exercise (cycling, running, plank… see exerciseLogType
  // in exerciseLibrary.ts) sends durationMinutes instead of sets/reps — the
  // frontend form decides which to send based on the exercise picked.
  // Older/other callers (Beast Mode, Playground) that still always send
  // sets/reps keep working exactly as before: this only takes the duration
  // branch when a real duration was actually sent.
  const isDurationEntry = Number.isFinite(durationMinutes) && (durationMinutes as number) > 0;

  if (!exerciseName || (!isDurationEntry && (!sets || !reps))) {
    return NextResponse.json(
      { status: "error", message: "Exercise, and either sets/reps or a duration, are required." },
      { status: 400 }
    );
  }

  try {
    await logWorkout(
      session.memberId,
      isDurationEntry
        ? { exerciseName, sets: 1, reps: 0, durationMinutes }
        : { exerciseName, sets, reps, weightKg }
    );
    await awardWorkoutXp(session.memberId, exerciseName, isDurationEntry ? 1 : sets).catch(() => {});
    // Checked against the per-set weight/reps just logged, not sets*reps —
    // a PR is "heaviest weight for that many reps," never blocks or fails
    // the log itself (checkAndRecordPr swallows its own errors). Skipped
    // entirely for a duration entry — its weight/reps are a placeholder,
    // not a real lift, so there's nothing honest to record a PR against.
    const pr = isDurationEntry ? null : await checkAndRecordPr(session.memberId, exerciseName, weightKg, reps).catch(() => null);
    // Deferred via after() — registered AFTER both XP and PR writes above
    // are already awaited/committed, so the badge check still reads
    // up-to-date numbers even though it runs post-response. No reason to
    // make the member wait on a handful of extra queries before their set
    // is confirmed logged.
    after(() => checkAndAwardBadges(session.memberId).catch(() => {}));
    return NextResponse.json({ status: "ok", pr });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ status: "error", message: "Something went wrong." }, { status: 500 });
  }
}
