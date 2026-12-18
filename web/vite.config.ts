import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import { visualizer } from "rollup-plugin-visualizer";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const apiBase = env.VITE_API_URL ?? "";

  let catalogUrlPattern: RegExp;
  try {
    if (apiBase) {
      const apiOrigin = new URL(apiBase).origin;
      catalogUrlPattern = new RegExp(
        `^${apiOrigin.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/resources`,
      );
    } else {
      catalogUrlPattern = /^\/resources/;
    }
  } catch {
    catalogUrlPattern = /^\/resources/;
  }

  return {
    build: {
      // Warn if any individual chunk exceeds 800 KB (uncompressed).
      chunkSizeWarningLimit: 800,
      rollupOptions: {
        output: {
          /**
           * Manual chunk splitting strategy (issue #384).
           *
           * Goals:
           *   1. Keep the initial landing-page bundle free of heavy creator /
           *      analytics dashboard code (those pages are React.lazy in App.tsx).
           *   2. Isolate @stellar/stellar-sdk and @x402/* into their own chunks so
           *      that SDK upgrades only invalidate those chunks, not the whole app.
           *   3. Put React + react-dom in a stable "react-vendor" chunk that
           *      changes only when React itself is upgraded.
           *
           * Secondary dashboards (CreatorPage, AnalyticsPage, PurchasesPage,
           * AgentPage, LeaderboardPage) are already lazy-loaded via React.lazy()
           * in App.tsx, so Rollup will split them automatically without any
           * manual entry here — no circular chunk warnings arise.
           */
          manualChunks(id: string) {
            // ── Stellar SDK ───────────────────────────────────────────────────
            // @stellar/stellar-sdk pulls in a large compiled XDR layer (~600 KB
            // unminified). Isolate it so users who never click "Register on-chain"
            // or "Verify" do not pay the parse cost on first load.
            if (id.includes("node_modules/@stellar/stellar-sdk")) {
              return "stellar-sdk";
            }

            // ── Freighter wallet connector ────────────────────────────────────
            if (id.includes("node_modules/@stellar/freighter-api")) {
              return "stellar-freighter";
            }

            // ── x402 payment protocol ─────────────────────────────────────────
            // @x402/fetch and @x402/stellar together handle the HTTP 402 flow.
            // They share enough internal code that keeping them in one chunk
            // avoids cross-chunk duplication.
            if (id.includes("node_modules/@x402/")) {
              return "x402";
            }

            // ── React core ───────────────────────────────────────────────────
            // react + react-dom change only on React version bumps; a dedicated
            // chunk gives browsers a stable long-lived cache entry.
            if (id.includes("node_modules/react/") || id.includes("node_modules/react-dom/")) {
              return "react-vendor";
            }

            // ── i18n ─────────────────────────────────────────────────────────
            if (id.includes("node_modules/i18next") || id.includes("node_modules/react-i18next")) {
              return "i18n-vendor";
            }

            // All other node_modules fall into Rollup's default chunk logic so
            // that naturally co-loaded modules stay together and circular chunk
            // warnings are avoided.
          },
        },
      },
    },
    plugins: [
      react(),
      visualizer({
        filename: "stats.html",
        brotliSize: true,
        gzipSize: true,
      }),
      VitePWA({
        registerType: "autoUpdate",
        includeAssets: ["icon.svg"],
        manifest: {
          name: "MindVault",
          short_name: "MindVault",
          description:
            "Payment-protected vault for digital resources on Stellar using HTTP 402 and x402.",
          theme_color: "#4f46e5",
          background_color: "#ffffff",
          display: "standalone",
          start_url: "/",
          icons: [
            {
              src: "icon.svg",
              sizes: "any",
              type: "image/svg+xml",
              purpose: "any maskable",
            },
          ],
        },
        workbox: {
          globPatterns: ["**/*.{js,css,html,ico,svg,woff2}"],
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          navigateFallback: "index.html",
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: true,
          runtimeCaching: [
            {
              urlPattern: catalogUrlPattern,
              handler: "NetworkFirst",
              options: {
                cacheName: "mindvault-catalog",
                networkTimeoutSeconds: 10,
                expiration: {
                  maxEntries: 32,
                  maxAgeSeconds: 60 * 60 * 24,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
      }),
    ],
    server: {
      port: 5173,
      proxy: {
        "/resources": "http://localhost:4021",
      },
    },
  };
});
