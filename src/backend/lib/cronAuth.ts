import "server-only";
import { timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";

// Every cron route (src/app/api/cron/*) checks the same bearer token before
// doing anything — this was previously copy-pasted verbatim into all 11 of
// them. Returns the 401 response to return as-is when unauthorized, or null
// when the request is authorized to proceed.
//
// Two fixes over the original plain `!==` compare (security audit,
// 2026-11-04): an unset CRON_SECRET now always rejects, rather than
// template-literal-ing to the string "Bearer undefined" and accepting a
// request that literally sends that as its header; and the comparison
// itself is timing-safe, matching the same pattern already used correctly
// for the WhatsApp webhook signature check.
export function verifyCronRequest(request: Request): NextResponse | null {
  const secret = process.env.CRON_SECRET;
  const auth = request.headers.get("authorization");

  if (secret && auth) {
    const expected = Buffer.from(`Bearer ${secret}`);
    const actual = Buffer.from(auth);
    if (expected.length === actual.length && timingSafeEqual(expected, actual)) {
      return null;
    }
  }

  return NextResponse.json({ status: "error", message: "Unauthorized." }, { status: 401 });
}
