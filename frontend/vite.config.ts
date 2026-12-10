import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Tách vendor thành chunk riêng để entry nhỏ và cache lâu (PRD §8: mỗi chunk JS ≤ 600 KB).
function vendorChunk(id: string): string | undefined {
  if (!id.includes('node_modules')) return undefined
  if (/[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return 'vendor-react'
  if (/[\\/]node_modules[\\/](framer-motion|motion-dom|motion-utils)[\\/]/.test(id)) return 'vendor-motion'
  if (/[\\/]node_modules[\\/]leaflet[\\/]/.test(id)) return 'vendor-leaflet'
  if (/[\\/]node_modules[\\/]three[\\/]/.test(id)) return 'vendor-three'
  return undefined
}

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks: vendorChunk,
      },
    },
  },
})
