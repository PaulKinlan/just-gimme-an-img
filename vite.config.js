import { VitePWA } from 'vite-plugin-pwa'

export default {
  build: {
    target: 'es2020',
    minify: 'esbuild',
    sourcemap: false
  },
  plugins: [
    VitePWA({
      base: '/',
      mode: 'development',
      workbox: {
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
      },
    })
  ]
}