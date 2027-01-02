import "dotenv/config";
import { handleSchedule } from "@vercel/schedules";
import { EventsService } from "../../server/services/events-service.js";
import { recategorizeRecentArticles } from "../../server/services/recategorization-service.js";
import { storage } from "../../server/storage.js";

/**
 * Separated hourly maintenance schedule: recategorization, events sync,
 * old news/events cleanup, and cache clear — kept off the top-of-hour RSS fetch.
 */
export const POST = handleSchedule(async (metadata) => {
  const startedAt = Date.now();
  console.log(`⏰ [Schedule:${metadata.name}] exec=${metadata.executionId} at=${metadata.scheduledAt.toISOString()}`);

  const tRecat = Date.now();
  const recat = await recategorizeRecentArticles(20).catch((err) => {
    console.warn("⚠️  [Schedule:news-maintenance] Falha recategorização:", err?.message || err);
    return { scanned: 0, changed: 0, moves: [] };
  });
  const recatMs = Date.now() - tRecat;

  const tEvents = Date.now();
  const eventsService = new EventsService();
  let eventsOk = true;
  await eventsService.syncExternalEvents().catch((err) => {
    eventsOk = false;
    console.warn("⚠️  [Schedule:news-maintenance] Falha eventos:", err?.message || err);
  });
  const eventsMs = Date.now() - tEvents;

  const tClean = Date.now();
  const deletedNews = await storage.cleanupOldNews(20).catch(() => 0);
  const deletedEvents = await storage.cleanupOldEvents(30).catch(() => 0);
  await storage.clearCache().catch(() => {});
  const cleanupMs = Date.now() - tClean;

  console.log(
    `✅ [Schedule:news-maintenance] recategorized=${recat.changed}/${recat.scanned} recatMs=${recatMs} eventsOk=${eventsOk} eventsMs=${eventsMs} deletedNews=${deletedNews} deletedEvents=${deletedEvents} cleanupMs=${cleanupMs} totalMs=${Date.now() - startedAt}`
  );
});
