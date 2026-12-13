import type { NextConfig } from "next";
import { API_ADDRESS, COOKIE_PATHS } from "./src/lib/api-address";

const HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  // Links to a repair or a quote are secret, so other sites never see a full address.
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(self), microphone=(self), geolocation=(), browsing-topics=()",
  // Browsers only listen to this one over HTTPS.
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains",
};

const nextConfig: NextConfig = {
  // The badge covers the mobile tab bar. Errors still open their overlay.
  devIndicators: false,
  poweredByHeader: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // Content-Security-Policy is different on every page load: src/proxy.ts adds it.
  headers: async () => [
    {
      source: "/:path*",
      headers: Object.entries(HEADERS).map(([key, value]) => ({ key, value })),
    },
  ],
  rewrites: async () =>
    COOKIE_PATHS.map((name) => ({
      source: `/api/core/auth/${name}`,
      destination: `${API_ADDRESS}/api/core/auth/${name}`,
    })),
};

export default nextConfig;
