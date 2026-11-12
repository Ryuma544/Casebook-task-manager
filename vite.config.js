import { defineConfig } from 'vite'

// Relative base keeps the built app working from file:// (Electron), from the
// Capacitor local server (http://localhost) and from any static web host.
export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    target: 'es2020',
    sourcemap: false,
    chunkSizeWarningLimit: 1200
  },
  server: { port: 5173, strictPort: false }
})
