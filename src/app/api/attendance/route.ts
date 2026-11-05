import { NextResponse } from "next/server";
import { checkInMember } from "@/backend/services/attendance";
import { clientIp, isRateLimited } from "@/backend/lib/rateLimit";

// This endpoint takes only a membership number with no session/device proof
// behind it — membership numbers are sequential and visible, so without a
// limit anyone could remotely check in any member (security audit,
// 2026-11-04; see the report for the real fix this needs — short-lived
// signed QR codes, or requiring the member's own session). 60/hour/IP is
// deliberately generous: a real front-desk device checking in many
// different real members through a busy day must never be the one that
// gets blocked — this only stops a fast, unattended enumeration script.
const MAX_CHECKINS = 60;
const WINDOW_SECONDS = 60 * 60;

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const membershipNumber = body?.membershipNumber?.trim();

  if (!membershipNumber) {
    return NextResponse.json(
      { status: "error", message: "Membership number is required." },
      { status: 400 }
    );
  }

  if (await isRateLimited("attendance_checkin", clientIp(request), MAX_CHECKINS, WINDOW_SECONDS)) {
    return NextResponse.json(
      { status: "error", message: "Too many check-in attempts. Try again in a while." },
      { status: 429 }
    );
  }

  try {
    const result = await checkInMember(membershipNumber);
    return NextResponse.json(result);
  } catch (err) {
    console.error(err);
    return NextResponse.json(
      { status: "error", message: "Something went wrong. Please try again." },
      { status: 500 }
    );
  }
}
