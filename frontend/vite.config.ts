import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

function niatraVersionJsonPlugin(): Plugin {
  return {
    name: 'niatra-version-json',
    generateBundle() {
      const now = new Date()
      const stamp = now.toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
      const shortHash = Math.random().toString(36).slice(2, 10).padEnd(8, '0')
      const payload = {
        build_id: `${stamp}-${shortHash}`,
        built_at: now.toISOString(),
      }
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: `${JSON.stringify(payload, null, 2)}\n`,
      })
    },
  }
}

export default defineConfig(({ mode }) => ({
  base: '/niatra/',
  plugins: [react(), tailwindcss(), niatraVersionJsonPlugin()],
  server: {
    port: 5173,
    proxy: {
      '/niatra/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/niatra/, ''),
      },
      '/niatra/uploads': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/niatra/, ''),
      },
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
      '/uploads': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
  },
  build: {
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-react': ['react', 'react-dom', 'react-router-dom'],
          'vendor-barcode': ['@zxing/browser', '@zxing/library', 'qrcode'],
        },
      },
    },
    minify: 'terser',
    terserOptions: {
      compress: {
        drop_console: mode === 'production',
        drop_debugger: true,
      },
      mangle: {
        toplevel: true,
      },
      format: {
        comments: false,
      },
    },
  },
}))
