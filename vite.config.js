import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// The packaged renderer is local-only. This policy keeps it that way: local
// scripts, styles, fonts and images are allowed, network access is limited to
// the weather and reverse-geocoding hosts the desk calls, and no child frames,
// plugins or remote scripts can load. It is injected into the production HTML
// only; Vite's dev server needs its own inline HMR client.
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' https://api.open-meteo.com https://api.bigdatacloud.net https://nominatim.openstreetmap.org https://ipapi.co https://ipwho.is https://api.ipapi.is",
  "worker-src 'self' blob:",
  "media-src 'none'",
  "object-src 'none'",
  "frame-src 'none'",
  "base-uri 'none'",
  "form-action 'none'"
].join('; ')

const contentSecurityPolicy = {
  name: 'casebook-csp',
  apply: 'build',
  transformIndexHtml(html) {
    const tag = `<meta http-equiv="Content-Security-Policy" content="${CONTENT_SECURITY_POLICY}">`
    // A policy delivered in a meta tag only governs what is parsed after it, so
    // it has to sit above Vite's injected script and stylesheet — not at the end
    // of <head>, where it would leave the app's own bundle unchecked.
    return html.includes('<meta charset="utf-8">')
      ? html.replace('<meta charset="utf-8">', `<meta charset="utf-8">\n    ${tag}`)
      : html.replace('<head>', `<head>\n    ${tag}`)
  }
}

// Relative base keeps the built app working from file:// inside the Electron
// window, which is the only place it is loaded from.
export default defineConfig({
  plugins: [react(), contentSecurityPolicy],
  base: './',
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    target: 'es2020',
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        // Keep the three largest libraries in their own files. The room needs
        // three.js on first paint, but pdf.js is only fetched when a PDF is
        // filed; separating them means an app update does not invalidate the
        // renderer's cached copy of the whole scene.
        manualChunks(id) {
          if (id.includes('node_modules/three')) return 'three'
          // The worker is fetched as its own file on first use; grouping it
          // with the parser would make every PDF open carry both again.
          if (id.includes('node_modules/pdfjs-dist') && !id.includes('pdf.worker')) return 'pdf'
          if (id.includes('node_modules/react') || id.includes('node_modules/scheduler')) return 'react'
          if (id.includes('node_modules/gsap') || id.includes('@gsap')) return 'gsap'
          if (id.includes('node_modules/motion') || id.includes('node_modules/lucide-react')) return 'ui'
          return undefined
        }
      }
    }
  },
  server: { port: 5173, strictPort: false, watch: { ignored: ['**/release/**', '**/dist/**'] } }
})
