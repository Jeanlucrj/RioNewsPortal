import { articleHref } from "@shared/article-languages";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Zap } from "lucide-react";
import type { NewsArticle } from "@shared/schema";
import { useLanguage, withLangParam, prefetchArticle } from "@/lib/i18n";

interface BreakingNewsTickerProps {
  category?: string;
  excludeCategory?: string;
  label?: string;
}

export function BreakingNewsTicker({ category, excludeCategory, label }: BreakingNewsTickerProps) {
  const { lang, t } = useLanguage();
  const displayLabel = label ?? t("ticker.latest");

  const baseUrl = category
    ? `/api/news/category/${category}?page=1&limit=8`
    : `/api/news?page=1&limit=10`;

  const { data: headlines = [] } = useQuery<NewsArticle[]>({
    queryKey: ["ticker", category || "all", excludeCategory || "", lang],
    queryFn: async () => {
      const res = await fetch(withLangParam(baseUrl, lang));
      const data = await res.json();
      let articles: NewsArticle[] = Array.isArray(data?.news)
        ? data.news
        : Array.isArray(data)
          ? data
          : [];
      if (excludeCategory) {
        articles = articles.filter((a) => a.category !== excludeCategory);
      }
      return articles.slice(0, 8);
    },
    staleTime: 5 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
  });

  if (headlines.length === 0) return null;

  const items = [...headlines, ...headlines];

  return (
    <div className="bg-primary text-primary-foreground overflow-hidden">
      <div className="max-w-7xl mx-auto flex items-stretch">
        <div className="flex items-center gap-1.5 px-3 py-1.5 bg-red-600 text-white shrink-0 z-10 text-xs font-bold uppercase tracking-wide">
          <Zap className="h-3 w-3 fill-current" />
          {displayLabel}
        </div>

        <div className="relative overflow-hidden flex-1">
          <div className="flex animate-ticker whitespace-nowrap">
            {items.map((article, i) => (
              <Link
                key={`${article.id}-${i}`}
                href={articleHref(article.slug || article.id, lang)}
                onMouseEnter={() => prefetchArticle(article.slug || article.id, lang)}
                className="inline-flex items-center gap-2 px-6 py-1.5 text-xs hover:underline shrink-0"
              >
                <span className="w-1 h-1 rounded-full bg-primary-foreground/60 shrink-0" />
                <span className="truncate max-w-xs">{article.title}</span>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
