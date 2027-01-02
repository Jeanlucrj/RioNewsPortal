import "dotenv/config";
import { handleSchedule } from "@vercel/schedules";
import { sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import { RSSService } from "../../server/services/rss-service.js";
import { metroService } from "../../server/services/metro-service.js";
import { storage } from "../../server/storage.js";
import { runDeduplicationPass } from "../../server/services/news-dedupe.js";

const SYNC_KEY = "rss_hourly_fetch";
const CATCHUP_AFTER_MS = 50 * 60 * 1000; // if no successful hourly fetch in 50m, next 15m tick catches up

async function ensureSyncStateTable(): Promise<void> {
  try {
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS sync_state (
        key text PRIMARY KEY,
        last_ok_at timestamptz,
        last_err_at timestamptz,
        last_err text
      )
    `);
  } catch {
    // Non-fatal
  }
}

async function needsCatchupFetch(): Promise<boolean> {
  try {
    const rows = await db.execute<{ last_ok_at: string | null }>(sql`
      SELECT last_ok_at FROM sync_state WHERE key = ${SYNC_KEY} LIMIT 1
    `);
    const lastOk = rows[0]?.last_ok_at ? Date.parse(rows[0].last_ok_at) : NaN;
    if (!Number.isFinite(lastOk)) return true;
    return Date.now() - lastOk >= CATCHUP_AFTER_MS;
  } catch {
    return false;
  }
}

async function markFetchSuccess(): Promise<void> {
  try {
    await db.execute(sql`
      INSERT INTO sync_state (key, last_ok_at, last_err_at, last_err)
      VALUES (${SYNC_KEY}, now(), NULL, NULL)
      ON CONFLICT (key) DO UPDATE SET
        last_ok_at = now(),
        last_err_at = NULL,
        last_err = NULL
    `);
  } catch {
    // Non-fatal
  }
}

async function markFetchFailure(message: string): Promise<void> {
  const safe = String(message || "erro").slice(0, 240);
  try {
    await db.execute(sql`
      INSERT INTO sync_state (key, last_err_at, last_err)
      VALUES (${SYNC_KEY}, now(), ${safe})
      ON CONFLICT (key) DO UPDATE SET
        last_err_at = now(),
        last_err = ${safe}
    `);
  } catch {
    // Non-fatal
  }
}

/**
 * Lean RSS sync schedule:
 * - Top of hour (:00) OR catch-up when previous fetch failed: ONLY fetch -> save -> dedupe.
 * - Intermediate 15m ticks (:15, :30, :45): pending dedupe queue (with automatic catch-up if :00 failed).
 * - Translations, events, recategorization, cleanup, photo-motion & Riotur dining picks live in separate schedules.
 */
export const POST = handleSchedule(async (metadata) => {
  const startedAt = Date.now();
  const isTopOfHour = metadata.scheduledAt.getUTCMinutes() === 0;
  await ensureSyncStateTable();

  const isCatchup = !isTopOfHour && (await needsCatchupFetch());
  const shouldFetch = isTopOfHour || isCatchup;

  console.log(
    `⏰ [Schedule:${metadata.name}] exec=${metadata.executionId} at=${metadata.scheduledAt.toISOString()} fetch=${shouldFetch} catchup=${isCatchup}`
  );

  // Intermediate 15-minute run without catch-up needed: pending dedupe only
  if (!shouldFetch) {
    const tDedupe = Date.now();
    const dedupe = await runDeduplicationPass({
      onlyPending: true,
      daysBack: 2,
      maxPairs: 15,
      maxHashBackfill: 12,
      maxHoldMinutes: 15,
      deadlineMs: startedAt + 42_000,
    }).catch((err) => {
      console.warn("⚠️  [Schedule:rss-sync] Falha deduplicação pendentes:", err?.message || err);
      return { scanned: 0, hashed: 0, candidates: 0, cachedHits: 0, aiChecks: 0, aiFailures: 0, deferred: 0, released: 0, durationMs: 0, hidden: [] };
    });
    const dedupeMs = Date.now() - tDedupe;
    console.log(
      `✅ [Schedule:rss-sync:dedupe-15m] checked=${dedupe.aiChecks} hidden=${dedupe.hidden.length} deferred=${dedupe.deferred} released=${dedupe.released} dedupeMs=${dedupeMs} totalMs=${Date.now() - startedAt}`
    );
    return;
  }

  // Full lean fetch cycle: fetch (with independent per-feed timeouts) -> save -> dedupe
  const rssService = new RSSService();
  const fetchDeadlineMs = startedAt + 24_000;
  let fetchRssMs = 0;
  let fetchMetroMs = 0;

  const tFetch = Date.now();
  const [articles, metroArticles] = await Promise.all([
    (async () => {
      const t0 = Date.now();
      try {
        return await rssService.fetchAllRSSFeeds({
          perFeedTimeoutMs: 10_000,
          overallDeadlineMs: fetchDeadlineMs,
        });
      } catch (err: any) {
        console.warn("⚠️  [Schedule:rss-sync] Falha RSS:", err?.message || err);
        return [];
      } finally {
        fetchRssMs = Date.now() - t0;
      }
    })(),
    (async () => {
      const t0 = Date.now();
      try {
        return await metroService.fetchAllMetroNews({
          perSourceTimeoutMs: 10_000,
          overallDeadlineMs: fetchDeadlineMs,
        });
      } catch (err: any) {
        console.warn("⚠️  [Schedule:rss-sync] Falha Grande Rio:", err?.message || err);
        return [];
      } finally {
        fetchMetroMs = Date.now() - t0;
      }
    })(),
  ]);
  const fetchTotalMs = Date.now() - tFetch;

  let saved = 0;
  let saveMs = 0;
  const totalFetched = articles.length + metroArticles.length;
  if (totalFetched > 0) {
    const tSave = Date.now();
    try {
      saved = await storage.saveNews([...articles, ...metroArticles]);
      await markFetchSuccess();
    } catch (err: any) {
      await markFetchFailure(err?.message || "saveNews failed");
      throw err;
    } finally {
      saveMs = Date.now() - tSave;
    }
  } else {
    await markFetchFailure("Nenhum artigo obtido dos feeds");
  }

  // Run deduplication inside the remaining budget of the 60s function
  const tDedupe = Date.now();
  const remainingForDedupe = startedAt + 52_000 - Date.now();
  const dedupe = remainingForDedupe >= 6_000
    ? await runDeduplicationPass({
        daysBack: 2,
        maxPairs: 15,
        maxHashBackfill: 12,
        maxHoldMinutes: 15,
        deadlineMs: startedAt + 52_000,
      }).catch((err) => {
        console.warn("⚠️  [Schedule:rss-sync] Falha deduplicação:", err?.message || err);
        return { scanned: 0, hashed: 0, candidates: 0, cachedHits: 0, aiChecks: 0, aiFailures: 0, deferred: 0, released: 0, durationMs: 0, hidden: [] };
      })
    : { scanned: 0, hashed: 0, candidates: 0, cachedHits: 0, aiChecks: 0, aiFailures: 0, deferred: 0, released: 0, durationMs: 0, hidden: [] };
  const dedupeMs = Date.now() - tDedupe;

  console.log(
    `✅ [Schedule:rss-sync] catchup=${isCatchup} fetched=${articles.length} metro=${metroArticles.length} saved=${saved} checked=${dedupe.aiChecks} hidden=${dedupe.hidden.length} deferred=${dedupe.deferred} released=${dedupe.released} hashed=${dedupe.hashed} fetchRssMs=${fetchRssMs} fetchMetroMs=${fetchMetroMs} fetchTotalMs=${fetchTotalMs} saveMs=${saveMs} dedupeMs=${dedupeMs} totalMs=${Date.now() - startedAt}`
  );
});
