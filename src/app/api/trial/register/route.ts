import { NextResponse } from "next/server";
import { claimTrial } from "@/backend/services/trial";
import { clientIp, isRateLimited } from "@/backend/lib/rateLimit";

// Same reasoning and limit as request-otp — trial registration also sends
// a real WhatsApp/email trial-pass message (security audit, 2026-11-04).
const MAX_REQUESTS = 8;
const WINDOW_SECONDS = 60 * 60;

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const fullName = body?.fullName?.trim();
  const phone = body?.phone?.trim();
  const email = body?.email?.trim();
  const shift = body?.shift === "evening" ? "evening" : "morning";

  if (!fullName || !phone || !email) {
    return NextResponse.json(
      { status: "error", message: "Name, phone, and email are required." },
      { status: 400 }
    );
  }

  if (await isRateLimited("trial_register", clientIp(request), MAX_REQUESTS, WINDOW_SECONDS)) {
    return NextResponse.json(
      { status: "error", message: "Too many requests. Try again in a while." },
      { status: 429 }
    );
  }

  try {
    const result = await claimTrial({ fullName, phone, email, shift });
    return NextResponse.json(result);
  } catch (err) {
    console.error(err);
    return NextResponse.json({ status: "error", message: "Something went wrong. Please try again." }, { status: 500 });
  }
}
