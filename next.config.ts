import type { NextConfig } from "next";

// Sent with every response (pages and /api). No script or style policy here:
// the app loads a CDN music font and builds blob workers, and a CSP for those
// needs its own pass. frame-ancestors only says who may embed the app: nobody.
const SECURITY_HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  // Ignored by browsers over plain http (local development).
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
  // The Docker image runs .next/standalone/server.js (see Dockerfile).
  output: "standalone",
  // The build type-checks the app, not the tests (see tsconfig.build.json).
  typescript: { tsconfigPath: "tsconfig.build.json" },
  // Load pg with Node's require instead of bundling it (optional native bindings).
  serverExternalPackages: ["pg"],
  // Migrations and seeds are read from disk at runtime (src/server/db/sql-root.ts),
  // which file tracing cannot see; include them in every server trace.
  outputFileTracingIncludes: {
    "/*": ["src/server/db/sql/**/*"],
  },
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
