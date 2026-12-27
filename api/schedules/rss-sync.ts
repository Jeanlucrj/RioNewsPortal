import "dotenv/config";
import { handleSchedule } from "@vercel/schedules";
import { RSSService } from "../../server/services/rss-service.js";
import { EventsService } from "../../server/services/events-service.js";
import { translateArticlesList, translateEventsList } from "../../server/services/translation-service.js";
import { storage } from "../../server/storage.js";
import { ensureDiningPicks } from "../../server/services/dining-picks.js";

export const POST = handleSchedule(async (metadata) => {
  console.log(`⏰ [Schedule:${metadata.name}] exec=${metadata.executionId} at=${metadata.scheduledAt.toISOString()}`);
  const rssService = new RSSService();
  const eventsService = new EventsService();

  const [articles] = await Promise.all([
    rssService.fetchAllRSSFeeds(),
    ensureDiningPicks().catch(() => console.warn("Falha ao preparar destaques da Riotur")),
  ]);
  const saved = await storage.saveNews(articles);
  await eventsService.syncExternalEvents().catch((err) =>
    console.warn("⚠️  [Schedule:rss-sync] Falha eventos:", err?.message || err)
  );
  const deletedNews = await storage.cleanupOldNews(15);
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

  console.log(`✅ [Schedule:rss-sync] fetched=${articles.length} saved=${saved} deletedNews=${deletedNews} deletedEvents=${deletedEvents}`);
});
