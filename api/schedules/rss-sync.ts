import "dotenv/config";
import { handleSchedule } from "@vercel/schedules";
import { RSSService } from "../../server/services/rss-service.js";
import { EventsService } from "../../server/services/events-service.js";
import { storage } from "../../server/storage.js";

export const POST = handleSchedule(async (metadata) => {
  console.log(`⏰ [Schedule:${metadata.name}] exec=${metadata.executionId} at=${metadata.scheduledAt.toISOString()}`);
  const rssService = new RSSService();
  const eventsService = new EventsService();

  const articles = await rssService.fetchAllRSSFeeds();
  const saved = await storage.saveNews(articles);
  await eventsService.syncExternalEvents().catch((err) =>
    console.warn("⚠️  [Schedule:rss-sync] Falha eventos:", err?.message || err)
  );
  const deletedNews = await storage.cleanupOldNews(15);
  const deletedEvents = await storage.cleanupOldEvents(30);
  await storage.clearCache();

  console.log(`✅ [Schedule:rss-sync] fetched=${articles.length} saved=${saved} deletedNews=${deletedNews} deletedEvents=${deletedEvents}`);
});
