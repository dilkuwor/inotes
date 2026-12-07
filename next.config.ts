import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Self-contained server bundle for the Docker image.
  output: 'standalone',
  devIndicators: false,
  // Let an iPad on the local network load the dev server (http://192.168.68.x:3000).
  allowedDevOrigins: ['192.168.68.*'],
};

export default nextConfig;
