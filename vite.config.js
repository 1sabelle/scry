import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Fixed so the sister app's dev server can link here: Tide on 5173, Scry on 5174.
  server: { port: 5174, strictPort: true },
});
