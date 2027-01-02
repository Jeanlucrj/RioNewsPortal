import "dotenv/config";
import { handleSchedule } from "@vercel/schedules";
import { fillMissingTranslations } from "../../server/services/article-versions.js";
import { translateArticlesList, translateEventsList } from "../../server/services/translation-service.js";
import { storage } from "../../server/storage.js";

/**
 * Separated translation schedule so hourly RSS fetching never exceeds 60s.
 * Runs newsroom translations + ES/EN pre-warm for latest articles & events.
 */
export const POST = handleSchedule(async (metadata) => {
  const startedAt = Date.now();
  console.log(`⏰ [Schedule:${metadata.name}] exec=${metadata.executionId} at=${metadata.scheduledAt.toISOString()}`);

  const tNewsroomStart = Date.now();
  let newsroomSummary = { pending: 0, attempted: 0, completed: 0, remaining: 0 };
  try {
    const originals = await storage.getOriginalArticles(5000);
    newsroomSummary = await fillMissingTranslations(
      originals.filter((article) => article.source === "Olá Carioca"),
      metadata.scheduledAt.getTime()
    );
  } catch (err: any) {
    console.warn("⚠️  [Schedule:news-translations] Falha traduções redação:", err?.message || err);
  }
  const newsroomMs = Date.now() - tNewsroomStart;

  let prewarmMs = 0;
  let prewarmOk = true;
  if (Date.now() - startedAt < 35_000) {
    const tPrewarm = Date.now();
    try {
      const latest = await storage.getNews(undefined, 16, 0);
      await translateArticlesList(latest, "es");
      if (Date.now() - startedAt < 45_000) {
        await translateArticlesList(latest, "en");
      }
      if (Date.now() - startedAt < 50_000) {
        const events = (await storage.getEvents()).slice(0, 12);
        await translateEventsList(events, "es");
        if (Date.now() - startedAt < 53_000) {
          await translateEventsList(events, "en");
        }
      }
    } catch (err: any) {
      prewarmOk = false;
      console.warn("⚠️  [Schedule:news-translations] Pre-warm i18n falhou:", err?.message || err);
    }
    prewarmMs = Date.now() - tPrewarm;
  }

  console.log(
    `✅ [Schedule:news-translations] newsroom=${JSON.stringify(newsroomSummary)} newsroomMs=${newsroomMs} prewarmOk=${prewarmOk} prewarmMs=${prewarmMs} totalMs=${Date.now() - startedAt}`
  );
});
