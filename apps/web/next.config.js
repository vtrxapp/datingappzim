const withPWA = require('@ducanh2912/next-pwa').default({
  dest: 'public',
  disable: process.env.NODE_ENV === 'development',
  cacheOnFrontEndNav: true,
});

// NODE_ENV is always 'production' during `next build`, including local builds and CI
// (apps/web's own build step), so it can't tell us whether this is a real Vercel
// deployment. VERCEL is set by Vercel's build/runtime itself and nowhere else, so it's
// the right signal to require (and validate) API_PROXY_ORIGIN -- a silent fallback to
// localhost here would mean the deployed site simply can't reach the real API, and a
// plain http:// origin would mean auth cookies proxy over an unencrypted hop.
const apiProxyOrigin = process.env.API_PROXY_ORIGIN ?? 'http://localhost:4000';
if (process.env.VERCEL) {
  if (!process.env.API_PROXY_ORIGIN) {
    throw new Error('API_PROXY_ORIGIN must be set as a Vercel project environment variable.');
  }
  if (!apiProxyOrigin.startsWith('https://')) {
    throw new Error(`API_PROXY_ORIGIN must be an https:// URL on Vercel, got: ${apiProxyOrigin}`);
  }
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  transpilePackages: ['shared'],
  async rewrites() {
    // Proxy same-origin so the browser never sees the API's real domain. The API and
    // web app are on different registrable domains in production (vercel.app vs
    // onrender.com); a cookie set across that boundary is a third-party cookie, which
    // Safari, Firefox strict mode and Brave block outright regardless of SameSite --
    // verification succeeds but the session cookie never lands, bouncing the user
    // straight back to the phone entry screen. Routing requests through our own
    // origin makes the auth cookie genuinely first-party everywhere.
    return [{ source: '/api/:path*', destination: `${apiProxyOrigin}/api/:path*` }];
  },
  images: {
    // Cloudflare R2 (and local dev storage) serve already-compressed images;
    // remotePatterns is intentionally permissive for MVP and should be
    // tightened to the real R2 public hostname before production launch.
    remotePatterns: [
      { protocol: 'http', hostname: 'localhost' },
      { protocol: 'https', hostname: '**' },
    ],
  },
};

module.exports = withPWA(nextConfig);
