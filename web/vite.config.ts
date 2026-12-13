import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  optimizeDeps: {
    // mtcute docs: wasm package must not be pre-bundled by vite
    exclude: ['@mtcute/wasm'],
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 2500,
    rollupOptions: {
      output: {
        // Stable vendor chunks: app updates no longer invalidate the
        // big library code in the browser cache.
        manualChunks(id) {
          if (id.includes('node_modules/@mtcute/')) return 'vendor-mtcute'
          if (/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'vendor-react'
          return undefined
        },
      },
    },
  },
})
