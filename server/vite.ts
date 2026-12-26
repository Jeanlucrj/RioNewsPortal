import express, { type Express } from "express";
import fs from "fs";
import path from "path";
import { type Server } from "http";
import { nanoid } from "nanoid";
import { fileURLToPath } from "url";
import { injectArticleOG, resolvePageSSR } from "./og-ssr.js";

export { injectArticleOG };

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function log(message: string, source = "express") {
  const formattedTime = new Date().toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });

  console.log(`${formattedTime} [${source}] ${message}`);
}

export async function setupVite(app: Express, server: Server) {
  // Move all Vite-related imports inside setupVite for production safety
  const { createServer: createViteServer, createLogger } = await import("vite");
  const viteConfig = (await import("../vite.config.js")).default;
  const viteLogger = createLogger();

  const serverOptions = {
    middlewareMode: true,
    hmr: { server },
    allowedHosts: true as const,
  };

  const vite = await createViteServer({
    ...viteConfig,
    configFile: false,
    customLogger: {
      ...viteLogger,
      error: (msg, options) => {
        viteLogger.error(msg, options);
        process.exit(1);
      },
    },
    server: serverOptions,
    appType: "custom",
  });

  app.use(vite.middlewares);
  app.use("*", async (req, res, next) => {
    const url = req.originalUrl;

    try {
      const clientTemplate = path.resolve(__dirname, "..", "client", "index.html");

      let template = await fs.promises.readFile(clientTemplate, "utf-8");
      template = template.replace(
        `src="/src/main.tsx"`,
        `src="/src/main.tsx?v=${nanoid()}"`,
      );

      const ssr = await resolvePageSSR(req.originalUrl, template, req);
      const page = await vite.transformIndexHtml(url, ssr.html);
      if (ssr.status === 503) {
        res.set("Cache-Control", "no-store");
        res.set("Retry-After", "60");
      } else if (ssr.cache === "nostore") {
        res.set("Cache-Control", "no-store");
      }
      res.status(ssr.status).set({ "Content-Type": "text/html; charset=utf-8" }).end(page);
    } catch (e) {
      vite.ssrFixStacktrace(e as Error);
      next(e);
    }
  });
}

export function serveStatic(app: Express) {
  const distPath = path.resolve(__dirname, "..", "dist");

  if (!fs.existsSync(distPath)) {
    // Vercel output handling
    const vercelPath = path.resolve(process.cwd(), "dist");
    if (fs.existsSync(vercelPath)) {
      app.use(express.static(vercelPath, { index: false }));
      app.use("*", async (req, res) => {
        const indexPath = path.resolve(vercelPath, "index.html");
        try {
          const html = await fs.promises.readFile(indexPath, "utf-8");
          const ssr = await resolvePageSSR(req.originalUrl, html, req);
          if (ssr.status === 503) {
            res.set("Cache-Control", "no-store");
            res.set("Retry-After", "60");
          } else if (ssr.cache === "nostore") {
            res.set("Cache-Control", "no-store");
          }
          res.status(ssr.status).set({ "Content-Type": "text/html; charset=utf-8" }).send(ssr.html);
        } catch {
          res.sendFile(indexPath);
        }
      });
      return;
    }

    console.warn(`Could not find the build directory: ${distPath}`);
    return;
  }

  app.use(express.static(distPath, { index: false }));
  app.use("*", async (req, res) => {
    const indexPath = path.resolve(distPath, "index.html");
    try {
      const html = await fs.promises.readFile(indexPath, "utf-8");
      const ssr = await resolvePageSSR(req.originalUrl, html, req);
      if (ssr.status === 503) {
        res.set("Cache-Control", "no-store");
        res.set("Retry-After", "60");
      } else if (ssr.cache === "nostore") {
        res.set("Cache-Control", "no-store");
      }
      res.status(ssr.status).set({ "Content-Type": "text/html; charset=utf-8" }).send(ssr.html);
    } catch {
      res.sendFile(indexPath);
    }
  });
}

export function logRequest(req: any, res: any, next: any) {
  const start = Date.now();
  const path = req.path;
  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      log(`${req.method} ${path} ${res.statusCode} in ${duration}ms`);
    }
  });
  next();
}
