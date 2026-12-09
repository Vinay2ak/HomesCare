import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The badge covers the mobile tab bar. Errors still open their overlay.
  devIndicators: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
