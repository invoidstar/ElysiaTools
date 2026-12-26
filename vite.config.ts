import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: '/ElysiaTools/',
  build: {
    outDir: 'dist', sourcemap: false,
    rollupOptions: {
      output: {
        // Keep the large, infrequently changing catalogues cacheable across UI releases.
        manualChunks(id) {
          const data = id.match(/\/data\/(sources|acceptance|conferences|journals|editions)\.json$/);
          if (data) return 'data-' + data[1];
        }
      }
    }
  }
});
