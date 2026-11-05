import { NextResponse } from "next/server";
import { getMemberSession } from "@/backend/auth/session";
import { savePushSubscription } from "@/backend/services/pushNotifications";

// The browser hands back this endpoint, never the member directly — but
// nothing stops a crafted request from sending any URL here, and the
// server later POSTs to whatever's stored (every fee-reminder/birthday/
// broadcast push) with no way to see where it actually went. Allowlisting
// the real push services' hostnames closes that off (security audit,
// 2026-11-04) without touching any genuine subscription, since every real
// browser's Push API only ever returns one of these.
const ALLOWED_PUSH_HOSTS = [
  "fcm.googleapis.com", // Chrome, Edge, Opera, Samsung Internet, Brave
  "updates.push.services.mozilla.com", // Firefox
  "web.push.apple.com", // Safari
];

function isAllowedPushEndpoint(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== "string") return false;
  try {
    const url = new URL(endpoint);
    return url.protocol === "https:" && ALLOWED_PUSH_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`));
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  const session = await getMemberSession();
  if (!session) {
    return NextResponse.json({ status: "error", message: "Not signed in." }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const endpoint = body?.endpoint;
  const keys = body?.keys;
  if (!isAllowedPushEndpoint(endpoint) || !keys?.p256dh || !keys?.auth) {
    return NextResponse.json({ status: "error", message: "Invalid subscription." }, { status: 400 });
  }

  try {
    await savePushSubscription(session.memberId, { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } });
    return NextResponse.json({ status: "ok" });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ status: "error", message: "Could not save subscription." }, { status: 500 });
  }
}
