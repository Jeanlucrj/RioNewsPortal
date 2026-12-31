import { useState } from "react";
import { articleHref } from "@shared/article-languages";
import { guideUpdated, currentEntries, guideDate } from "@shared/guides";
import { Link } from "wouter";
import { Calendar } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type { NewsArticle } from "@shared/schema";
import { formatDistanceToNow } from "date-fns";
import { getDefaultImage } from "@/lib/image-service";
import { useLanguage, prefetchArticle } from "@/lib/i18n";
import { EditorialVideoLayer, TiltCard3D, isNewsroomArticle } from "@/components/cinematic-ui";

interface NewsCardProps {
  article: NewsArticle;
  featured?: boolean;
  cinematicVideo?: boolean;
  guideHighlight?: string;
  onClick?: () => void;
}

const categoryColors: Record<string, string> = {
  cultura: "bg-purple-500 hover:bg-purple-600 text-white border-0",
  esportes: "bg-green-500 hover:bg-green-600 text-white border-0",
  shows: "bg-pink-500 hover:bg-pink-600 text-white border-0",
  gastronomia: "bg-orange-500 hover:bg-orange-600 text-white border-0",
  internacional: "bg-blue-500 hover:bg-blue-600 text-white border-0",
  "vida-noturna": "bg-indigo-500 hover:bg-indigo-600 text-white border-0",
  geral: "bg-cyan-500 hover:bg-cyan-600 text-white border-0",
  cidade: "bg-teal-500 hover:bg-teal-600 text-white border-0",
  "regiao-metropolitana": "bg-rose-600 hover:bg-rose-700 text-white border-0",
};

export function NewsCard({ article, guideHighlight, featured = false, cinematicVideo = false, onClick }: NewsCardProps) {
  const { lang, categoryLabel, dateLocale } = useLanguage();
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [portraitSrc, setPortraitSrc] = useState<string | null>(null);

  const timeAgo = formatDistanceToNow(new Date(article.guideUpdate?.updatedAt || article.publishedAt), {
    addSuffix: true,
    locale: dateLocale,
  });

  const agenda = currentEntries(article.guideUpdate);
  const next = agenda.find(e => e.slug === guideHighlight) || agenda[0];
  const isRedacao = isNewsroomArticle(article);
  const rawImageUrl = article.imageUrl?.trim() || "";
  const imageUrl = isRedacao
    ? (rawImageUrl || getDefaultImage(article.category, article.title, article.description))
    : rawImageUrl;
  const slugOrId = article.slug || article.id;
  const enableVideo = Boolean(cinematicVideo || isRedacao);
  const showImageSlot = enableVideo || (Boolean(imageUrl) && failedSrc !== imageUrl);

  const content = (
    <TiltCard3D className={featured ? "md:col-span-2 md:row-span-2 h-full rounded-xl" : "h-full rounded-xl"}>
      <Card
        className={`group cinematic-card h-full overflow-hidden hover-elevate active-elevate-2 ${
          isRedacao ? "redacao-cinema-ring border-primary/35 hover:border-primary/60" : "border-border/75 hover:border-primary/40"
        }`}
        data-testid={`card-article-${article.id}`}
      >
        {showImageSlot && (
          <div className={`relative overflow-hidden ${featured ? "h-48 sm:h-64 md:h-96" : "h-40 sm:h-48"}`}>
            {enableVideo ? (
              <EditorialVideoLayer
                article={article}
                posterUrl={imageUrl}
                active={true}
                eager={false}
                showBadge={true}
                className="w-full h-full"
                imgClassName="transition-transform duration-700 ease-out group-hover:scale-[1.06]"
              />
            ) : (
              <>
                {portraitSrc === imageUrl && (
                  <img
                    src={imageUrl}
                    alt=""
                    aria-hidden="true"
                    className="absolute inset-0 w-full h-full object-cover scale-110 blur-xl opacity-75 pointer-events-none"
                  />
                )}
                <img
                  src={imageUrl}
                  alt={article.title}
                  loading="lazy"
                  decoding="async"
                  className={
                    portraitSrc === imageUrl
                      ? "relative z-10 w-full h-full object-contain transition-transform duration-700 ease-out will-change-transform group-hover:scale-[1.03]"
                      : "w-full h-full object-cover transition-transform duration-700 ease-out will-change-transform group-hover:scale-[1.06]"
                  }
                  data-testid={`img-article-${article.id}`}
                  onLoad={(e) => {
                    const img = e.currentTarget;
                    if (img.naturalWidth <= 10 || img.naturalHeight <= 10) {
                      setFailedSrc(imageUrl);
                    } else if (img.naturalHeight > img.naturalWidth * 1.1) {
                      setPortraitSrc(imageUrl);
                    }
                  }}
                  onError={() => {
                    setFailedSrc(imageUrl);
                  }}
                />
              </>
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent opacity-90 group-hover:opacity-75 transition-opacity duration-500 pointer-events-none" />
          </div>
        )}
        <div className="p-4 sm:p-6">
          <Badge
            className={`mb-3 uppercase text-xs font-bold tracking-wider px-3 py-1 rounded-md ${categoryColors[article.category]}`}
            data-testid={`badge-category-${article.id}`}
          >
            {categoryLabel(article.category)}
          </Badge>
          <h3
            className={`font-semibold mb-2 line-clamp-2 transition-colors duration-300 group-hover:text-primary ${featured ? "text-xl sm:text-2xl md:text-3xl font-serif" : "text-base sm:text-xl"}`}
            data-testid={`text-title-${article.id}`}
          >
            {article.title}
          </h3>
          <p
            className={`text-muted-foreground mb-4 ${featured ? "text-base line-clamp-3" : "text-sm line-clamp-2"}`}
            data-testid={`text-description-${article.id}`}
          >
            {next?.title ? guideDate(next, lang) + " · " + next.title : article.description}
          </p>
          <div className="flex items-center gap-4 text-sm text-muted-foreground">
            <span className="flex items-center gap-1">
              <Calendar className="h-4 w-4" />
              {article.guideUpdate?.updatedAt ? guideUpdated(lang, timeAgo) : timeAgo}
            </span>
            {article.source && (
              <span className="truncate" data-testid={`text-source-${article.id}`}>
                {article.source === "Diário do Carioca" ? "Olá Carioca" : article.source}
              </span>
            )}
          </div>
        </div>
      </Card>
    </TiltCard3D>
  );

  return (
    <Link
      href={articleHref(slugOrId, lang)}
      onClick={onClick}
      onMouseEnter={() => prefetchArticle(slugOrId, lang)}
      onFocus={() => prefetchArticle(slugOrId, lang)}
      data-testid={`link-article-${article.id}`}
    >
      {content}
    </Link>
  );
}
