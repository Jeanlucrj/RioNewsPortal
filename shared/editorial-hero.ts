export const NEUTRAL_BRAND_IMAGE = "https://olacarioca.com.br/og-default.png";

const HERO_STOPWORDS = new Set([
  "para", "como", "mais", "pela", "pelo", "pelos", "pelas", "entre", "sobre", "apos",
  "contra", "depois", "antes", "onde", "quando", "porque", "tambem", "pode", "podem",
  "sera", "esta", "estao", "foram", "isso", "esse", "essa", "este", "aqui", "novo",
  "nova", "novos", "novas", "anos", "dias", "hoje", "ontem", "amanha", "janeiro",
  "brasil", "cidade", "disse", "fazer", "todos", "todas", "lanca", "diz", "contra",
  "aponta", "apos", "com", "sem", "uma", "uns", "umas", "dos", "das", "nos", "nas",
]);

export function hasRealCoverPhoto(article: { imageUrl?: string | null }): boolean {
  const url = String(article.imageUrl || "").trim();
  if (!url) return false;
  if (url.includes("og-default.png")) return false;
  return true;
}

function topicTokens(title: string): Set<string> {
  return new Set(
    String(title || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !HERO_STOPWORDS.has(w))
  );
}

/**
 * Checks whether two headlines clearly cover the same news subject/topic
 * so the Home hero carousel never displays two slides about the same story.
 */
export function isSameHeroTopic(aTitle: string, bTitle: string): boolean {
  const ta = topicTokens(aTitle);
  const tb = topicTokens(bTitle);
  if (ta.size === 0 || tb.size === 0) return false;
  let shared = 0;
  ta.forEach((t) => {
    if (tb.has(t)) shared++;
  });
  const union = ta.size + tb.size - shared;
  const jaccard = union > 0 ? shared / union : 0;
  // Require strong overlap (>= 2 shared meaningful tokens AND jaccard >= 0.25, or >= 3 shared tokens)
  return shared >= 3 || (shared >= 2 && jaccard >= 0.25);
}

/**
 * Selects up to `limit` hero highlight articles:
 * - Excludes articles without a real cover photo (empty or og-default.png)
 * - Keeps at most ONE article per topic/subject
 */
export function selectHeroPool<T extends { id: string; title: string; imageUrl?: string | null }>(
  candidates: T[],
  limit = 5
): T[] {
  const picked: T[] = [];
  const seenIds = new Set<string>();
  for (const item of candidates) {
    if (picked.length >= limit) break;
    if (!item || seenIds.has(item.id)) continue;
    if (!hasRealCoverPhoto(item)) continue;
    if (picked.some((p) => isSameHeroTopic(p.title, item.title))) continue;
    seenIds.add(item.id);
    picked.push(item);
  }
  return picked;
}
