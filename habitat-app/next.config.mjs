// next.config.mjs
import { dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
    // Disabled because react-leaflet's MapContainer can't tolerate the dev-only
    // double-mount React Strict Mode does: Leaflet throws "Map container is
    // already initialized" on the second mount. No effect on production builds.
    reactStrictMode: false,
    // Required for mongoose to work correctly in App Router server components
    serverExternalPackages: ['mongoose'],
    // Next.js upgrade notices for agents: only for security advisories
    experimental: {
      agentUpgrade: 'security',
    },
    images: {
      remotePatterns: [
        {
          protocol: 'https',
          hostname: 'lh3.googleusercontent.com',
        },
        {
          protocol: 'https',
          hostname: 'res.cloudinary.com',
        },
      ],
    },
    // Turbopack is the default in Next.js 16 — set root to avoid false monorepo detection
    turbopack: {
      root: __dirname,
    },
    // Webpack config applies when running with --no-turbopack
    webpack: (config, { isServer }) => {
      if (!isServer) {
        config.resolve.fallback = {
          ...config.resolve.fallback,
          fs: false,
        };
      }
      config.module = {
        ...config.module,
        exprContextCritical: false,
      };
      return config;
    },
  };

export default nextConfig;