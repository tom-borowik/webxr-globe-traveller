import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

// `npm run dev:https` serves over HTTPS on the LAN so a Quest headset can open it
// (WebXR requires a secure context). Alternatively: adb reverse tcp:5173 tcp:5173.
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: mode === 'https' ? [basicSsl()] : [],
  server: {
    host: mode === 'https' ? true : undefined,
    // Never serve secrets from the project root (Vite's default deny only covers .env / .env.*)
    fs: { deny: ['.env', '.env.*', '*.env', '*.{crt,pem,key}', '**/.git/**'] },
  },
  // Unit tests only; browser/XR tests are Playwright specs (tests/*.spec.ts)
  test: { include: ['tests/**/*.test.ts'] },
  build: { outDir: 'dist', chunkSizeWarningLimit: 1200 },
}));
