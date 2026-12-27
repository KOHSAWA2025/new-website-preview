import type { NextConfig } from 'next'

const dev = process.env.NODE_ENV !== 'production'

const csp = [
  "default-src 'self'",
  // Next.js writes small inline scripts for hydration. No third-party script is allowed.
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  `connect-src 'self'${dev ? ' ws:' : ''}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ')

/** Addresses of the previous website. */
const moved: [string, string][] = [
  ['/about', '/company'],
  ['/platform', '/engine'],
  ['/capabilities', '/engine'],
  ['/technology', '/engine'],
  ['/technology/virtual-cell', '/drug-discovery'],
  ['/systems', '/engine'],
  ['/systems/security', '/security'],
  ['/systems/biological', '/drug-discovery'],
  ['/systems/biological/virtual-cell', '/drug-discovery'],
  ['/systems/financial', '/engine'],
  ['/systems/supply', '/engine'],
  ['/systems/public', '/engine'],
  ['/use-cases', '/drug-discovery'],
]

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
  turbopack: { root: import.meta.dirname },
  outputFileTracingIncludes: { '/api/inquiries': ['./content/**/*', './public/brand/logo-email.png'] },
  async redirects() {
    return moved.map(([source, destination]) => ({ source, destination, permanent: true }))
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: csp },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
        ],
      },
    ]
  },
}

export default config
