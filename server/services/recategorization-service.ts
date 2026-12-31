import { and, eq, gte } from "drizzle-orm";
import { db } from "../../db/index.js";
import { newsArticles, type NewsCategory } from "../../shared/schema.js";
import { resolveCorrectCategory } from "../../shared/categorization.js";
import { storage } from "../storage.js";

export interface RecategorizationMove {
  id: string;
  source: string;
  title: string;
  from: NewsCategory;
  to: NewsCategory;
}

export interface RecategorizationResult {
  scanned: number;
  changed: number;
  moves: RecategorizationMove[];
}

/**
 * Scans recent non-manual published articles across all categories and fixes
 * any misplaced items using the shared categorization & safety rules.
 * Never modifies Redação articles, images, titles, or publication dates.
 */
export async function recategorizeRecentArticles(
  days = 20,
  options?: { dryRun?: boolean }
): Promise<RecategorizationResult> {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - days);

  const rows = await db
    .select({
      id: newsArticles.id,
      title: newsArticles.title,
      description: newsArticles.description,
      source: newsArticles.source,
      category: newsArticles.category,
      isManual: newsArticles.isManual,
    })
    .from(newsArticles)
    .where(
      and(
        eq(newsArticles.isManual, false),
        eq(newsArticles.isDraft, false),
        gte(newsArticles.publishedAt, cutoff)
      )
    );

  const moves: RecategorizationMove[] = [];

  for (const row of rows) {
    const from = row.category as NewsCategory;
    const to = resolveCorrectCategory({
      title: row.title,
      description: row.description,
      source: row.source,
      category: from,
      isManual: row.isManual,
    });
    if (to !== from) {
      moves.push({
        id: row.id,
        source: row.source || "",
        title: row.title,
        from,
        to,
      });
      if (!options?.dryRun) {
        await db
          .update(newsArticles)
          .set({ category: to })
          .where(eq(newsArticles.id, row.id));
      }
    }
  }

  if (moves.length > 0 && !options?.dryRun) {
    await storage.clearCache();
  }

  return {
    scanned: rows.length,
    changed: moves.length,
    moves,
  };
}
