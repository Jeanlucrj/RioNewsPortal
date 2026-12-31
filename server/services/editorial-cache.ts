import { invalidateByTag } from "@vercel/functions";

export interface EditorialVideoCachePolicy {
  mode: "public" | "no-store";
  sMaxAge: number;
  swr: number;
}

/**
 * Permanent cache policy for `/api/media/editorial-video`:
 * - Error / temporary failure: NO cache (`no-store`).
 * - Without video (null or `{ videoUrl: null }`): max 5 min (`s-maxage=300`) + 1 min SWR (`stale-while-revalidate=60`)
 *   so newly approved videos appear within 6 minutes even if tag purge fails.
 * - With video: max 1 hour (`s-maxage=3600`) + 5 min SWR (`stale-while-revalidate=300`)
 *   so swapped videos also propagate cleanly.
 */
export function editorialVideoCachePolicy(
  video: { videoUrl?: string | null } | null | undefined,
  options?: { error?: boolean }
): EditorialVideoCachePolicy {
  if (options?.error) {
    return { mode: "no-store", sMaxAge: 0, swr: 0 };
  }
  if (video && typeof video.videoUrl === "string" && video.videoUrl.trim().length > 0) {
    return { mode: "public", sMaxAge: 3600, swr: 300 };
  }
  return { mode: "public", sMaxAge: 300, swr: 60 };
}

function sanitizeTag(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9:_-]/g, "").slice(0, 120);
}

/**
 * Builds granular per-article cache tags (NEVER broad site-wide tags).
 */
export function articleCacheTags(articleId: string, slug?: string | null): string[] {
  const tags = [
    sanitizeTag(`editorial-video:${articleId}`),
    sanitizeTag(`editorial-media:${articleId}`),
    sanitizeTag(`article:${articleId}`),
  ];
  if (slug && slug.trim()) {
    tags.push(sanitizeTag(`article-slug:${slug.trim()}`));
  }
  return Array.from(new Set(tags.filter(Boolean)));
}

/**
 * Invalidates ONLY the given article's Vercel CDN cache tags (never purges the whole site).
 * Logs failures cleanly without throwing; short TTLs guarantee eventual consistency.
 */
export async function invalidateArticleCache(
  articleId: string,
  options?: {
    slug?: string | null;
    reason?: string;
    invalidator?: (tags: string[]) => Promise<void>;
  }
): Promise<{ ok: boolean; tags: string[] }> {
  const tags = articleCacheTags(articleId, options?.slug);
  const run = options?.invalidator ?? ((t: string[]) => invalidateByTag(t));
  try {
    await run(tags);
    console.log(
      `🧹 [Cache] Tag invalidada na Vercel (${options?.reason || "media-update"}): ${tags.join(", ")}`
    );
    return { ok: true, tags };
  } catch (err: any) {
    console.warn(
      `⚠️ [Cache] Falha ao invalidar tags na Vercel (${tags.join(", ")}): ${err?.message || err}`
    );
    return { ok: false, tags };
  }
}
