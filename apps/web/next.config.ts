import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Workspace packages ship TypeScript source.
  transpilePackages: ['@dwelldesk/assistant', '@dwelldesk/core', '@dwelldesk/ui', '@dwelldesk/db'],
  poweredByHeader: false,
  // ID uploads (1.8) are at most 5 MB; the form posts the file to a server action.
  experimental: { serverActions: { bodySizeLimit: '6mb' } },
  // Read from disk when a resident's PDF is made.
  outputFileTracingIncludes: {
    '/owner/residents/[tenancyId]/pdf': ['./assets/fonts/*.ttf'],
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Permissions-Policy', value: 'camera=(self), geolocation=(), microphone=()' },
        ],
      },
      {
        // Residents' links and WhatsApp buttons carry a secret code: never cache, never index.
        source: '/(t|j|w)/:token*',
        headers: [
          { key: 'Cache-Control', value: 'private, no-store' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
        ],
      },
    ];
  },
};

export default nextConfig;
