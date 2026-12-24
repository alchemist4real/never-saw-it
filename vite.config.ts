import { configDefaults, defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Tauri sets TAURI_ENV_*; relative base keeps the same bundle working in the web view and on Vercel.
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: { port: Number(process.env.PORT ?? 5173), strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
  test: { exclude: [...configDefaults.exclude, '.shots/**', 'src-tauri/**'] },
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
});
