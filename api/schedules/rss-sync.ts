import "dotenv/config";
import { handleSchedule } from "@vercel/schedules";
import { RSSService } from "../../server/services/rss-service.js";
import { metroService } from "../../server/services/metro-service.js";
import { EventsService } from "../../server/services/events-service.js";
import { translateArticlesList, translateEventsList } from "../../server/services/translation-service.js";
import { storage } from "../../server/storage.js";
import { ensureDiningPicks } from "../../server/services/dining-picks.js";
import { preparePhotoMotion } from "../../server/services/photo-motion.js";
import { fillMissingTranslations } from "../../server/services/article-versions.js";
import { recategorizeRecentArticles } from "../../server/services/recategorization-service.js";
import { runDeduplicationPass } from "../../server/services/news-dedupe.js";

export const POST = handleSchedule(async (metadata) => {
  const startedAt = Date.now();
  const isTopOfHour = metadata.scheduledAt.getUTCMinutes() === 0;
  console.log(`⏰ [Schedule:${metadata.name}] exec=${metadata.executionId} at=${metadata.scheduledAt.toISOString()} full=${isTopOfHour}`);

  const translations = storage.getOriginalArticles(5000)
    .then(articles => fillMissingTranslations(
      articles.filter(article => article.source === "Olá Carioca"),
      metadata.scheduledAt.getTime()
    ))
    .then(result => console.log("[newsroom-translations]", JSON.stringify(result)))
    .catch(() => console.warn("Falha ao completar traduções da redação"));

  // Every 15-minute run ALSO checks held/pending duplicate candidates (released after max 15m if AI fails)
  if (!isTopOfHour) {
    const [, dedupe] = await Promise.all([
      translations,
      runDeduplicationPass({
        onlyPending: true,
        daysBack: 2,
        maxPairs: 15,
        maxHashBackfill: 16,
        maxHoldMinutes: 15,
        deadlineMs: Date.now() + 28_000,
      }).catch((err) => {
        console.warn("⚠️  [Schedule:rss-sync] Falha deduplicação pendentes:", err?.message || err);
        return { scanned: 0, hashed: 0, candidates: 0, cachedHits: 0, aiChecks: 0, aiFailures: 0, deferred: 0, released: 0, durationMs: 0, hidden: [] };
      }),
    ]);
    console.log(
      `✅ [Schedule:rss-sync:dedupe-15m] checked=${dedupe.aiChecks} hidden=${dedupe.hidden.length} deferred=${dedupe.deferred} released=${dedupe.released} durationMs=${Date.now() - startedAt}`
    );
    return;
  }

  const rssService = new RSSService();
  const eventsService = new EventsService();

  const [articles, metroArticles] = await Promise.all([
    rssService.fetchAllRSSFeeds(),
    metroService.fetchAllMetroNews().catch((err) => {
      console.warn("⚠️  [Schedule:rss-sync] Falha Região Metropolitana:", err?.message || err);
      return [];
    }),
    ensureDiningPicks().catch(() => console.warn("Falha ao preparar destaques da Riotur")),
    preparePhotoMotion().catch(() => console.warn("Falha ao preparar movimentos de fotos")),
    translations,
  ]);
  const saved = await storage.saveNews([...articles, ...metroArticles]);
  // Check held suspicious articles right away inside the 60s function budget
  const dedupe = await runDeduplicationPass({
    daysBack: 2,
    maxPairs: 15,
    maxHashBackfill: 24,
    maxHoldMinutes: 15,
    deadlineMs: Math.min(Date.now() + 20_000, startedAt + 48_000),
  }).catch((err) => {
    console.warn("⚠️  [Schedule:rss-sync] Falha deduplicação:", err?.message || err);
    return { scanned: 0, hashed: 0, candidates: 0, cachedHits: 0, aiChecks: 0, aiFailures: 0, deferred: 0, released: 0, durationMs: 0, hidden: [] };
  });
  const recat = await recategorizeRecentArticles(20).catch((err) => {
    console.warn("⚠️  [Schedule:rss-sync] Falha recategorização:", err?.message || err);
    return { scanned: 0, changed: 0, moves: [] };
  });
  await eventsService.syncExternalEvents().catch((err) =>
    console.warn("⚠️  [Schedule:rss-sync] Falha eventos:", err?.message || err)
  );
  const deletedNews = await storage.cleanupOldNews(20);
  const deletedEvents = await storage.cleanupOldEvents(30);
  await storage.clearCache();

  // Incrementally pre-warm ES & EN translations for the top 16 newest articles + top 12 events
  try {
    const latest = await storage.getNews(undefined, 16, 0);
    await translateArticlesList(latest, "es");
    await translateArticlesList(latest, "en");
    const events = (await storage.getEvents()).slice(0, 12);
    await translateEventsList(events, "es");
    await translateEventsList(events, "en");
  } catch (err: any) {
    console.warn("⚠️  [Schedule:rss-sync] Pre-warm i18n falhou:", err?.message || err);
  }

  console.log(
    `✅ [Schedule:rss-sync] fetched=${articles.length} metro=${metroArticles.length} saved=${saved} checked=${dedupe.aiChecks} hidden=${dedupe.hidden.length} deferred=${dedupe.deferred} released=${dedupe.released} hashed=${dedupe.hashed} recategorized=${recat.changed}/${recat.scanned} deletedNews=${deletedNews} deletedEvents=${deletedEvents} durationMs=${Date.now() - startedAt}`
  );
});
