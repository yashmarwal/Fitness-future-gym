import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Baseline security headers (security audit, 2026-11-04) — none of these
  // affect SEO (Google's crawlers ignore them entirely; Lighthouse's own
  // SEO/best-practices audits score having them positively, not negatively)
  // and none restrict anything this site itself embeds (X-Frame-Options
  // only controls whether OTHER sites can iframe these pages, not whether
  // this site can embed the Google Maps iframe on /location). Deliberately
  // NOT including a Content-Security-Policy here — that needs careful,
  // tested allowlisting of every inline script/font/image source this app
  // actually uses (Google Fonts, WhatsApp-hosted images, Supabase, etc.),
  // and a misconfigured CSP breaks the page outright rather than degrading
  // gracefully, so it's a separate, dedicated follow-up rather than
  // bundled into this safe, additive change.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
        ],
      },
    ];
  },
};

export default nextConfig;
