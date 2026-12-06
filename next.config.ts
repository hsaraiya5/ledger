import type { NextConfig } from "next";

// Scripts stay 'unsafe-inline' because nonces would make every page dynamic (no partial prefetching). Everything else
// is pinned: only Plaid Link and, on previews, the Vercel toolbar load from elsewhere.
const dev = process.env.NODE_ENV === "development";
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""} https://cdn.plaid.com https://vercel.live`,
  "style-src 'self' 'unsafe-inline' https://vercel.live",
  "img-src 'self' data: blob: https://vercel.live https://vercel.com",
  "font-src 'self' https://vercel.live https://assets.vercel.com",
  "connect-src 'self' https://*.plaid.com https://vercel.live wss://ws-us3.pusher.com",
  "frame-src https://cdn.plaid.com https://vercel.live",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "Content-Security-Policy", value: csp },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
      ],
    }];
  },
  // Brokerage was renamed Investments.
  async redirects() {
    return [
      { source: "/brokerage", destination: "/investments", permanent: true },
      { source: "/brokerage/:id", destination: "/investments/:id", permanent: true },
      // Cash moved onto Home.
      { source: "/cash", destination: "/", permanent: true },
    ];
  },
};

export default nextConfig;
