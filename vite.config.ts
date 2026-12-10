import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './', // GitHub Pages serves from a sub-path
  plugins: [
    VitePWA({
      includeAssets: ['icon-192.png', 'icon-512.png'],
      manifest: {
        name: 'Quiz Scanner',
        short_name: 'Quiz Scanner',
        description: 'Print answer sheets, scan them, take attendance, and record scores in your class record.',
        display: 'standalone',
        start_url: './',
        theme_color: '#14532d',
        background_color: '#ffffff',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png}'],
        maximumFileSizeToCacheInBytes: 15 * 1024 * 1024, // OpenCV is ~11 MB and must work offline
      },
    }),
  ],
});
