import "server-only";
import { getDb } from "@/backend/db/client";

// Shared, DB-backed rate limiter (security audit, 2026-11-04) — deliberately
// not a new service (Upstash/Redis). This app's actual traffic volume
// doesn't need one, and the existing Supabase connection already gives
// every serverless instance a consistent, shared view of recent hits, which
// an in-memory counter (reset per cold start, inconsistent across regions)
// would not. Loose by design: a count-then-insert, not a single atomic
// operation, so a handful of truly simultaneous requests from the same key
// could slip past the limit by one or two in the worst case — an accepted
// tradeoff for abuse/cost control, not a hard security boundary the way
// the OTP attempt-lockout (see otp.ts) needs to be.
const RATE_LIMIT_RETENTION_DAYS = 2;

/**
 * The caller's IP as Vercel's edge sees it. `x-forwarded-for`'s first entry
 * is the original client (Vercel appends its own hops after it). Falls back
 * to a fixed key rather than throwing if neither header is present (plain
 * `next dev`, or some other host) — rate limiting then applies globally
 * instead of per-caller, which is a safe direction to degrade in.
 */
export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return request.headers.get("x-real-ip") ?? "unknown";
}

/**
 * True if `key` already has `maxHits` or more hits under `bucket` within
 * the last `windowSeconds`. Read-only — does not record anything itself,
 * so callers control exactly what counts as a "hit" (see `recordHit`).
 *
 * Fails OPEN on any DB error (including the table not existing yet on a
 * database that hasn't run the migration — see schema.sql) — a broken
 * rate limiter must never be the reason a real login/signup/check-in
 * fails, same reasoning this app already applies to its other best-effort
 * checks (e.g. otp.ts's own fail-open attempt lockout).
 */
export async function checkRateLimit(bucket: string, key: string, maxHits: number, windowSeconds: number): Promise<boolean> {
  const db = getDb();
  const since = new Date(Date.now() - windowSeconds * 1000).toISOString();

  const { count, error } = await db
    .from("rate_limit_hits")
    .select("id", { count: "exact", head: true })
    .eq("bucket", bucket)
    .eq("key", key)
    .gte("created_at", since);

  if (error) {
    console.error(`[rateLimit] check failed for bucket "${bucket}":`, error.message);
    return false;
  }
  return (count ?? 0) >= maxHits;
}

/** Records one hit under `bucket`/`key`, counted by future `checkRateLimit` calls within whatever window they ask for. */
export async function recordHit(bucket: string, key: string): Promise<void> {
  const db = getDb();
  const { error } = await db.from("rate_limit_hits").insert({ bucket, key });
  if (error) console.error(`[rateLimit] record failed for bucket "${bucket}":`, error.message);
}

/**
 * Combined check-and-record for the common case: every call to the
 * protected action (successful or not — it still costs something, e.g. a
 * WhatsApp message sent, a check-in recorded) should count toward the
 * limit. Returns true (and does NOT record) once already at the limit, so
 * a blocked caller doesn't keep pushing their own window forward forever.
 */
export async function isRateLimited(bucket: string, key: string, maxHits: number, windowSeconds: number): Promise<boolean> {
  if (await checkRateLimit(bucket, key, maxHits, windowSeconds)) return true;
  await recordHit(bucket, key);
  return false;
}

export async function deleteOldRateLimitHits(): Promise<{ deleted: number }> {
  const db = getDb();
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - RATE_LIMIT_RETENTION_DAYS);

  const { data, error } = await db.from("rate_limit_hits").delete().lt("created_at", cutoff.toISOString()).select("id");
  if (error) throw new Error(`Failed to delete old rate limit hits: ${error.message}`);
  return { deleted: data?.length ?? 0 };
}
