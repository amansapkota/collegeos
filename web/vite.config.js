import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The API and the built app are served by the same Express process in
// production, so dev just proxies /api to it and nothing else differs.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { '/api': { target: 'http://127.0.0.1:3000', changeOrigin: true } },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        // Charts are heavy and only a few screens use them; splitting keeps
        // the first paint small on the connections this will actually face.
        manualChunks: {
          react: ['react', 'react-dom', 'react-router-dom'],
          charts: ['recharts'],
        },
      },
    },
  },
});
