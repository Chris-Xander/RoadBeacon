import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // MapLibre loads its worker as a separate module; prebundling it breaks the
  // worker URL in dev and leaves the map/markers blank.
  optimizeDeps: {
    exclude: ['maplibre-gl'],
  },
  server: {
    port: 5173,
  },
})
