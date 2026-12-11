import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  // Relative base so the same build works at https://<user>.github.io/<repo>/ and inside Capacitor.
  // Routing uses a hash router, so no server rewrites are needed.
  base: './',
  // server/ has its own tests that run in the Workers runtime (cd server && npm test).
  test: { include: ['src/**/*.test.ts'] },
  plugins: [
    react(),
    VitePWA({
      // HLD 6.6: show an "Update available" banner instead of reloading mid-use.
      registerType: 'prompt',
      injectRegister: false, // registered manually in src/app/pwa.ts (skipped on native)
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Time Tracker',
        short_name: 'TimeTracker',
        description: 'Time blocking with a Pomodoro timer and goals',
        start_url: './',
        scope: './',
        display: 'standalone',
        background_color: '#f5f6fa',
        theme_color: '#4f46e5',
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        navigateFallback: 'index.html',
      },
    }),
  ],
})
