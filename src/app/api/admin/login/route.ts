import { NextResponse } from "next/server";
import { loginAdmin } from "@/backend/services/adminAuth";
import { clientIp, checkRateLimit, recordHit } from "@/backend/lib/rateLimit";

// 5 WRONG attempts per 15 minutes per IP — the admin account is the single
// most privileged credential in this app, and there was previously no
// limit at all (security audit, 2026-11-04). Only failed attempts count,
// so logging in correctly from several devices in a row never trips this.
const MAX_ATTEMPTS = 5;
const WINDOW_SECONDS = 15 * 60;

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const username = body?.username?.trim();
  const password = body?.password;

  if (!username || !password) {
    return NextResponse.json({ status: "error", message: "Username and password are required." }, { status: 400 });
  }

  const ip = clientIp(request);
  if (await checkRateLimit("admin_login", ip, MAX_ATTEMPTS, WINDOW_SECONDS)) {
    return NextResponse.json(
      { status: "error", message: "Too many attempts. Try again in a few minutes." },
      { status: 429 }
    );
  }

  try {
    const result = await loginAdmin(username, password);
    if (result.status === "invalid") await recordHit("admin_login", ip);
    return NextResponse.json(result);
  } catch (err) {
    console.error(err);
    return NextResponse.json({ status: "error", message: "Something went wrong." }, { status: 500 });
  }
}
