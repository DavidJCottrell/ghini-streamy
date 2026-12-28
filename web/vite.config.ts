import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// The server refuses changes when Origin and Host differ, so the proxy leaves Host alone.
const server = { target: process.env.GHINI_SERVER ?? 'http://localhost:8787', changeOrigin: false };

export default defineConfig({
  plugins: [react()],
  build: { target: 'safari16.4' },
  server: {
    // Listen on the network too, so a phone on the same Wi-Fi can open the development version.
    host: true,
    proxy: { '/api': server, '/stream': server, '/download': server },
  },
  test: { environment: 'jsdom', include: ['test/**/*.test.{ts,tsx}'], setupFiles: ['test/setup.ts'] },
});
