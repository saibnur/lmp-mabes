import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  reactCompiler: true,

  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "res.cloudinary.com",
      },
    ],
  },

  async redirects() {
    return [
      {
        source: "/",
        has: [{ type: "host", value: "lmp-user.vercel.app" }],
        destination: "https://lmp.my.id/",
        permanent: true,
      },
      {
        source: "/:path((?!api(?:/|$)|_next(?:/|$)|favicon\\.ico$).+)",
        has: [{ type: "host", value: "lmp-user.vercel.app" }],
        destination: "https://lmp.my.id/:path",
        permanent: true,
      },
    ];
  },

  async headers() {
    // --- Midtrans Snap domain list ---
    // Includes both sandbox and production domains
    const midtransScriptDomains = [
      "https://app.sandbox.midtrans.com",
      "https://app.midtrans.com",
      "https://api.sandbox.midtrans.com",
      "https://api.midtrans.com",
      "https://snap-assets.al-pc-id-b.cdn.gtflabs.io",
    ];

    const midtransConnectDomains = [
      "https://api.sandbox.midtrans.com",
      "https://api.midtrans.com",
    ];

    const midtransFrameDomains = [
      "https://app.sandbox.midtrans.com",
      "https://app.midtrans.com",
      // Google Pay & GoPay popup frames
      "https://pay.google.com",
      "https://gwk.gopayapi.com",
    ];

    // --- CSP Directives ---
    const scriptSrcParts = [
      "'self'",
      // REQUIRED: Midtrans Snap SDK uses eval() internally
      "'unsafe-eval'",
      // REQUIRED: Next.js needs 'unsafe-inline' in both dev & production
      // for hydration scripts and chunk loading
      "'unsafe-inline'",
      // GoPay container SDK
      "https://gwk.gopayapi.com",
      ...midtransScriptDomains,
    ];

    const connectSrcParts = [
      "'self'",
      // Firebase Firestore & Auth
      "https://*.googleapis.com",
      "https://*.firebaseio.com",
      "wss://*.firebaseio.com",
      // Cloudinary upload & canvas KTA PNG export
      "https://api.cloudinary.com",
      "https://res.cloudinary.com",
      // Midtrans payment API
      ...midtransConnectDomains,
      // Backend API on Vercel
      "https://*.vercel.app",
      // Allow browser extensions (prevents noisy console errors)
      "chrome-extension:",
      "safari-extension:",
    ];

    const frameSrcParts = ["'self'", ...midtransFrameDomains];

    const imgSrcParts = [
      "'self'",
      "data:",
      "blob:",
      "https://*.googleapis.com",
      "https://*.gstatic.com",
      // Google profile avatars
      "https://*.googleusercontent.com",
      // Cloudinary CDN for uploaded media (berita, profiles, KTA, etc.)
      "https://res.cloudinary.com",
      "https://*.cloudinary.com",
      // Allow browser extensions
      "chrome-extension:",
      "safari-extension:",
    ];

    const cspValue = [
      `default-src 'self'`,
      `script-src ${scriptSrcParts.join(" ")}`,
      `connect-src ${connectSrcParts.join(" ")}`,
      `frame-src ${frameSrcParts.join(" ")}`,
      `img-src ${imgSrcParts.join(" ")}`,
      `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com`,
      // chrome-extension: and safari-extension: allow browser extension fonts
      // to load without polluting the console with CSP errors
      `font-src 'self' https://fonts.gstatic.com chrome-extension: safari-extension:`,
      `worker-src blob:`,
    ].join("; ");

    return [
      {
        // Apply to all routes
        source: "/(.*)",
        headers: [
          {
            key: "Content-Security-Policy",
            value: cspValue,
          },
        ],
      },
    ];
  },
};

export default nextConfig;
