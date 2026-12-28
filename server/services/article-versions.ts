import { inArray } from "drizzle-orm";
import { db } from "../../db/index.js";
import { articleTranslations, type NewsArticle } from "../../shared/schema.js";
import { articleHref, articleLocales, NON_DEFAULT_LANGS, type SupportedLang } from "../../shared/article-languages.js";
import { isPortugueseLeak, translateSingleArticle } from "./translation-service.js";

export type Version = { lang: SupportedLang; article: NewsArticle; url: string };

export function validTranslation(
  source: NewsArticle,
  cached: Pick<typeof articleTranslations.$inferSelect, "title" | "content" | "description" | "lang">
) {
  const { lang, content, title, description } = cached;
  if (!(NON_DEFAULT_LANGS as readonly string[]).includes(lang) || !content?.trim() || !title.trim() || !description.trim()) return false;
  const targetLang = lang as SupportedLang;
  const plain = (s: string) => s.replace(/<[^>]*>/g, " ").slice(0, 800);
  return !isPortugueseLeak(title, source.title, targetLang) &&
    !isPortugueseLeak(description, source.description || "", targetLang) &&
    !isPortugueseLeak(plain(content), plain(source.content || ""), targetLang);
}

// Read only persisted translations. Crawlers must not trigger translation jobs.
export async function articleVersions(articles: NewsArticle[], base: string): Promise<Version[][]> {
  const result: Version[][] = [];
  for (let start = 0; start < articles.length; start += 200) {
    const items = articles.slice(start, start + 200);
    const rows = await db.select().from(articleTranslations)
      .where(inArray(articleTranslations.articleId, items.map(a => a.id)));
    const cache = new Map(rows.map(r => [r.articleId + ":" + r.lang, r]));
    for (const item of items) {
      const url = (lang: SupportedLang) => base.replace(/\/$/, "") + articleHref(item.slug || item.id, lang);
      const versions: Version[] = [{ lang: "pt", article: item, url: url("pt") }];
      for (const lang of NON_DEFAULT_LANGS) {
        const row = cache.get(item.id + ":" + lang);
        if (!row || !validTranslation(item, row)) continue;
        versions.push({ lang, url: url(lang), article: {
          ...item, title: row.title, description: row.description, content: row.content!,
        } });
      }
      result.push(versions);
    }
  }
  return result;
}

export function alternates(versions: Version[], xml = false) {
  const tag = xml ? "xhtml:link" : "link";
  const link = (code: string, url: string) =>
    `<${tag} rel="alternate" hreflang="${code}" href="${url.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}" />`;
  return [...versions.map(v => link(articleLocales[v.lang], v.url)), link("x-default", versions[0].url)].join("\n    ");
}

export async function fillMissingTranslations(articles: NewsArticle[], timestamp = Date.now()) {
  const groups = await articleVersions(articles, "");
  const pending = groups.flatMap(group => NON_DEFAULT_LANGS
    .filter(lang => !group.some(v => v.lang === lang))
    .map(lang => ({ article: group[0].article, lang })));
  // Prioritize recent stories but rotate two slots so failed editions cannot block the queue.
  const batch = pending.slice(0, 2);
  const rest = pending.slice(2);
  const tick = Math.floor(timestamp / (15 * 60_000));
  for (let i = 0; i < Math.min(2, rest.length); i++) batch.push(rest[(2 * tick + i) % rest.length]);
  const results = await Promise.allSettled(batch.map(({ article, lang }) => translateSingleArticle(article, lang)));
  const completed = results.filter(r => r.status === "fulfilled" && r.value.complete).length;
  return { pending: pending.length, attempted: batch.length, completed, remaining: pending.length - completed };
}
