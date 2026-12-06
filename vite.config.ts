import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import type { Plugin } from "vite";

/**
 * In `npm run dev` and `npm run preview`, answers /api/chat with the same function Vercel runs (api/chat.ts).
 * The function reads GEMINI_API_KEY / GEMINI_MODEL from process.env, as on Vercel, so they're loaded here
 * from .env.local (server side only: without the VITE_ prefix they never reach the browser bundle).
 */
function apiDevServer(): Plugin {
  return {
    name: "api-dev-server",
    configResolved(config) {
      // VITE_CONVEX_URL: where the function reads the model chosen in the admin (src/lib/chatbot/model-config.ts)
      for (const [key, value] of Object.entries(loadEnv(config.mode, config.root, ["GEMINI_", "VITE_CONVEX_URL"]))) process.env[key] ??= value;
    },
    configureServer(server) {
      server.middlewares.use("/api/chat", (req, res) => handleApi(req, res, () => server.ssrLoadModule("/api/chat.ts"), server.ssrFixStacktrace));
    },
    async configurePreviewServer(preview) {
      // The preview server has no module loader, so a throwaway one (no HTTP server) loads the function
      const { createServer } = await import("vite");
      const loader = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "silent" });
      preview.middlewares.use("/api/chat", (req, res) => handleApi(req, res, () => loader.ssrLoadModule("/api/chat.ts"), loader.ssrFixStacktrace));
    },
  };
}

async function handleApi(
  req: import("http").IncomingMessage,
  res: import("http").ServerResponse,
  load: () => Promise<Record<string, unknown>>,
  fixStack: (e: Error) => void,
) {
  try {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const mod = (await load()) as { POST: (r: Request) => Promise<Response>; GET: () => Response };
    const handler = req.method === "POST" ? mod.POST : mod.GET;
    const request = new Request(`http://${req.headers.host}/api/chat`, {
      method: req.method,
      headers: Object.entries(req.headers).filter(([, v]) => typeof v === "string") as [string, string][],
      body: req.method === "POST" ? Buffer.concat(chunks) : undefined,
    });
    const response: Response = await handler(request);
    res.statusCode = response.status;
    response.headers.forEach((value, key) => res.setHeader(key, value));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    fixStack(error as Error);
    res.statusCode = 500;
    res.end(String(error));
  }
}

// https://vitejs.dev/config/
export default defineConfig({
  server: {
    host: "::",
    port: 8080,
  },
  plugins: [react(), apiDevServer()],
  optimizeDeps: {
    include: ['lenis/react'],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    rollupOptions: {
      output: {
        format: 'es',
        manualChunks: {
          // Vendor chunks for large dependencies
          'react-vendor': ['react', 'react-dom', 'react-router-dom'],
          'ui-vendor': [
            '@radix-ui/react-accordion',
            '@radix-ui/react-alert-dialog',
            '@radix-ui/react-aspect-ratio',
            '@radix-ui/react-avatar',
            '@radix-ui/react-checkbox',
            '@radix-ui/react-collapsible',
            '@radix-ui/react-context-menu',
            '@radix-ui/react-dialog',
            '@radix-ui/react-dropdown-menu',
            '@radix-ui/react-hover-card',
            '@radix-ui/react-label',
            '@radix-ui/react-menubar',
            '@radix-ui/react-navigation-menu',
            '@radix-ui/react-popover',
            '@radix-ui/react-progress',
            '@radix-ui/react-radio-group',
            '@radix-ui/react-scroll-area',
            '@radix-ui/react-select',
            '@radix-ui/react-separator',
            '@radix-ui/react-slider',
            '@radix-ui/react-slot',
            '@radix-ui/react-switch',
            '@radix-ui/react-tabs',
            '@radix-ui/react-toast',
            '@radix-ui/react-toggle',
            '@radix-ui/react-toggle-group',
            '@radix-ui/react-tooltip'
          ],
          'charts-vendor': ['recharts'],
          'motion-vendor': ['framer-motion'],
          'carousel-vendor': ['embla-carousel-react', 'embla-carousel-autoplay'],
          'convex-vendor': ['convex'],
          'query-vendor': ['@tanstack/react-query'],
          'forms-vendor': ['react-hook-form', '@hookform/resolvers', 'zod'],
          'utils-vendor': ['date-fns', 'clsx', 'tailwind-merge', 'class-variance-authority']
        }
      }
    },
    chunkSizeWarningLimit: 600 // Increase limit slightly to avoid warnings for reasonable chunks
  }
});
