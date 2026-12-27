import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    chunkSizeWarningLimit: 700,
    rolldownOptions: {
      output: {
        manualChunks(id: string) {
          if (id.includes('node_modules/playcanvas')) {
            return 'playcanvas-vendor';
          }
          return undefined;
        },
      },
    },
  },
});
