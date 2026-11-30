import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    // Separate long-lived vendor chunks so returning students re-download only app code.
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('firebase') || id.includes('@firebase')) return 'vendor-firebase';
          if (id.includes('@mui') || id.includes('@emotion')) return 'vendor-mui';
          if (id.includes('react-router') || id.match(/[\\/]react(-dom)?[\\/]/) || id.includes('scheduler')) return 'vendor-react';
          return undefined; // everything else (jsPDF, recharts, jsQR) stays with the page that needs it
        },
      },
    },
    chunkSizeWarningLimit: 750,
  },
})
