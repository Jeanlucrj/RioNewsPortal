import express, { type Express, Request, Response, NextFunction } from "express";
import { createServer, type Server } from "http";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import passport from "./passport-config.js";
import { authService } from "./services/auth-service.js";
import { storage } from "./storage.js";
import { schedulePhotoMotion } from "./services/photo-motion.js";
import { db } from "../db/index.js";
import { sql } from "drizzle-orm";
import { recordArticleView } from "./services/article-views.js";
import { getDining } from "./services/riotur-dining.js";
import { dailyIds } from "./services/dining-picks.js";
import { diningDay } from "../shared/dining.js";
import { NewsService } from "./services/news-service.js";
import { SportsService } from "./services/sports-service.js";
import { EventsService } from "./services/events-service.js";
import { RSSService } from "./services/rss-service.js";
import { generateArticle, reviewArticleWithAI, getAvailableAIProviders } from "./services/ai-editorial-service.js";
import { getDailyEditorialStatus } from "./services/daily-editorial-planner.js";
import { runDailyEditorialSlot } from "./services/daily-editorial-runner.js";
import { parseLang, translateArticlesList, translateSingleArticle, translateEventsList } from "./services/translation-service.js";
import { detectLangFromCountry } from "../shared/article-languages.js";
import { getCachedEditorialVideo, DAILY_EDITORIAL_VIDEO_QUOTA, cachePhotoOnlyDecision, resolveAndCacheEditorialVideo } from "./services/stock-video-service.js";
import { getDailyAICallStats } from "./services/ai-provider-guard.js";
import { hasRealCoverPhoto } from "../shared/editorial-hero.js";
import { fetchWindyWebcams } from "./services/windy-webcams.js";
import { runDeduplicationPass } from "./services/news-dedupe.js";
import { articleCacheTags, editorialVideoCachePolicy, invalidateArticleCache } from "./services/editorial-cache.js";
import { getEditorialSettings, saveEditorialSettings } from "./services/editorial-settings-service.js";
import { getTodayManualArticlesWithVideoCount } from "./services/daily-editorial-runner.js";
import { buildLlmsTxt, resolvePageSSR } from "./og-ssr.js";
import { articleVersions, alternates } from "./services/article-versions.js";
import { seoService } from "./services/seo-service.js";
import { trackGoogleDelivery, googleDeliveries } from "./services/google-deliveries.js";
import { publishedByNewsroom } from "./services/newsroom-eligibility.js";

function setPublicCache(res: Response, sMaxAge = 120, swr = 600) {
  res.set("Cache-Control", `public, max-age=30, s-maxage=${sMaxAge}, stale-while-revalidate=${swr}`);
  res.set("CDN-Cache-Control", `public, s-maxage=${sMaxAge}, stale-while-revalidate=${swr}`);
}

function setCacheTags(res: Response, tags: string[]) {
  if (tags.length > 0) {
    res.set("Vercel-Cache-Tag", tags.join(","));
  }
}

function setHtmlPublicCache(res: Response, sMaxAge = 300, swr = 3600) {
  res.set("Cache-Control", "public, max-age=0, must-revalidate");
  res.set("CDN-Cache-Control", `public, s-maxage=${sMaxAge}, stale-while-revalidate=${swr}`);
}

function vercelCountry(req: Request) {
  const code = req.get("x-vercel-ip-country")?.trim().toUpperCase();
  return code && /^[A-Z]{2}$/.test(code) && code !== "XX" ? code : null;
}

function setNoStoreCache(res: Response) {
  res.set("Cache-Control", "no-store");
  res.set("CDN-Cache-Control", "no-store");
}
import { sendWelcomeEmail } from "./services/email-service.js";
import { z } from "zod";
import { registerUserSchema, loginUserSchema, changePasswordSchema, createNewsArticleSchema, updateNewsArticleSchema, type NewsCategory, type NewsArticle } from "../shared/schema.js";

const newsService = new NewsService();
const sportsService = new SportsService();
const eventsService = new EventsService();
const rssService = new RSSService();

// In-memory RSS cache — used when DB is unavailable
let rssMemCache: NewsArticle[] = [];
let rssMemCacheTime = 0;
const RSS_MEM_TTL = 10 * 60 * 1000; // 10 minutes

async function getNewsFromRSSCache(category?: NewsCategory): Promise<NewsArticle[]> {
  const now = Date.now();
  if (rssMemCache.length === 0 || now - rssMemCacheTime > RSS_MEM_TTL) {
    try {
      console.log("🔄 Refreshing RSS in-memory cache...");
      rssMemCache = await rssService.fetchAllRSSFeeds();
      rssMemCacheTime = now;
      console.log(`✅ RSS cache: ${rssMemCache.length} artigos`);
    } catch (err) {
      console.error("❌ RSS cache refresh failed:", err);
    }
  }

  const sevenDaysAgo = new Date();
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
  const filtered = rssMemCache.filter(a => new Date(a.publishedAt) >= sevenDaysAgo);

  if (!category || category === "geral") return filtered;
  return filtered.filter(a => a.category === category);
}

// Categories to rotate through for AI generation (prioritizing high-Discover RJ topics)
const AI_CATEGORIES = ["cidade", "geral", "esportes", "shows", "gastronomia", "cultura", "vida-noturna", "internacional"];
let aiCategoryIndex = 0;

// Minimum hours between AI articles for the same category
const AI_COOLDOWN_HOURS = 6;

const runAIGeneration = runDailyEditorialSlot;

// Auth middleware
function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (req.isAuthenticated()) {
    const user = req.user as { mustChangePassword?: boolean } | undefined;
    if (user?.mustChangePassword) {
      return res.status(403).json({
        error: "É necessário alterar sua senha antes de acessar o painel.",
        code: "PASSWORD_CHANGE_REQUIRED",
      });
    }
    return next();
  }
  res.status(401).json({ error: "Unauthorized" });
}

export async function registerRoutes(app: Express): Promise<Server> {
  // Periodic & startup background tasks — skip on Vercel serverless (managed by Vercel Schedules)
  if (!process.env.VERCEL && process.env.DISABLE_STARTUP_JOBS !== "true") {
    setTimeout(() => {
      // Auto-sync RSS feeds on server start
      (async () => {
        try {
          console.log("🔄 Auto-syncing RSS feeds...");
          const articles = await rssService.fetchAllRSSFeeds();
          // Always populate in-memory cache
          rssMemCache = articles;
          rssMemCacheTime = Date.now();
          console.log(`✅ RSS: ${articles.length} artigos carregados`);
          // Try to persist to DB (optional)
          try {
            await storage.saveNews(articles);
          } catch {
            console.warn("⚠️  DB indisponível — usando cache em memória");
          }
        } catch (error) {
          console.error("❌ Failed to auto-sync RSS feeds:", error);
        }
      })();

      // Auto-sync and cleanup events on server start
      (async () => {
        try {
          console.log("🔄 Starting startup events maintenance...");
          await storage.cleanupOldEvents(30);
          await eventsService.syncExternalEvents();
        } catch (error) {
          console.error("❌ Failed to perform startup events maintenance:", error);
        }
      })();

      // Auto-cleanup old news on server start
      (async () => {
        try {
          console.log("🗑️  Cleaning up old news articles...");
          await storage.cleanupOldNews(15);
        } catch (error) {
          console.error("❌ Error cleaning up old news:", error);
        }
      })();

      // AI auto-generation on startup (after RSS is loaded — wait 15s)
      setTimeout(() => runAIGeneration("startup"), 15_000);
    }, 2000);

    // RSS sync every 30 minutes
    setInterval(async () => {
      try {
        console.log("🔄 [Auto] Sincronizando RSS...");
        const articles = await rssService.fetchAllRSSFeeds();
        rssMemCache = articles;
        rssMemCacheTime = Date.now();
        try { await storage.saveNews(articles); } catch { /* DB opcional */ }
        console.log(`✅ [Auto] RSS: ${articles.length} artigos`);
      } catch (error) {
        console.error("❌ [Auto] Falha no sync RSS:", error);
      }
    }, 30 * 60 * 1000);

    // Cleanup every 12 hours
    setInterval(async () => {
      try {
        await storage.cleanupOldNews(15);
        await storage.cleanupOldEvents(30);
      } catch (error) {
        console.error("❌ Failed to perform periodic cleanup:", error);
      }
    }, 12 * 60 * 60 * 1000);

    // AI auto-generation every 1 hour (capped at 15 articles/day by daily-editorial-planner: 5 manhã, 5 tarde, 5 noite)
    setInterval(() => runAIGeneration("scheduled"), 60 * 60 * 1000);
  }

  // Note: Mock events disabled - Use POST /api/events/sync to fetch real events from Sympla/Eventbrite
  // Or configure valid SYMPLA_API_KEY and EVENTBRITE_API_KEY secrets and call the sync endpoint

  // ========== SITEMAP ROUTES ==========
  // sitemap.xml principal — definido adiante com suporte a categorias e SITE_URL
  // sitemap-news.xml — Google News format, artigos das últimas 48h
  app.get("/sitemap-news.xml", async (req, res) => {
    try {
      const baseUrl = process.env.SITE_URL || "https://olacarioca.com.br";
      const twoDaysAgo = new Date();
      twoDaysAgo.setDate(twoDaysAgo.getDate() - 2);

      const articles = await storage.getOriginalArticles(1000, twoDaysAgo);
      const editions = (await articleVersions(articles, baseUrl)).flat().slice(0, 1000);

      const escape = (s: string) =>
        s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

      const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">
${editions.map(({ article, lang, url }) => `  <url>
    <loc>${escape(url)}</loc>
    <news:news>
      <news:publication>
        <news:name>Olá Carioca</news:name>
        <news:language>${lang}</news:language>
      </news:publication>
      <news:publication_date>${new Date(article.publishedAt).toISOString()}</news:publication_date>
      <news:title>${escape(article.title)}</news:title>
    </news:news>
  </url>`).join("\n")}
</urlset>`;

      res.set("Content-Type", "application/xml; charset=utf-8");
      trackGoogleDelivery(req, res, editions);
      res.send(xml);
    } catch (error) {
      console.error("Erro ao gerar sitemap-news:", error);
      res.status(500).send("Erro ao gerar sitemap-news");
    }
  });

  // ========== CRON JOB ROUTE ==========
  // Handler para cron jobs (Supabase ou Vercel Cron)
  // Como todas as rotas /api/* caem aqui (via vercel.json rewrites), expomos o /api/cron/sync
  app.all("/api/cron/sync", async (req, res) => {
    // Vercel / Supabase sends Authorization: Bearer {CRON_SECRET}
    const authHeader = req.headers.authorization ?? "";
    const cronSecret = process.env.CRON_SECRET ?? "";
  
    if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
      return res.status(401).json({ error: "Unauthorized" });
    }
  
    const log: string[] = [];
    const t0 = Date.now();
  
    try {
      // 1. Sync RSS feeds
      log.push("▶ RSS sync...");
      const articles = await rssService.fetchAllRSSFeeds();
      const saved = await storage.saveNews(articles);
      log.push(`✅ RSS: ${articles.length} artigos buscados, ${saved} salvos no DB`);
  
      // 2. Cleanup old news (keep last 15 days)
      const deleted = await storage.cleanupOldNews(15);
      if (deleted > 0) log.push(`🗑️  Cleanup: ${deleted} artigos antigos removidos`);
  
      // 3. AI article generation (follows 5/day planner: 1 front page + most read + rotation)
      if (getAvailableAIProviders().defaultProvider) {
        const aiResult = await runAIGeneration("scheduled");
        if (aiResult && !aiResult.skipped && aiResult.article && aiResult.slot) {
          log.push(`✅ AI [${aiResult.slot.slotNumber}/15 · ${aiResult.slot.roleLabel}]: "${aiResult.article.title.slice(0, 60)}"`);
        } else {
          log.push(`⏭️ AI: ${aiResult?.reason || "ignorado"}`);
        }
      }
      await storage.clearCache();
      const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
      log.push(`⏱️  Total: ${elapsed}s`);
  
      return res.json({ ok: true, log, elapsed });
    } catch (err: any) {
      log.push(`❌ Erro: ${err.message}`);
      console.error("[cron/sync] error:", err);
      return res.status(500).json({ ok: false, log, error: err.message });
    }
  });

  // ========== INTERNAL AI TRIGGER ==========
  // Protected by WEBHOOK_SECRET — triggers generation for all categories bypassing cooldown
  app.post("/api/internal/ai/generate-all", async (req, res) => {
    const secret = process.env.WEBHOOK_SECRET;
    const auth = req.headers.authorization;
    if (!secret || auth !== `Bearer ${secret}`) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    const categories = ["geral", "esportes", "cultura", "shows", "gastronomia", "internacional", "vida-noturna", "cidade"];
    const results: Record<string, any> = {};

    res.writeHead(200, { "Content-Type": "application/json", "Transfer-Encoding": "chunked" });

    for (const category of categories) {
      try {
        let sources = await storage.getNews(category as any, 20, 0);
        sources = sources.filter(a => a.source !== "Olá Carioca" && a.source !== "Diário do Carioca");
        if (sources.length < 2) {
          const all = await storage.getNews(undefined, 40, 0);
          sources = all.filter(a => a.category === category && a.source !== "Olá Carioca" && a.source !== "Diário do Carioca").slice(0, 10);
        }
        if (sources.length === 0) {
          // Last resort: use any recent articles regardless of category
          const anyRecent = await storage.getNews(undefined, 20, 0);
          sources = anyRecent.filter(a => a.source !== "Olá Carioca" && a.source !== "Diário do Carioca").slice(0, 8);
        }
        if (sources.length === 0) {
          results[category] = { status: "skipped", reason: "sem fontes" };
          continue;
        }
        // Shuffle sources
        for (let i = sources.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [sources[i], sources[j]] = [sources[j], sources[i]];
        }
        const recentAll = await storage.getNews(undefined, 30, 0);
        const usedImageUrls = recentAll
          .filter(a => (a.source === "Olá Carioca" || a.source === "Diário do Carioca") && a.imageUrl)
          .map(a => a.imageUrl as string);

        const generated = await generateArticle({ category, sourceArticles: sources.slice(0, 8), usedImageUrls });

        await storage.createNewsArticle({
          title: generated.title, description: generated.description, content: generated.content,
          category: generated.category, tags: generated.tags, source: "Olá Carioca",
          author: "Redação", imageUrl: generated.imageUrl, isManual: true, isDraft: false,
        });
        await storage.clearCache();
        results[category] = { status: "ok", title: generated.title, image: generated.imageUrl?.slice(0, 60) };
        console.log(`✅ [generate-all] ${category}: ${generated.title}`);
      } catch (err: any) {
        results[category] = { status: "error", error: err.message };
        console.error(`❌ [generate-all] ${category}:`, err.message);
      }
    }

    res.end(JSON.stringify(results, null, 2));
  });

  // ========== NEWSLETTER ROUTES ==========
  app.post("/api/newsletter/subscribe", async (req, res) => {
    try {
      const parsed = z.string().trim().email().max(254).safeParse(req.body?.email);
      if (!parsed.success) {
        return res.status(400).json({ error: "E-mail inválido" });
      }

      const email = parsed.data.toLowerCase();
      const lang = parseLang(req.body.lang);
      await storage.addNewsletterSubscriber(email, lang, vercelCountry(req));

      // Send welcome email via Resend (fire-and-forget — não bloqueia a resposta)
      if (lang === "pt") sendWelcomeEmail(email).catch(err =>
        console.error("⚠️  Falha ao enviar e-mail de boas-vindas:", err.message)
      );

      res.json({ message: "Inscrito com sucesso" });
    } catch (error: any) {
      if (error?.message?.includes("unique") || error?.code === "23505") {
        return res.status(409).json({ error: "E-mail já cadastrado" });
      }
      console.error("Error subscribing to newsletter:", error);
      res.status(500).json({ error: "Erro ao processar inscrição" });
    }
  });

  // ========== DIAGNOSTIC ROUTES ==========
  app.get("/api/ping", (req, res) => {
    res.json({ status: "ok", message: "pong", timestamp: new Date().toISOString() });
  });

  app.get("/api/debug", async (req, res) => {
    const result: any = {
      timestamp: new Date().toISOString(),
      env: {
        NODE_ENV: process.env.NODE_ENV,
        VERCEL: !!process.env.VERCEL,
        DATABASE_URL: process.env.DATABASE_URL ? "SET" : "NOT SET",
        GEMINI_API_KEY: process.env.GEMINI_API_KEY ? "SET" : "NOT SET",
      },
      db: { status: "unknown", articleCount: 0, error: null as any },
      rssCache: { size: rssMemCache.length },
    };
    try {
      const articles = await storage.getNews();
      result.db.status = "connected";
      result.db.articleCount = articles.length;
    } catch (err: any) {
      result.db.status = "error";
      result.db.error = err.message;
    }
    res.json(result);
  });

  // ========== AUTH ROUTES ==========

  // Register new user (DISABLED - Only admins can create accounts via CMS)
  // For initial setup, create first user directly in database or via admin script
  app.post("/api/auth/register", async (req, res) => {
    res.status(403).json({
      error: "Public registration is disabled. Contact administrator to create an account."
    });
  });

  // Login
  app.post("/api/auth/login", (req, res, next) => {
    try {
      const credentials = loginUserSchema.parse(req.body);

      passport.authenticate("local", (err: any, user: any, info: any) => {
        if (err) {
          return res.status(500).json({ error: "Authentication error" });
        }

        if (!user) {
          return res.status(401).json({ error: info?.message || "Invalid credentials" });
        }

        req.login(user, (loginErr) => {
          if (loginErr) {
            return res.status(500).json({ error: "Login failed" });
          }
          res.json(user);
        });
      })(req, res, next);
    } catch (error: any) {
      if (error.name === "ZodError") {
        return res.status(400).json({ error: "Validation error", details: error.errors });
      }
      res.status(400).json({ error: error.message });
    }
  });

  // Logout
  app.post("/api/auth/logout", (req, res) => {
    req.logout((err) => {
      if (err) {
        return res.status(500).json({ error: "Logout failed" });
      }
      res.json({ message: "Logged out successfully" });
    });
  });

  // Change password (allowed while mustChangePassword is true)
  app.post("/api/auth/change-password", async (req, res) => {
    if (!req.isAuthenticated()) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    try {
      const { currentPassword, newPassword } = changePasswordSchema.parse(req.body);
      const sessionUser = req.user as { id: string };
      const updatedUser = await authService.changePassword(
        sessionUser.id,
        currentPassword,
        newPassword
      );

      req.login(updatedUser, (loginErr) => {
        if (loginErr) {
          return res.status(500).json({ error: "Erro ao atualizar sessão" });
        }
        res.json(updatedUser);
      });
    } catch (error: any) {
      if (error.name === "ZodError") {
        return res.status(400).json({ error: error.errors?.[0]?.message || "Dados inválidos" });
      }
      res.status(400).json({ error: error.message || "Não foi possível alterar a senha" });
    }
  });

  // Get current user
  app.get("/api/auth/me", (req, res) => {
    if (req.isAuthenticated()) {
      res.json(req.user);
    } else {
      res.status(401).json({ error: "Not authenticated" });
    }
  });

  // ========== NEWS ROUTES ==========

  // "Rio Agora" — articles published in the last 24h (fallback to most recent if none within 2h)
  app.get("/api/news/rio-agora", async (req, res) => {
    try {
      const all = await Promise.race([
        storage.getNews(),
        new Promise<never>((_, r) => setTimeout(() => r(new Error("timeout")), 8000)),
      ]) as NewsArticle[];

      // First try: last 2 hours
      const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
      let fresh = all.filter(a => new Date(a.publishedAt) >= twoHoursAgo);

      // Fallback: last 24 hours
      if (fresh.length === 0) {
        const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
        fresh = all.filter(a => new Date(a.publishedAt) >= oneDayAgo);
      }

      // Ultimate fallback: just return the 8 most recent
      if (fresh.length === 0) {
        fresh = all.slice(0, 8);
      }

      res.json(fresh.slice(0, 8));
    } catch {
      try {
        let all = rssMemCache.length > 0 ? rssMemCache : await rssService.fetchAllRSSFeeds();
        if (all.length > 0) { rssMemCache = all; rssMemCacheTime = Date.now(); }
        res.json(all.slice(0, 8));
      } catch { res.json([]); }
    }
  });


  // Sync RSS feeds to database
  app.post("/api/news/sync-rss", requireAuth, async (req, res) => {
    try {
      const articles = await rssService.fetchAllRSSFeeds();
      const savedCount = await storage.saveNews(articles);
      const dedupe = await runDeduplicationPass({
        daysBack: 2,
        maxPairs: 15,
        maxHashBackfill: 24,
        deadlineMs: Date.now() + 20_000,
      }).catch(() => ({ hidden: [] as any[] }));

      // Clear cache after sync
      await storage.clearCache();

      res.json({
        total: articles.length,
        saved: savedCount,
        deduped: dedupe.hidden.length,
        message: `Synchronized ${savedCount} articles from RSS feeds`,
      });
    } catch (error) {
      console.error("Error syncing RSS feeds:", error);
      res.status(500).json({ error: "Failed to sync RSS feeds" });
    }
  });

  // Get all news (with optional pagination: ?page=1&limit=12&lang=pt|en|es)
  app.get("/api/news", async (req, res) => {
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = Math.min(50, parseInt(req.query.limit as string) || 12);
    const offset = (page - 1) * limit;
    const lang = parseLang(req.query.lang);
    try {
      const dbTimeout = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("DB timeout")), 8000)
      );
      const { news, total } = await Promise.race([storage.getNewsPage({ limit, offset }), dbTimeout]);
      if (total === 0) throw new Error("empty");
      const { articles: localized, complete } = await translateArticlesList(news, lang);
      if (complete) {
        setPublicCache(res, lang === "pt" ? 120 : 600, 1800);
      } else {
        setNoStoreCache(res);
      }
      res.json({ news: localized, total, page, limit, lang });
    } catch (err) {
      console.warn("⚠️ DB falhou para /api/news, tentando RSS:", err);
      try {
        let all = rssMemCache.length > 0 ? rssMemCache : await rssService.fetchAllRSSFeeds();
        if (all.length > 0) { rssMemCache = all; rssMemCacheTime = Date.now(); }
        const total = all.length;
        const { articles: paginated, complete } = await translateArticlesList(all.slice(offset, offset + limit), lang);
        if (complete) setPublicCache(res, 60, 300); else setNoStoreCache(res);
        res.json({ news: paginated, total, page, limit, lang });
      } catch (rssErr) {
        console.error("❌ RSS também falhou:", rssErr);
        res.json({ news: [], total: 0, page, limit, lang });
      }
    }
  });

  // Get news by category (with pagination & optional lang)
  app.get("/api/news/category/:category", async (req, res) => {
    const category = req.params.category as NewsCategory;
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = Math.min(50, parseInt(req.query.limit as string) || 12);
    const offset = (page - 1) * limit;
    const sortBy = (req.query.sort as string) === "popular" ? "popular" : "recentes";
    const lang = parseLang(req.query.lang);
    setNoStoreCache(res);
    try {
      const dbTimeout = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("DB timeout")), 5000)
      );
      const { news, total } = await Promise.race([
        storage.getNewsPage({ category, limit, offset, sort: sortBy }),
        dbTimeout,
      ]);
      if (total === 0) throw new Error("empty");
      const { articles: localized } = await translateArticlesList(news, lang);
      res.json({ news: localized, total, page, limit, lang });
    } catch {
      let all = await getNewsFromRSSCache(category);
      if (sortBy === "recentes") {
        all = [...all].sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
      }
      const total = all.length;
      const { articles: localized } = await translateArticlesList(all.slice(offset, offset + limit), lang);
      res.json({ news: localized, total, page, limit, lang });
    }
  });

  // Windy Webcams API v3 (server-side proxy with 5-min cache < 10-min signed URL TTL)
  app.get("/api/webcams", async (req, res) => {
    const scope = req.query.scope === "rj" ? "rj" : req.query.scope === "sp" ? "sp" : "world";
    try {
      const payload = await fetchWindyWebcams(scope);
      setPublicCache(res, payload.webcams.length > 0 ? 300 : 60, 60);
      res.json(payload);
    } catch {
      setNoStoreCache(res);
      res.json({
        scope,
        updatedAt: new Date().toISOString(),
        attribution: { label: "Webcams provided by Windy.com", url: "https://www.windy.com/webcams" },
        webcams: [],
      });
    }
  });

  // Geo language hint from Vercel country header (first-visit default only; never redirects bots)
  app.get("/api/geo/lang", (req, res) => {
    setNoStoreCache(res);
    const country = vercelCountry(req);
    const lang = detectLangFromCountry(country);
    res.json({ country: country || null, lang });
  });

  // Contextual AI-curated HD stock video for Redação ("Olá Carioca") publications
  app.get("/api/media/editorial-video", async (req, res) => {
    try {
      const id = typeof req.query.id === "string" ? req.query.id.trim().slice(0, 120) : "";
      if (!id) {
        setPublicCache(res, 300, 60);
        return res.json({ videoUrl: null });
      }

      const article = await storage.getNewsById(id);
      if (!article || !(article.isManual || article.source === "Olá Carioca" || article.source === "Diário do Carioca")) {
        setPublicCache(res, 300, 60);
        return res.json({ videoUrl: null });
      }

      setCacheTags(res, articleCacheTags(article.id, article.slug));
      const video = await getCachedEditorialVideo(article.id);
      const policy = editorialVideoCachePolicy(video);
      if (policy.mode === "no-store") {
        setNoStoreCache(res);
      } else {
        setPublicCache(res, policy.sMaxAge, policy.swr);
      }
      return res.json(video ?? { videoUrl: null });
    } catch (error) {
      console.error("Error fetching editorial video:", error);
      setNoStoreCache(res);
      return res.json({ videoUrl: null, retryable: true });
    }
  });

  // Permanent evergreen Rio pillar guides ("guia-rio")
  app.get("/api/news/guides", async (req, res) => {
    const lang = parseLang(req.query.lang);
    try {
      const guides = await storage.getGuides();
      const { articles: localized, complete } = await translateArticlesList(guides, lang);
      if (complete) setPublicCache(res, 600, 3600); else setNoStoreCache(res);
      res.json(localized);
    } catch (error) {
      console.error("Error fetching Rio guides:", error);
      res.status(500).json({ error: "Failed to fetch Rio guides" });
    }
  });

  // Redação original articles (featured on Home Hero & "Da Redação" strip)
  app.get("/api/news/originals", async (req, res) => {
    const limit = Math.min(20, parseInt(req.query.limit as string) || 6);
    const lang = parseLang(req.query.lang);
    try {
      // Fetch a wider pool so excluding guides and articles without a real cover photo still fills `limit`
      const fetchLimit = Math.max(limit * 4, 24);
      const allOriginals = await storage.getOriginalArticles(fetchLimit);
      const newsOriginals = allOriginals.filter(
        (a) => !(Array.isArray(a.tags) && a.tags.includes("guia-rio"))
      );
      const pool = newsOriginals.length > 0 ? newsOriginals : allOriginals;
      // Never place empty imageUrl or og-default.png in /api/news/originals highlights (filter BEFORE slice!)
      const withRealPhoto = pool.filter((a) => hasRealCoverPhoto(a));
      // Float front-page leads ("destaque-capa") to the top while keeping newest order
      const sorted = [...withRealPhoto]
        .sort((a, b) => {
          const aLead = a.tags?.includes("destaque-capa") ? 1 : 0;
          const bLead = b.tags?.includes("destaque-capa") ? 1 : 0;
          if (bLead !== aLead) return bLead - aLead;
          return new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime();
        })
        .slice(0, limit);
      const { articles: localized, complete } = await translateArticlesList(sorted, lang);
      if (complete) setPublicCache(res, lang === "pt" ? 60 : 300, 600); else setNoStoreCache(res);
      res.json(localized);
    } catch (error) {
      console.error("Error fetching original articles:", error);
      res.status(500).json({ error: "Failed to fetch original articles" });
    }
  });

  // Most read articles
  app.get("/api/news/most-read", async (req, res) => {
    const limit = Math.min(10, parseInt(req.query.limit as string) || 5);
    const lang = parseLang(req.query.lang);
    try {
      const news = await storage.getMostRead(limit);
      const { articles: localized } = await translateArticlesList(news, lang);
      setNoStoreCache(res);
      res.json(localized);
    } catch {
      // RSS items do not contain portal view counts.
      setNoStoreCache(res);
      res.status(503).json([]);
    }
  });

  // Increment article views — accepts id via POST body to avoid Express path parsing issues
  app.post("/api/news/increment-view", recordArticleView);
  app.post("/api/news/:id/view", recordArticleView);

  // Articles by tag
  app.get("/api/news/tag/:tag", async (req, res) => {
    const tag = req.params.tag.toLowerCase();
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = Math.min(50, parseInt(req.query.limit as string) || 12);
    const offset = (page - 1) * limit;
    const lang = parseLang(req.query.lang);
    try {
      const all = await Promise.race([
        storage.getNews(),
        new Promise<never>((_, r) => setTimeout(() => r(new Error("timeout")), 5000)),
      ]) as NewsArticle[];
      const filtered = all.filter(a => a.tags?.includes(tag));
      const { articles: localized, complete } = await translateArticlesList(filtered.slice(offset, offset + limit), lang);
      if (complete) setPublicCache(res, 180, 600); else setNoStoreCache(res);
      res.json({ news: localized, total: filtered.length, page, limit, tag, lang });
    } catch {
      const all = await getNewsFromRSSCache();
      const filtered = all.filter(a => a.tags?.includes(tag));
      const { articles: localized, complete } = await translateArticlesList(filtered.slice(offset, offset + limit), lang);
      if (complete) setPublicCache(res, 60, 300); else setNoStoreCache(res);
      res.json({ news: localized, total: filtered.length, page, limit, tag, lang });
    }
  });

  // Search news from database
  app.get("/api/news/search", async (req, res) => {
    try {
      const query = req.query.q as string;
      const lang = parseLang(req.query.lang);

      if (!query || query.length < 3) {
        return res.json([]);
      }

      const news = await storage.getNews();

      const searchTerm = query.toLowerCase();
      const results = news.filter(article =>
        article.title.toLowerCase().includes(searchTerm) ||
        article.description.toLowerCase().includes(searchTerm)
      ).slice(0, 15);

      const { articles: localized, complete } = await translateArticlesList(results, lang);
      if (complete) setPublicCache(res, 60, 300); else setNoStoreCache(res);
      res.json(localized);
    } catch (error) {
      console.error("Error searching news:", error);
      res.status(500).json({ error: "Failed to search news" });
    }
  });

  // Get RSS articles (separate from NewsData.io) - MUST be before /:id route
  app.get("/api/news/rss", async (req, res) => {
    try {
      const articles = await rssService.fetchAllRSSFeeds();
      res.json(articles);
    } catch (error) {
      console.error("Error fetching RSS articles:", error);
      res.status(500).json({ error: "Failed to fetch RSS articles" });
    }
  });

  // Get specific news article by ID or slug (with fast DB cache + optional EN/ES translation)
  app.get("/api/news/:id", async (req, res) => {
    try {
      const id = decodeURIComponent(req.params.id);
      const lang = parseLang(req.query.lang);

      // 1. Try the database first
      const article = await storage.getNewsById(id);
      if (article) {
        setCacheTags(res, articleCacheTags(article.id, article.slug));
        const { article: localized, complete } = await translateSingleArticle(article, lang);
        if (complete) setPublicCache(res, 600, 300); else setNoStoreCache(res);
        return res.json(complete ? localized : { ...localized, translationPending: true });
      }

      // 2. Try in-memory RSS cache (never refetch all 20 RSS feeds synchronously on random misses)
      const fromCache = rssMemCache.find(a => a.id === id || a.slug === id || a.url === id);
      if (fromCache) {
        const { article: localized, complete } = await translateSingleArticle(fromCache, lang);
        if (complete) setPublicCache(res, 300, 1200); else setNoStoreCache(res);
        return res.json(localized);
      }

      return res.status(404).json({ error: "Article not found" });
    } catch (error) {
      console.error("Error fetching article:", error);
      res.status(500).json({ error: "Failed to fetch article" });
    }
  });

  // ========== ADMIN NEWS ROUTES (Protected) ==========

  app.get("/api/admin/newsletter/subscribers", requireAuth, async (req, res) => {
    setNoStoreCache(res);
    const user = req.user as { role?: string; isActive?: boolean };
    if (user.role !== "admin" || !user.isActive) return res.sendStatus(403);
    try {
      res.json(await storage.getNewsletterSubscribers());
    } catch {
      res.status(500).json({ error: "Não foi possível consultar os inscritos." });
    }
  });

  app.delete("/api/admin/newsletter/subscribers/:id", requireAuth, async (req, res) => {
    setNoStoreCache(res);
    const user = req.user as { role?: string; isActive?: boolean };
    if (user.role !== "admin" || !user.isActive) return res.sendStatus(403);
    const id = z.string().uuid().safeParse(req.params.id);
    if (!id.success) return res.sendStatus(400);
    try {
      const deleted = await storage.deleteNewsletterSubscriber(id.data);
      return res.sendStatus(deleted ? 204 : 404);
    } catch {
      return res.status(500).json({ error: "Não foi possível excluir o inscrito." });
    }
  });

  // Get all news including drafts (for admin panel)
  app.get("/api/admin/news", requireAuth, async (req, res) => {
    try {
      const news = await storage.getAllNewsForAdmin();
      res.json(news);
    } catch (error) {
      console.error("Error fetching admin news:", error);
      res.status(500).json({ error: "Failed to fetch news" });
    }
  });

  // Create new article
  app.post("/api/admin/news", requireAuth, async (req, res) => {
    try {
      const articleData = createNewsArticleSchema.parse(req.body);
      const article = await storage.createNewsArticle(articleData);
      if (!article.isDraft) schedulePhotoMotion(article.id);

      // Clear cache after creating
      await storage.clearCache();

      res.status(201).json(article);
    } catch (error: any) {
      if (error.name === "ZodError") {
        return res.status(400).json({ error: "Validation error", details: error.errors });
      }
      console.error("Error creating article:", error);
      res.status(500).json({ error: "Failed to create article" });
    }
  });

  // Update article
  app.put("/api/admin/news/:id", requireAuth, async (req, res) => {
    try {
      const { id } = req.params;
      const articleData = updateNewsArticleSchema.parse(req.body);

      const article = await storage.updateNewsArticle(id, articleData);
      if (article.isManual && !article.isDraft && !article.photoMotion) schedulePhotoMotion(article.id);

      // Clear cache after updating
      await storage.clearCache();
      await invalidateArticleCache(article.id, { slug: article.slug, reason: "admin-update" });

      res.json(article);
    } catch (error: any) {
      if (error.name === "ZodError") {
        return res.status(400).json({ error: "Validation error", details: error.errors });
      }
      if (error.message === "Article not found after update") {
        return res.status(404).json({ error: "Article not found" });
      }
      console.error("Error updating article:", error);
      res.status(500).json({ error: "Failed to update article" });
    }
  });

  // Delete article
  app.delete("/api/admin/news/:id", requireAuth, async (req, res) => {
    try {
      const { id } = req.params;
      await storage.deleteNewsArticle(id);

      // Clear cache after deleting
      await storage.clearCache();

      res.json({ message: "Article deleted successfully" });
    } catch (error) {
      console.error("Error deleting article:", error);
      res.status(500).json({ error: "Failed to delete article" });
    }
  });

  // Admin newsroom stats
  app.get("/api/admin/audience-cities", requireAuth, async (req, res) => {
    setNoStoreCache(res);
    const rawDays = parseInt(String(req.query.days || "7"), 10);
    const days = rawDays === 1 ? 1 : rawDays === 30 ? 30 : 7;
    try {
      const todayBrt = new Date().toLocaleDateString("en-CA", {
        timeZone: "America/Sao_Paulo",
      });
      const startDate = new Date(`${todayBrt}T00:00:00-03:00`);
      startDate.setDate(startDate.getDate() - (days - 1));
      const startStr = startDate.toLocaleDateString("en-CA", {
        timeZone: "America/Sao_Paulo",
      });

      const rows = await db.execute(sql`
        SELECT city, region, country, SUM(views)::int AS views
        FROM reader_city_stats
        WHERE day >= ${startStr}::date
        GROUP BY city, region, country
        ORDER BY views DESC, city ASC
      `);
      const list = (Array.isArray(rows) ? rows : []).map((r: any) => ({
        city: String(r.city),
        region: String(r.region || ""),
        country: String(r.country || "BR"),
        views: Number(r.views || 0),
      }));
      const total = list.reduce((sum, item) => sum + item.views, 0);
      res.json({ days, total, cities: list });
    } catch (error) {
      console.error("Error fetching reader cities:", error);
      res.json({ days, total: 0, cities: [] });
    }
  });

  app.get("/api/admin/stats", requireAuth, async (req, res) => {
    setNoStoreCache(res);
    try {
      const [aggRows, eventsCount, subscribersCount, dailyPlan] = await Promise.all([
        db.execute(sql`
          SELECT
            category,
            COUNT(*) FILTER (WHERE is_manual AND NOT is_draft)::int AS originals_published,
            COUNT(*) FILTER (WHERE is_manual AND is_draft)::int AS drafts_count,
            COUNT(*) FILTER (WHERE is_manual AND NOT is_draft AND LENGTH(BTRIM(COALESCE(content, ''))) >= 300)::int AS discover_ready,
            COUNT(*) FILTER (WHERE is_manual)::int AS originals,
            COUNT(*) FILTER (WHERE NOT is_manual)::int AS rss,
            COALESCE(SUM(views), 0)::int AS views
          FROM news_articles
          GROUP BY category
        `),
        storage.getEventsCount(),
        storage.getNewsletterSubscriberCount(),
        getDailyEditorialStatus().catch((err) => {
          console.warn("Error fetching daily editorial status:", err);
          return null;
        }),
      ]);

      let originalsPublished = 0;
      let draftsCount = 0;
      let discoverReadyCount = 0;
      let rssCount = 0;
      let totalViews = 0;

      const byCategory = (Array.isArray(aggRows) ? aggRows : [])
        .map((row: any) => {
          const origPub = Number(row.originals_published || 0);
          const drafts = Number(row.drafts_count || 0);
          const discover = Number(row.discover_ready || 0);
          const originals = Number(row.originals || 0);
          const rss = Number(row.rss || 0);
          const views = Number(row.views || 0);
          originalsPublished += origPub;
          draftsCount += drafts;
          discoverReadyCount += discover;
          rssCount += rss;
          totalViews += views;
          return {
            category: String(row.category || "geral"),
            originals,
            rss,
            views,
          };
        })
        .sort((a, b) => b.views - a.views);

      res.json({
        originalsPublished,
        draftsCount,
        discoverReadyCount,
        rssCount,
        eventsCount,
        subscribersCount,
        totalViews,
        byCategory,
        aiProviders: getAvailableAIProviders(),
        dailyPlan,
      });
    } catch (error) {
      console.error("Error fetching admin stats:", error);
      res.status(500).json({ error: "Failed to fetch admin stats" });
    }
  });

  // Admin AI editorial settings (enabled sections & photo/video preference)
  app.get("/api/admin/ai-stats", requireAuth, async (_req, res) => {
    setNoStoreCache(res);
    try {
      res.json(await getDailyAICallStats());
    } catch (error: any) {
      res.status(500).json({ error: error.message || "Falha ao carregar métricas de IA" });
    }
  });

  app.get("/api/admin/editorial-settings", requireAuth, async (_req, res) => {
    setNoStoreCache(res);
    try {
      res.json(await getEditorialSettings(true));
    } catch (error: any) {
      res.status(500).json({ error: error.message || "Falha ao carregar configurações editoriais" });
    }
  });

  app.put("/api/admin/editorial-settings", requireAuth, async (req, res) => {
    setNoStoreCache(res);
    try {
      const { enabledCategories, dailyMediaMode, dailyVideoQuota } = req.body || {};
      const updated = await saveEditorialSettings({
        enabledCategories,
        dailyMediaMode,
        dailyVideoQuota,
      });
      res.json(updated);
    } catch (error: any) {
      res.status(400).json({ error: error.message || "Falha ao salvar configurações editoriais" });
    }
  });

  // Trigger next planned daily AI slot on demand
  app.post("/api/admin/ai/run-daily-slot", requireAuth, async (req, res) => {
    try {
      const result = await runAIGeneration("manual");
      if (result.skipped) {
        const status = result.reason === "no_ai_provider" ? 503 : result.reason === "error" ? 500 : 409;
        return res.status(status).json(result);
      }
      res.status(201).json(result);
    } catch (error: any) {
      res.status(500).json({ error: error.message || "Falha ao executar pauta diária" });
    }
  });

  app.get("/api/admin/seo/google-deliveries", requireAuth, async (_req, res) => {
    setNoStoreCache(res);
    try {
      res.json(await googleDeliveries());
    } catch {
      res.status(500).json({ error: "Falha ao consultar entregas ao Google" });
    }
  });

  // Manual Google Indexing API reindex trigger
  app.post("/api/admin/seo/reindex", requireAuth, async (req, res) => {
    try {
      const { id } = req.body as { id?: string };
      if (!id) return res.status(400).json({ error: "ID do artigo é obrigatório" });
      const article = await storage.getNewsById(id, true);
      if (!article) return res.status(404).json({ error: "Artigo não encontrado" });
      if (!publishedByNewsroom(article)) {
        return res.status(400).json({ error: "Apenas matérias originais publicadas podem ser reindexadas." });
      }
      const baseUrl = (process.env.SITE_URL || "https://olacarioca.com.br").replace(/\/$/, "");
      const slugOrId = article.slug || article.id;
      const url = `${baseUrl}/noticia/${encodeURIComponent(slugOrId)}`;
      const sent = await seoService.notifyGoogle(url, "URL_UPDATED");
      res.json({ ok: true, url, sent });
    } catch (error: any) {
      console.error("Reindex error:", error);
      res.status(500).json({ error: error.message || "Falha ao reindexar" });
    }
  });

  // AI article generation (2-step: Redator -> Editor Chefe)
  app.post("/api/admin/ai/generate", requireAuth, async (req, res) => {
    try {
      if (!getAvailableAIProviders().defaultProvider) {
        return res.status(503).json({
          error: "Nenhuma chave de IA configurada. Defina GROQ_API_KEY (grátis), GEMINI_API_KEY (grátis) ou ANTHROPIC_API_KEY no .env.",
        });
      }

      const { category, tone, focus, articleIds, provider } = req.body as {
        category?: string;
        tone?: string;
        focus?: string;
        articleIds?: string[];
        provider?: "auto" | "anthropic" | "gemini" | "groq";
      };

      const targetCategory = category || "cidade";

      // Fetch source articles from DB
      let sourceArticles: NewsArticle[];
      let primaryArticleId: string | undefined;
      if (articleIds && articleIds.length > 0) {
        const fetched = await Promise.all(articleIds.map((id) => storage.getNewsById(id)));
        sourceArticles = fetched.filter(Boolean) as NewsArticle[];
        primaryArticleId = sourceArticles[0]?.id;
        // Include category pool so the pipeline can find corroborating articles on the same topic
        if (sourceArticles.length === 1) {
          const pool = await storage.getNews(sourceArticles[0].category as NewsCategory, 20, 0);
          const extras = pool.filter((p) => !p.isManual && p.id !== sourceArticles[0].id);
          sourceArticles = [...sourceArticles, ...extras];
        }
      } else {
        sourceArticles = await storage.getNews(targetCategory as NewsCategory, 20, 0);
        sourceArticles = sourceArticles.filter((a) => !a.isManual);
        if (sourceArticles.length < 5) {
          const adminPool = await storage.getAllNewsForAdmin(targetCategory as NewsCategory);
          const seenIds = new Set(sourceArticles.map((s) => s.id));
          for (const item of adminPool) {
            if (!item.isManual && !seenIds.has(item.id)) {
              sourceArticles.push(item as NewsArticle);
              seenIds.add(item.id);
            }
          }
        }
        if (sourceArticles.length < 2) {
          const fallback = await storage.getNews(undefined, 30, 0);
          sourceArticles = fallback.filter((a) => a.category === targetCategory && !a.isManual);
        }
      }

      if (sourceArticles.length === 0) {
        return res.status(400).json({ error: "Nenhum artigo disponível para a categoria selecionada" });
      }

      const allForImgs = await storage.getAllNewsForAdmin();
      const usedImageUrls = allForImgs
        .filter((a: any) => a.imageUrl)
        .map((a: any) => a.imageUrl as string);

      const generated = await generateArticle({
        category: targetCategory,
        sourceArticles,
        tone: tone as any,
        focus,
        provider,
        primaryArticleId,
        usedImageUrls,
      });

      res.json(generated);
    } catch (error: any) {
      console.error("AI generation error:", error);
      res.status(500).json({ error: error.message || "Falha na geração com IA" });
    }
  });

  // AI Editor Chefe review for existing draft/manual article
  app.post("/api/admin/ai/review", requireAuth, async (req, res) => {
    try {
      if (!getAvailableAIProviders().defaultProvider) {
        return res.status(503).json({
          error: "Nenhuma chave de IA configurada. Defina GROQ_API_KEY (grátis), GEMINI_API_KEY (grátis) ou ANTHROPIC_API_KEY no .env.",
        });
      }
      const { title, description, content, category, provider } = req.body as {
        title: string;
        description: string;
        content: string;
        category: string;
        provider?: "auto" | "anthropic" | "gemini" | "groq";
      };
      if (!title || !content) {
        return res.status(400).json({ error: "Título e conteúdo são obrigatórios para revisão." });
      }
      const reviewed = await reviewArticleWithAI({
        title,
        description: description || "",
        content,
        category: category || "geral",
        provider,
      });
      res.json(reviewed);
    } catch (error: any) {
      console.error("AI review error:", error);
      res.status(500).json({ error: error.message || "Falha na revisão editorial" });
    }
  });

  // Save AI-generated article
  app.post("/api/admin/ai/save", requireAuth, async (req, res) => {
    try {
      const { title, description, content, category, tags, isDraft, imageUrl, mediaPreference } = req.body;

      if (!title || !description || !category) {
        return res.status(400).json({ error: "Campos obrigatórios: title, description, category" });
      }

      const article = await storage.createNewsArticle({
        title,
        description,
        content,
        category,
        tags: tags || [],
        source: "Olá Carioca",
        author: (req.user as any)?.name || "Redação",
        imageUrl,
        isManual: true,
        isDraft: isDraft ?? false,
      });

      // Apply explicit user choice (photo | video | auto)
      try {
        if (mediaPreference === "photo") {
          await cachePhotoOnlyDecision(article, "Definido manualmente no Estúdio IA como foto em movimento.");
        } else if (mediaPreference === "video") {
          await resolveAndCacheEditorialVideo(article, {
            allowSafeThematicFallback: true,
            dailyCapReached: false,
          });
        } else if (mediaPreference === "auto") {
          const settings = await getEditorialSettings();
          if (settings.dailyMediaMode === "photo") {
            await cachePhotoOnlyDecision(article, "Configurado no admin como somente foto em movimento.");
          } else {
            const capped = settings.dailyMediaMode !== "video" && (await getTodayManualArticlesWithVideoCount()).videoCount >= (settings.dailyVideoQuota ?? DAILY_EDITORIAL_VIDEO_QUOTA);
            await resolveAndCacheEditorialVideo(article, {
              allowSafeThematicFallback: true,
              dailyCapReached: capped,
            });
          }
        }
      } catch (vidErr: any) {
        console.warn("⚠️  [AI Save] Preferência de mídia ignorada:", vidErr?.message || vidErr);
      }

      if (!article.isDraft) schedulePhotoMotion(article.id);
      await storage.clearCache();
      await invalidateArticleCache(article.id, { slug: article.slug, reason: "ai-save" });
      res.status(201).json(article);
    } catch (error: any) {
      console.error("AI save error:", error);
      res.status(500).json({ error: "Falha ao salvar artigo" });
    }
  });

  app.get("/api/admin/riotur/dining", requireAuth, async (req, res) => {
    setNoStoreCache(res);
    try {
      res.json(await getDining(parseLang(req.query.lang)));
    } catch {
      res.status(503).json({ error: "Riotur indisponível" });
    }
  });

  app.get("/api/riotur/dining", async (req, res) => {
    try {
      const venues = await getDining(parseLang(req.query.lang));
      const picks = await dailyIds(venues, diningDay());
      const byId = new Map(venues.map(v => [v.id, v]));
      setPublicCache(res, 900, 60);
      res.json(picks.slice(0, 5).flatMap((id, i) => {
        const venue = byId.get(id);
        return venue ? [{ ...venue, dailyPosition: i + 1 }] : [];
      }));
    } catch {
      setNoStoreCache(res);
      res.status(503).json({ error: "Riotur indisponível" });
    }
  });

  // Get all events (with caching + optional EN/ES translation)
  app.get("/api/events", async (req, res) => {
    try {
      const lang = parseLang(req.query.lang);
      let events = await storage.getCachedEvents();

      if (!events) {
        events = await eventsService.fetchEvents();
        await storage.setCachedEvents(events);
      }

      const { events: localized, complete } = await translateEventsList(events, lang);
      if (complete) {
        setPublicCache(res, lang === "pt" ? 300 : 600, 1800);
      } else {
        setNoStoreCache(res);
      }
      res.json(localized);
    } catch (error) {
      console.error("Error fetching events:", error);
      res.status(500).json({ error: "Failed to fetch events" });
    }
  });

  // Get events by category
  app.get("/api/events/category/:category", async (req, res) => {
    try {
      const category = req.params.category as NewsCategory;
      const lang = parseLang(req.query.lang);
      const events = await eventsService.fetchEvents(category);
      const { events: localized, complete } = await translateEventsList(events, lang);
      if (complete) {
        setPublicCache(res, lang === "pt" ? 300 : 600, 1800);
      } else {
        setNoStoreCache(res);
      }
      res.json(localized);
    } catch (error) {
      console.error("Error fetching events by category:", error);
      res.status(500).json({ error: "Failed to fetch events" });
    }
  });

  // Get recent matches
  app.get("/api/sports/matches", async (req, res) => {
    try {
      const matches = await sportsService.getRecentMatches();
      res.set("Cache-Control", "public, max-age=1800"); // 30 min browser cache
      res.json(matches);
    } catch (error) {
      console.error("Error fetching matches:", error);
      res.status(500).json({ error: "Failed to fetch matches" });
    }
  });

  // Get next matches
  app.get("/api/sports/next", async (req, res) => {
    try {
      const matches = await sportsService.getNextMatches();
      res.set("Cache-Control", "public, max-age=1800");
      res.json(matches);
    } catch (error) {
      console.error("Error fetching next matches:", error);
      res.status(500).json({ error: "Failed to fetch next matches" });
    }
  });

  // Get team info
  app.get("/api/sports/team/:teamName", async (req, res) => {
    try {
      const teamName = req.params.teamName as "flamengo" | "fluminense" | "vasco" | "botafogo";
      const team = await sportsService.getTeamInfo(teamName);

      if (!team) {
        return res.status(404).json({ error: "Team not found" });
      }

      res.json(team);
    } catch (error) {
      console.error("Error fetching team info:", error);
      res.status(500).json({ error: "Failed to fetch team info" });
    }
  });

  // Fix Gazeta do Povo in Esportes
  app.post("/api/news/fix-gazeta", requireAuth, async (req, res) => {
    try {
      const { db } = await import("../db/index.js");
      const { newsArticles } = await import("../shared/schema.js");
      const { like, and, eq } = await import("drizzle-orm");

      await db.delete(newsArticles)
        .where(
          and(
            like(newsArticles.source, "%Gazeta do Povo%"),
            eq(newsArticles.category, "esportes")
          )
        );

      await storage.clearCache();
      res.json({ message: "Deleted Gazeta do Povo from Esportes" });
    } catch (error) {
      console.error("Error fixing gazeta:", error);
      res.status(500).json({ error: "Failed to fix" });
    }
  });

  // Clear cache endpoint (for manual refresh)
  app.post("/api/cache/clear", requireAuth, async (req, res) => {
    try {
      await storage.clearCache();
      res.json({ message: "Cache cleared successfully" });
    } catch (error) {
      console.error("Error clearing cache:", error);
      res.status(500).json({ error: "Failed to clear cache" });
    }
  });

  // Recategorize non-manual articles in DB using improved categorization logic
  app.post("/api/news/recategorize", requireAuth, async (req, res) => {
    try {
      const { db } = await import("../db/index.js");
      const { newsArticles } = await import("../shared/schema.js");
      const { resolveCorrectCategory } = await import("../shared/categorization.js");
      const { eq } = await import("drizzle-orm");

      const allArticles = await db.select().from(newsArticles).where(eq(newsArticles.isManual, false));
      let changed = 0;
      const changes: { title: string; from: string; to: string }[] = [];

      for (const article of allArticles) {
        const newCategory = resolveCorrectCategory({
          title: article.title,
          description: article.description,
          source: article.source,
          category: article.category as any,
          isManual: article.isManual,
        });

        if (newCategory !== article.category) {
          await db.update(newsArticles)
            .set({ category: newCategory })
            .where(eq(newsArticles.id, article.id));
          changes.push({
            title: article.title.substring(0, 80),
            from: article.category,
            to: newCategory,
          });
          changed++;
        }
      }

      await storage.clearCache();
      res.json({
        message: `Recategorized ${changed} articles out of ${allArticles.length}`,
        total: allArticles.length,
        changed,
        changes: changes.slice(0, 30), // Show first 30 changes
      });
    } catch (error) {
      console.error("Error recategorizing:", error);
      res.status(500).json({ error: "Failed to recategorize" });
    }
  });

  // Sync external events (Sympla + Eventbrite)
  app.post("/api/events/sync", requireAuth, async (req, res) => {
    try {
      const result = await eventsService.syncExternalEvents();
      res.json({
        message: "Events synced successfully",
        ...result,
      });
    } catch (error) {
      console.error("Error syncing external events:", error);
      res.status(500).json({ error: "Failed to sync events" });
    }
  });


  // API Health Check and Diagnostics
  app.get("/api/health", async (req, res) => {
    // Check cache status WITHOUT triggering cache population
    const cacheStatus = {
      news_cached: !!(await storage.getCachedNews()),
      events_cached: !!(await storage.getCachedEvents()),
    };

    const diagnostics: any = {
      timestamp: new Date().toISOString(),
      apis: {
        database: {
          name: "PostgreSQL",
          configured: !!process.env.DATABASE_URL,
          status: "unknown",
          message: "",
        },
        newsdata: {
          name: "NewsData.io",
          configured: !!process.env.NEWSDATA_API_KEY,
          status: "unknown",
          message: "",
        },
        thesportsdb: {
          name: "ESPN Sports API",
          configured: true,
          status: "unknown",
          message: "",
        },
        sympla: {
          name: "Sympla",
          configured: !!process.env.SYMPLA_API_KEY,
          status: process.env.SYMPLA_API_KEY ? "configured" : "not_configured",
          message: process.env.SYMPLA_API_KEY ? "API key configured" : "API key not configured",
        },
        eventbrite: {
          name: "Eventbrite",
          configured: !!process.env.EVENTBRITE_API_KEY,
          status: process.env.EVENTBRITE_API_KEY ? "configured" : "not_configured",
          message: process.env.EVENTBRITE_API_KEY ? "API key configured" : "API key not configured",
        },
        rss_feeds: {
          name: "RSS Feeds (Portais ativos)",
          configured: true,
          status: "active",
          message: "Agência Brasil, CNN Brasil, Metrópoles, Jornal O Dia, GloboEsporte, Veja Rio, Gazeta do Povo, BBC Brasil, Prefeitura do Rio (CET-Rio, Transportes e BRT), COR-Rio (trânsito, metrô e Alerta Rio)",
        },
        events_feeds: {
          name: "Eventos RJ (Veja Rio Programe-se + Blogger)",
          configured: true,
          status: "active",
          message: "Fontes gratuitas de eventos culturais no Rio ativas",
        },
        gemini: {
          name: "Google Gemini AI",
          configured: !!process.env.GEMINI_API_KEY,
          status: "unknown",
          message: "",
        },
        groq: {
          name: "Groq AI (GPT-OSS 120B — Grátis)",
          configured: !!process.env.GROQ_API_KEY,
          status: process.env.GROQ_API_KEY ? "active" : "not_configured",
          message: process.env.GROQ_API_KEY
            ? `GROQ_API_KEY configurada (${process.env.GROQ_MODEL || "openai/gpt-oss-120b"})`
            : "Opcional (grátis) — adicione GROQ_API_KEY no .env",
        },
        anthropic: {
          name: "Anthropic Claude (Editor Chefe)",
          configured: !!process.env.ANTHROPIC_API_KEY,
          status: process.env.ANTHROPIC_API_KEY ? "active" : "not_configured",
          message: process.env.ANTHROPIC_API_KEY
            ? "ANTHROPIC_API_KEY configurada"
            : "Opcional — adicione ANTHROPIC_API_KEY no .env para revisão com Claude",
        },
        pexels: {
          name: "Pexels Stock Photos",
          configured: !!process.env.PEXELS_API_KEY,
          status: "unknown",
          message: "",
        },
        pixabay: {
          name: "Pixabay Stock Photos",
          configured: !!process.env.PIXABAY_API_KEY,
          status: "unknown",
          message: "",
        },
      },
      cache: cacheStatus,
    };

    // Test Database
    try {
      await storage.getNews(undefined, 1, 0);
      diagnostics.apis.database.status = "active";
      diagnostics.apis.database.message = "PostgreSQL conectado";
    } catch (error: any) {
      diagnostics.apis.database.status = "error";
      diagnostics.apis.database.message = `Error: ${error.message}`;
    }

    // Test NewsData.io
    try {
      if (process.env.NEWSDATA_API_KEY) {
        const axios = (await import("axios")).default;
        const response = await axios.get("https://newsdata.io/api/1/news", {
          params: {
            apikey: process.env.NEWSDATA_API_KEY,
            country: "br",
            language: "pt",
            q: "brasil",
          },
          timeout: 5000,
        });

        if (response.status === 200 && response.data?.results) {
          diagnostics.apis.newsdata.status = "active";
          diagnostics.apis.newsdata.message = `API working - ${response.data.results.length} results`;
        }
      } else {
        diagnostics.apis.newsdata.status = "not_configured";
        diagnostics.apis.newsdata.message = "API key not configured - using mock data";
      }
    } catch (error: any) {
      diagnostics.apis.newsdata.status = "error";
      if (error.response?.status === 401) {
        diagnostics.apis.newsdata.message = "API key invalid or expired (401 Unauthorized)";
      } else {
        diagnostics.apis.newsdata.message = `Error: ${error.message}`;
      }
    }

    // Test ESPN Sports API (used by SportsService)
    try {
      const axios = (await import("axios")).default;
      const response = await axios.get("https://site.api.espn.com/apis/site/v2/sports/soccer/bra.1/teams/819", {
        timeout: 5000,
      });

      if (response.status === 200 && response.data?.team) {
        diagnostics.apis.thesportsdb.status = "active";
        diagnostics.apis.thesportsdb.message = "ESPN API working - free public tier active";
      }
    } catch (error: any) {
      diagnostics.apis.thesportsdb.status = "error";
      diagnostics.apis.thesportsdb.message = `Error: ${error.message}`;
    }

    // Test Gemini
    try {
      if (process.env.GEMINI_API_KEY) {
        const { geminiJson } = await import("./services/gemini.js");
        const text = await geminiJson('Retorne {"ok":true}');
        if (text) {
          diagnostics.apis.gemini.status = "active";
          diagnostics.apis.gemini.message = "API working correctly";
        }
      } else {
        diagnostics.apis.gemini.status = "not_configured";
        diagnostics.apis.gemini.message = "GEMINI_API_KEY missing in environment";
      }
    } catch (error: any) {
      diagnostics.apis.gemini.status = "error";
      diagnostics.apis.gemini.message = `Error: ${error.message}`;
    }

    // Test Pexels Stock Photos
    try {
      if (process.env.PEXELS_API_KEY) {
        const axios = (await import("axios")).default;
        const response = await axios.get(
          "https://api.pexels.com/v1/search?query=Rio&per_page=1&orientation=landscape",
          {
            headers: { Authorization: process.env.PEXELS_API_KEY },
            timeout: 5000,
          }
        );

        if (response.status === 200 && Array.isArray(response.data?.photos)) {
          diagnostics.apis.pexels.status = "active";
          diagnostics.apis.pexels.message = "Pexels API ativa (fotos HD >= 1200px)";
        } else {
          diagnostics.apis.pexels.status = "error";
          diagnostics.apis.pexels.message = `HTTP ${response.status} ou resposta inesperada`;
        }
      } else {
        diagnostics.apis.pexels.status = "not_configured";
        diagnostics.apis.pexels.message = "PEXELS_API_KEY não configurada";
      }
    } catch (error: any) {
      diagnostics.apis.pexels.status = "error";
      diagnostics.apis.pexels.message = error?.response?.status
        ? `HTTP ${error.response.status} ao validar Pexels`
        : "Falha de rede ao validar Pexels";
    }

    // Test Pixabay Stock Photos
    try {
      if (process.env.PIXABAY_API_KEY) {
        const axios = (await import("axios")).default;
        const response = await axios.get("https://pixabay.com/api/", {
          params: {
            key: process.env.PIXABAY_API_KEY,
            q: "Rio",
            per_page: 3,
            image_type: "photo",
          },
          timeout: 5000,
        });

        if (response.status === 200 && Array.isArray(response.data?.hits)) {
          diagnostics.apis.pixabay.status = "active";
          diagnostics.apis.pixabay.message = "Pixabay API ativa (fotos HD >= 1200px)";
        } else {
          diagnostics.apis.pixabay.status = "error";
          diagnostics.apis.pixabay.message = `HTTP ${response.status} ou resposta inesperada`;
        }
      } else {
        diagnostics.apis.pixabay.status = "not_configured";
        diagnostics.apis.pixabay.message = "PIXABAY_API_KEY não configurada";
      }
    } catch (error: any) {
      diagnostics.apis.pixabay.status = "error";
      diagnostics.apis.pixabay.message = error?.response?.status
        ? `HTTP ${error.response.status} ao validar Pixabay`
        : "Falha de rede ao validar Pixabay";
    }

    res.json(diagnostics);
  });

  // ========== RSS FEED ==========
  app.get("/rss.xml", async (req, res) => {
    try {
      const articles = await storage.getOriginalArticles(50);
      const baseUrl = (process.env.SITE_URL || `${req.protocol}://${req.get("host")}`).replace(/\/$/, "");

      const items = articles.map(a => {
        const pubDate = new Date(a.publishedAt).toUTCString();
        const link = `${baseUrl}/noticia/${encodeURIComponent(a.slug || a.id)}`;
        const desc = (a.description || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
        const title = a.title.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
        const safeImg = a.imageUrl ? a.imageUrl.replace(/&/g, "&amp;").replace(/"/g, "&quot;") : "";
        return `
    <item>
      <title>${title}</title>
      <link>${link}</link>
      <description>${desc}</description>
      <pubDate>${pubDate}</pubDate>
      <guid isPermaLink="true">${link}</guid>
      <category>${a.category}</category>
      ${a.author ? `<author>${a.author}</author>` : ""}
      ${safeImg ? `<enclosure url="${safeImg}" type="image/jpeg"/>\n      <media:content url="${safeImg}" medium="image" width="1200" height="675"/>` : ""}
    </item>`;
      }).join("");

      const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/">
  <channel>
    <title>Olá Carioca</title>
    <link>${baseUrl}</link>
    <description>Portal de Notícias do Rio de Janeiro — Cidade, Esportes, Cultura, Shows e Gastronomia.</description>
    <language>pt-BR</language>
    <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>
    <atom:link href="${baseUrl}/rss.xml" rel="self" type="application/rss+xml"/>
    <image>
      <url>${baseUrl}/favicon.ico</url>
      <title>Olá Carioca</title>
      <link>${baseUrl}</link>
    </image>${items}
  </channel>
</rss>`;

      res.set("Content-Type", "application/rss+xml; charset=utf-8");
      res.set("Cache-Control", "public, max-age=900"); // 15 min
      res.send(xml);
    } catch (error) {
      res.status(500).send("Erro ao gerar RSS");
    }
  });

  // ========== SITEMAP ==========
  app.get("/sitemap.xml", async (req, res) => {
    try {
      const articles = await storage.getOriginalArticles(5000);
      const baseUrl = (process.env.SITE_URL || "https://olacarioca.com.br").replace(/\/$/, "");

      const categories = ["geral", "esportes", "cultura", "shows", "gastronomia", "internacional", "vida-noturna", "cidade", "regiao-metropolitana"];

      type SitemapUrl = { loc: string; priority: string; changefreq: string; lastmod?: string; links?: string };

      const staticUrls: SitemapUrl[] = [
        { loc: baseUrl, priority: "1.0", changefreq: "hourly" },
        ...categories.map(c => ({
          loc: `${baseUrl}/categoria/${c}`,
          priority: "0.8",
          changefreq: "hourly",
        })),
        { loc: `${baseUrl}/sobre`, priority: "0.4", changefreq: "monthly" },
        { loc: `${baseUrl}/contato`, priority: "0.4", changefreq: "monthly" },
        { loc: `${baseUrl}/privacidade`, priority: "0.4", changefreq: "monthly" },
        { loc: `${baseUrl}/termos`, priority: "0.4", changefreq: "monthly" },
      ];

      const versions = await articleVersions(articles, baseUrl);
      const articleUrls: SitemapUrl[] = versions.flatMap(group => group.map(({ article: a, url }) => ({
        loc: url,
        links: alternates(group, true),
        lastmod:    new Date(a.guideUpdate?.updatedAt || a.publishedAt).toISOString().split("T")[0],
        priority:   Array.isArray(a.tags) && a.tags.includes("guia-rio") ? "0.95" : "0.9",
        changefreq: "weekly",
      })));

      const allUrls = [...staticUrls, ...articleUrls];

      const urlEntries = allUrls.map(u =>
        `  <url>\n    <loc>${u.loc}</loc>\n${u.links ? "    " + u.links + "\n" : ""}${u.lastmod ? `    <lastmod>${u.lastmod}</lastmod>\n` : ""}    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`
      ).join("\n");

      const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urlEntries}
</urlset>`;

      res.set("Content-Type", "application/xml; charset=utf-8");
      trackGoogleDelivery(req, res, versions.flat());
      res.send(xml);
    } catch (error) {
      res.status(500).send("Erro ao gerar sitemap");
    }
  });

  // ========== LLMS.TXT (AI Search / GEO discovery) ==========
  app.get("/llms.txt", async (req, res) => {
    try {
      const baseUrl = (process.env.SITE_URL || `${req.protocol}://${req.get("host")}`).replace(/\/$/, "");
      const body = await buildLlmsTxt(baseUrl);
      res.set("Content-Type", "text/plain; charset=utf-8");
      setPublicCache(res, 900, 3600);
      return res.send(body);
    } catch (error) {
      console.error("Erro ao gerar llms.txt:", error);
      return res.status(500).send("# Olá Carioca\n");
    }
  });

  // Helper to read built SPA HTML template once and cache in memory
  let cachedSpaTemplate = "";
  async function readSpaTemplate(req: Request): Promise<string> {
    if (cachedSpaTemplate) return cachedSpaTemplate;
    const candidates = [
      path.resolve(process.cwd(), "dist", "app.html"),
      path.resolve(process.cwd(), "dist", "index.html"),
      path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "dist", "app.html"),
      path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "dist", "index.html"),
    ];
    for (const p of candidates) {
      if (fs.existsSync(p)) {
        cachedSpaTemplate = await fs.promises.readFile(p, "utf-8");
        return cachedSpaTemplate;
      }
    }
    const axios = (await import("axios")).default;
    const baseUrl = (process.env.SITE_URL || `${req.protocol}://${req.get("host")}`).replace(/\/$/, "");
    for (const file of ["/app.html", "/index.html"]) {
      try {
        const r = await axios.get(`${baseUrl}${file}`, { timeout: 5000, responseType: "text" });
        if (typeof r.data === "string" && r.data.includes("id=\"root\"")) {
          cachedSpaTemplate = r.data;
          return cachedSpaTemplate;
        }
      } catch {
        // try next
      }
    }
    return "";
  }

  // Serve SSR HTML for Home, Categories, Institutional, Articles, Tags + real HTTP 404/503 (Vercel / production)
  if (process.env.VERCEL || process.env.NODE_ENV === "production") {
    if (!process.env.VERCEL) {
      const distCandidates = [
        path.resolve(process.cwd(), "dist"),
        path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "dist"),
      ];
      const staticDir = distCandidates.find((p) => fs.existsSync(p));
      if (staticDir) {
        app.use(express.static(staticDir, { index: false }));
      }
    }

    app.get(/^\/(?!api\/|assets\/|videos\/).*/, async (req: Request, res: Response) => {
      try {
        const baseHtml = await readSpaTemplate(req);
        if (!baseHtml) return res.status(500).send("Template not found");
        const ssr = await resolvePageSSR(req.path, baseHtml, req);
        if (ssr.status === 301 && ssr.redirectUrl) {
          return res.redirect(301, ssr.redirectUrl);
        }
        if (ssr.status === 503) {
          setNoStoreCache(res);
          res.set("Retry-After", "60");
        } else if (ssr.cache === "nostore") {
          setNoStoreCache(res);
        } else {
          setHtmlPublicCache(res, 300, 3600);
        }
        return res.status(ssr.status).set({ "Content-Type": "text/html; charset=utf-8" }).send(ssr.html);
      } catch (err) {
        console.error("[SSR] error:", err);
        setNoStoreCache(res);
        res.set("Retry-After", "60");
        return res.status(503).send("Service temporarily unavailable");
      }
    });
  }

  const httpServer = createServer(app);

  return httpServer;
}
