import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Tauri loads the dev server on a fixed port and the built files from dist/.
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  build: { outDir: 'dist', target: 'chrome120' },
});
