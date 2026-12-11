import { defineConfig, loadEnv, type Plugin } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { handleMapillary } from './src/server/mapillary-proxy';

/**
 * Dev server: the same /mly → Mapillary proxy as the Cloudflare Pages Function in production
 * (functions/mly/[[path]].ts), with the token from .env.local.
 */
function mapillaryProxy(token: string | undefined): Plugin {
  return {
    name: 'mapillary-proxy',
    configureServer(server) {
      server.middlewares.use('/mly', async (req, res) => {
        try {
          const r = await handleMapillary(new Request(`http://localhost${req.originalUrl ?? req.url}`), token);
          res.statusCode = r.status;
          r.headers.forEach((v, k) => res.setHeader(k, v));
          res.end(Buffer.from(await r.arrayBuffer()));
        } catch (err) {
          res.statusCode = 502;
          res.end(String(err));
        }
      });
    },
  };
}

// `npm run dev:https` serves over HTTPS on the LAN so a Quest headset can open it
// (WebXR requires a secure context). Alternatively: adb reverse tcp:5173 tcp:5173.
export default defineConfig(({ mode }) => {
  // Server-side secret: MAPILLARY_TOKEN, deliberately without the VITE_ prefix (Vite hands every VITE_ variable to
  // the page in dev, whether code reads it or not).
  const env = loadEnv(mode, process.cwd(), '');
  const token = env.MAPILLARY_TOKEN || undefined;
  if (env.VITE_MAPILLARY_TOKEN) throw new Error('Rename VITE_MAPILLARY_TOKEN to MAPILLARY_TOKEN in .env.local: VITE_ variables reach the browser.');
  return {
    base: './',
    plugins: [mapillaryProxy(token), ...(mode === 'https' ? [basicSsl()] : [])],
    define: { 'import.meta.env.VITE_MAPILLARY_ENABLED': JSON.stringify(token ? 'true' : '') },
    server: {
      host: mode === 'https' ? true : undefined,
      // Never serve secrets from the project root (Vite's default deny only covers .env / .env.*)
      fs: { deny: ['.env', '.env.*', '*.env', '*.{crt,pem,key}', '**/.git/**'] },
    },
    // Unit tests only; browser/XR tests are Playwright specs (tests/*.spec.ts)
    test: { include: ['tests/**/*.test.ts'] },
    build: { outDir: 'dist', chunkSizeWarningLimit: 1200 },
  };
});
