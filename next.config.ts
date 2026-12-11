import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  compiler: { styledComponents: true },
  // Recorded API responses for the offline demo mode (?demo=1), read from disk by /api/report.
  outputFileTracingIncludes: { "/api/report": ["./fixtures/demo-*/**/*"] },
};

export default nextConfig;
