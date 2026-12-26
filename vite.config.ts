import fs from "fs";
import path from "path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import runtimeErrorOverlay from "@replit/vite-plugin-runtime-error-modal";

function vercelSsrTemplatePlugin(): Plugin {
  return {
    name: "vercel-ssr-template",
    closeBundle() {
      const outDir = path.resolve(import.meta.dirname, "dist");
      const srcHtml = path.join(outDir, "index.html");
      const appHtml = path.join(outDir, "app.html");
      if (!fs.existsSync(srcHtml)) return;
      fs.copyFileSync(srcHtml, appHtml);
      // On Vercel, remove static dist/index.html so "/" hits the SSR rewrite in vercel.json
      if (process.env.VERCEL) {
        fs.unlinkSync(srcHtml);
      }
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    runtimeErrorOverlay(),
    vercelSsrTemplatePlugin(),
    ...(process.env.NODE_ENV !== "production" &&
      process.env.REPL_ID !== undefined
      ? [
        await import("@replit/vite-plugin-cartographer").then((m) =>
          m.cartographer(),
        ),
        await import("@replit/vite-plugin-dev-banner").then((m) =>
          m.devBanner(),
        ),
      ]
      : []),
  ],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "client", "src"),
      "@shared": path.resolve(import.meta.dirname, "shared"),
      "@assets": path.resolve(import.meta.dirname, "attached_assets"),
    },
  },
  root: path.resolve(import.meta.dirname, "client"),
  build: {
    outDir: path.resolve(import.meta.dirname, "dist"),
    emptyOutDir: true,
  },
  server: {
    proxy: {
      "/api": {
        target: "http://localhost:5001",
        changeOrigin: true,
      },
    },
    fs: {
      strict: true,
      deny: ["**/.*"],
    },
  },
});
