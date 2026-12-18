import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  // Relative base so the same build works at https://<user>.github.io/<repo>/ and inside Capacitor.
  // Routing uses a hash router, so no server rewrites are needed.
  base: './',
  // server/ has its own tests that run in the Workers runtime (cd server && npm test).
  test: { include: ['src/**/*.test.ts', 'extension/**/*.test.ts'] },
  build: {
    rolldownOptions: {
      output: {
        // Libraries go in their own file, which only changes when a library is upgraded, so an
        // app update downloads just the app's own code. Recharts stays out: it loads only on
        // Statistics.
        codeSplitting: {
          groups: [
            {
              name: 'vendor',
              test: /node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom|dexie|dexie-react-hooks|date-fns|zustand|@capacitor|@capgo|workbox-window)[\\/]/,
            },
          ],
        },
      },
    },
  },
  plugins: [
    react(),
    VitePWA({
      // HLD 6.6: show an "Update available" banner instead of reloading mid-use.
      registerType: 'prompt',
      injectRegister: false, // registered manually in src/app/pwa.ts (skipped on native)
      // public/ files are precached by globPatterns below; don't list the icons twice.
      includeManifestIcons: false,
      manifest: {
        // A fixed id, so the installed app stays the same app if start_url ever changes.
        id: './',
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
        // Take control of the page on first install, so it works offline without a reload.
        // Updates still wait for the "Reload" banner (registerType: 'prompt').
        clientsClaim: true,
      },
    }),
  ],
})
