import { defineConfig } from 'vite';

// Relative base: the build runs from any folder, not only a domain root.
export default defineConfig({ base: './', build: { target: 'es2022', chunkSizeWarningLimit: 900 } });
