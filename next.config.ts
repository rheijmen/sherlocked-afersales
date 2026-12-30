import type { NextConfig } from "next";

// Build identity for the footer and the service worker cache name (no secrets).
const BUILD_SHA = (process.env.VERCEL_GIT_COMMIT_SHA ?? "").slice(0, 7) || "dev";
const BUILD_TIME = new Date().toISOString();

const nextConfig: NextConfig = {
  reactStrictMode: true,
  env: { NEXT_PUBLIC_BUILD_SHA: BUILD_SHA, NEXT_PUBLIC_BUILD_TIME: BUILD_TIME },
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
      {
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'; connect-src 'self' https:" }, // the worker re-fetches CDN photos; a CDN redirect must not be blocked
        ],
      },
    ];
  },
};

export default nextConfig;
