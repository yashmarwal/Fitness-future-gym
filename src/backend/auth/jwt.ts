import "server-only";
import { SignJWT, jwtVerify } from "jose";

export type MemberSession = { role: "member"; memberId: string; membershipNumber: string };
export type AdminSession = { role: "admin"; adminId: string; username: string };

// 5 years, and slid forward on every dashboard visit (see proxy.ts) — as
// long as a member returns at least once every 5 years, they're never
// logged out. That's "permanent" in practice without issuing a literal
// non-expiring token (which JWTs/`jose` don't support cleanly anyway).
// Lives here (not session.ts) because this file has no `next/headers`
// dependency, so it's safe to import from Middleware (`proxy.ts`), unlike
// session.ts which uses the Server-Component-only `cookies()` API.
export const MEMBER_SESSION_SECONDS = 60 * 60 * 24 * 365 * 5;

// Same "effectively permanent, slid forward on every visit" treatment as
// the member session (see proxy.ts) — admin used to expire after a fixed
// 12 hours with no renewal, which logged staff out overnight or across a
// short break away from the panel. Also lives here rather than session.ts
// for the same reason: proxy.ts (Middleware) can't import next/headers.
export const ADMIN_SESSION_SECONDS = 60 * 60 * 24 * 365 * 5;

function getSecretKey() {
  const secret = process.env.SESSION_SECRET;
  if (!secret) {
    // Fails loudly instead of silently signing/verifying every session with
    // a hardcoded, publicly-known fallback string — that fallback used to
    // apply unconditionally, which would have meant anyone could forge a
    // valid admin or member session the moment this var went missing from
    // production config (security audit, 2026-11-04). Local dev without the
    // var set still gets the fallback, with a loud warning, so `npm run dev`
    // keeps working out of the box.
    if (process.env.NODE_ENV === "production") {
      throw new Error("SESSION_SECRET is not set — refusing to sign or verify sessions in production.");
    }
    console.warn(
      "SESSION_SECRET is not set — using an insecure development fallback. Set it before deploying."
    );
  }
  return new TextEncoder().encode(secret ?? "dev-only-insecure-fitness-future-secret");
}

export async function signSession(
  payload: MemberSession | AdminSession,
  expiresInSeconds: number
): Promise<string> {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${expiresInSeconds}s`)
    .sign(getSecretKey());
}

export async function verifySession<T>(token: string): Promise<T | null> {
  try {
    const { payload } = await jwtVerify(token, getSecretKey());
    return payload as T;
  } catch {
    return null;
  }
}
