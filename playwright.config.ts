import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests',
  testMatch: /.*\.spec\.ts/,
  timeout: 300_000, // XR emulation renders with software GL, and the tests load live open data
  use: {
    baseURL: 'http://localhost:5173',
    viewport: { width: 1280, height: 800 },
    // autoplay allowed: narration tests check playback; the refused-autoplay path is unit-tested (narrator.test.ts)
    launchOptions: { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] },
  },
  webServer: [{ command: 'npx vite --port 5173 --strictPort', url: 'http://localhost:5173', reuseExistingServer: true }],
});
