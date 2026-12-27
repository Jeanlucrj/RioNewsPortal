import "dotenv/config";
import express, { type Request, Response, NextFunction } from "express";
import { registerRoutes } from "./routes.js";
import { setupVite, serveStatic, logRequest } from "./vite.js";
import session from "express-session";
import { PgSessionStore } from "./services/pg-session-store.js";
import passport from "./passport-config.js";

const app = express();

app.use(express.json());
app.use(express.urlencoded({ extended: false }));

// Setup session before passport
app.use(
  session({
    cookie: {
      maxAge: 7 * 86400000,
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax"
    },
    store: new PgSessionStore(),
    resave: false,
    saveUninitialized: false,
    secret: process.env.SESSION_SECRET || "rio-news-portal-secret",
  })
);

app.use(passport.initialize());
app.use(passport.session());

app.use(logRequest);

// Vercel / serverless environment handling
// We initialize routes immediately
const routesPromise = registerRoutes(app);

// Error handler
app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  const status = err.status || err.statusCode || 500;
  const message = err.message || "Internal Server Error";
  console.error(`🔴 Server Error [${status}]:`, err);
  res.status(status).json({ message });
});

// For local development
if (process.env.NODE_ENV !== "production" && !process.env.VERCEL) {
  (async () => {
    const server = await routesPromise;
    await setupVite(app, server);

    const preferredPort = Number(process.env.PORT) || 5000;

    const startServer = (port: number) => {
      const onListening = () => {
        console.log(`\n========================================`);
        console.log(`🚀 Servidor pronto!`);
        console.log(`🔗 Local: http://localhost:${port}`);
        console.log(`🩺 Health: http://localhost:${port}/api/health`);
        console.log(`========================================\n`);
      };

      const onError = (err: any) => {
        server.removeListener('listening', onListening);
        if (err.code === 'EADDRINUSE') {
          console.warn(`⚠️ Porta ${port} em uso, tentando porta ${port + 1}...`);
          startServer(port + 1);
        } else {
          console.error(`🔴 Erro fatal ao iniciar servidor:`, err);
          process.exit(1);
        }
      };

      server.once('listening', onListening);
      server.once('error', onError);

      server.listen({
        port,
        host: "0.0.0.0",
        reuseAddr: true,
      });
    };

    startServer(preferredPort);
  })();
} else if (!process.env.VERCEL) {
  // Production (non-Vercel)
  serveStatic(app);
}

export default app;
