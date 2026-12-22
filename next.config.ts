// ABOUTME: Next.js build configuration — the security headers every route answers with.
// ABOUTME: Cloudflare adaptation happens separately, via open-next.config.ts.
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          // Framing only. A script policy would need a nonce on every inline
          // script Next emits, which these statically rendered pages cannot carry.
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          // Invite codes and session ids are in the path, and every poster is a
          // request to another origin.
          { key: "Referrer-Policy", value: "same-origin" },
          // No includeSubDomains: other hosts on the domain are not this app's to pin.
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
        ],
      },
    ];
  },
};

export default nextConfig;
