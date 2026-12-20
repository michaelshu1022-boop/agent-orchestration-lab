import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    fs: {
      allow: ['..'],
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined
          if (id.includes('/gsap/')) return 'vendor-gsap'
          if (id.includes('/lucide-vue-next/')) return 'vendor-icons'
          if (id.includes('/vue/') || id.includes('/@vue/')) return 'vendor-vue'
          return undefined
        },
      },
    },
  },
})
