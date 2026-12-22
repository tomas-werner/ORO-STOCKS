const config = {
  devIndicators: false,
  poweredByHeader: false,
  serverExternalPackages: ['cloudinary', 'pg', 'exceljs', 'yauzl'],
  experimental: { cpus: 2 },
  async rewrites() {
    return [{ source: '/domaine.html', destination: '/' }]
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'same-origin' },
          { key: 'X-Frame-Options', value: 'DENY' },
          {
            key: 'Content-Security-Policy',
            value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'",
          },
          { key: 'Permissions-Policy', value: 'microphone=(), camera=(), geolocation=()' },
        ],
      },
    ]
  },
}
export default config
