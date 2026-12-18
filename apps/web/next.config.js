const withPWA = require('@ducanh2912/next-pwa').default({
  dest: 'public',
  disable: process.env.NODE_ENV === 'development',
  cacheOnFrontEndNav: true,
  // Our rules run first; a rule reusing a default rule's cacheName replaces it.
  extendDefaultRuntimeCaching: true,
  workboxOptions: {
    runtimeCaching: [
      {
        // The default 'apis' rule caches GET /api/* for 24h and serves the cached
        // copy whenever the network takes >10s, which a sleeping API always does:
        // stale account data, and on a shared phone, someone else's. Never cache it.
        urlPattern: ({ sameOrigin, url }) => sameOrigin && url.pathname.startsWith('/api/'),
        handler: 'NetworkOnly',
        method: 'GET',
        options: { cacheName: 'apis' },
      },
      {
        // Supabase Auth / data endpoints must always hit the network (the default
        // 'cross-origin' rule would otherwise cache GETs such as /auth/v1/user).
        urlPattern: ({ url }) => /^\/(auth|rest)\/v1\//.test(url.pathname),
        handler: 'NetworkOnly',
        options: { cacheName: 'supabase-api' },
      },
    ],
  },
});

// NODE_ENV is always 'production' during `next build`, including local builds and CI
// (apps/web's own build step), so it can't tell us whether this is a real Vercel
// deployment. VERCEL is set by Vercel's build/runtime itself and nowhere else, so it's
// the right signal to require (and validate) API_PROXY_ORIGIN -- a silent fallback to
// localhost here would mean the deployed site simply can't reach the real API, and a
// plain http:// origin would mean bearer tokens proxy over an unencrypted hop.
const apiProxyOrigin = process.env.API_PROXY_ORIGIN ?? 'http://localhost:4000';
if (process.env.VERCEL) {
  for (const name of ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY']) {
    if (!process.env[name]) {
      throw new Error(`${name} must be set as a Vercel project environment variable (Supabase Auth).`);
    }
  }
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
    // Proxy same-origin so the browser never talks to the API's real domain: no
    // CORS preflight on every authenticated call, and the API's host can change
    // without a frontend release.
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
