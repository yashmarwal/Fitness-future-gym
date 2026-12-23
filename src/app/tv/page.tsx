import type { Metadata } from "next";
import TvFeed from "@/frontend/components/tv/TvFeed";

// Gated in proxy.ts (member or admin session required) — meant to be opened
// once on a gym TV/display device, signed in as staff, and left running.
export const metadata: Metadata = {
  title: "Live — Fitness Future Gym",
  robots: { index: false, follow: false },
};

export default function TvPage() {
  return <TvFeed />;
}
