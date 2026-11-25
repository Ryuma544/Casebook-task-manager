import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Relative base keeps the built app working from file:// inside the Electron
// window, which is the only place it is loaded from.
export default defineConfig({
  plugins: [react()],
  base: './',
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    target: 'es2020',
    sourcemap: false,
    chunkSizeWarningLimit: 1200
  },
  server: { port: 5173, strictPort: false, watch: { ignored: ['**/release/**', '**/dist/**'] } }
})
