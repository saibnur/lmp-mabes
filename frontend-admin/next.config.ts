import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactCompiler: true,

  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "res.cloudinary.com",
      },
    ],
  },

  async headers() {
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
      "https://pay.google.com",
      "https://gwk.gopayapi.com",
    ];

    const scriptSrcParts = [
      "'self'",
      "'unsafe-eval'",
      "'unsafe-inline'",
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
      // Allow browser extensions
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
      "https://*.googleusercontent.com",
      "https://res.cloudinary.com",
      "https://*.cloudinary.com",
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
      `font-src 'self' https://fonts.gstatic.com chrome-extension: safari-extension:`,
      `worker-src blob:`,
    ].join("; ");

    return [
      {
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
