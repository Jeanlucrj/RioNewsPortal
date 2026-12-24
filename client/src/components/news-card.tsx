import { Link } from "wouter";
import { Calendar } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type { NewsArticle } from "@shared/schema";
import { formatDistanceToNow } from "date-fns";
import { ptBR } from "date-fns/locale";
import { getDefaultImage, FALLBACK_RIO_IMAGE } from "@/lib/image-service";

interface NewsCardProps {
  article: NewsArticle;
  featured?: boolean;
  onClick?: () => void;
}

const categoryLabels: Record<string, string> = {
  cultura: "CULTURA",
  esportes: "ESPORTES",
  shows: "SHOWS",
  gastronomia: "GASTRONOMIA",
  internacional: "INTERNACIONAL",
  "vida-noturna": "VIDA NOTURNA",
  geral: "GERAL",
  cidade: "CIDADE",
};

const categoryColors: Record<string, string> = {
  cultura: "bg-purple-500 hover:bg-purple-600 text-white border-0",
  esportes: "bg-green-500 hover:bg-green-600 text-white border-0",
  shows: "bg-pink-500 hover:bg-pink-600 text-white border-0",
  gastronomia: "bg-orange-500 hover:bg-orange-600 text-white border-0",
  internacional: "bg-blue-500 hover:bg-blue-600 text-white border-0",
  "vida-noturna": "bg-indigo-500 hover:bg-indigo-600 text-white border-0",
  geral: "bg-cyan-500 hover:bg-cyan-600 text-white border-0",
  cidade: "bg-teal-500 hover:bg-teal-600 text-white border-0",
};

export function NewsCard({ article, featured = false, onClick }: NewsCardProps) {
  const timeAgo = formatDistanceToNow(new Date(article.publishedAt), {
    addSuffix: true,
    locale: ptBR,
  });

  // Get appropriate default image based on category and content
  const imageUrl = article.imageUrl || getDefaultImage(
    article.category,
    article.title,
    article.description
  );

  const content = (
    <Card
      className={`overflow-hidden hover-elevate active-elevate-2 transition-all duration-200 ${featured ? "md:col-span-2 md:row-span-2" : ""}`}
      data-testid={`card-article-${article.id}`}
    >
      <div className={`relative overflow-hidden ${featured ? "h-48 sm:h-64 md:h-96" : "h-40 sm:h-48"}`}>
        <img
          src={imageUrl}
          alt={article.title}
          className="w-full h-full object-cover"
          data-testid={`img-article-${article.id}`}
          onLoad={(e) => {
            const img = e.currentTarget;
            if ((img.naturalWidth <= 10 || img.naturalHeight <= 10) && !img.dataset.fallbackApplied) {
              img.dataset.fallbackApplied = "1";
              const fallback = getDefaultImage(article.category, article.title, article.description);
              img.src = img.src === fallback ? FALLBACK_RIO_IMAGE : fallback;
            }
          }}
          onError={(e) => {
            const img = e.currentTarget;
            if (img.dataset.fallbackApplied) return;
            img.dataset.fallbackApplied = "1";
            const fallback = getDefaultImage(article.category, article.title, article.description);
            img.src = img.src === fallback ? FALLBACK_RIO_IMAGE : fallback;
          }}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/70 to-transparent" />
      </div>
      <div className="p-4 sm:p-6">
        <Badge
          className={`mb-3 uppercase text-xs font-bold tracking-wider px-3 py-1 rounded-md ${categoryColors[article.category]}`}
          data-testid={`badge-category-${article.id}`}
        >
          {categoryLabels[article.category]}
        </Badge>
        <h3
          className={`font-semibold mb-2 line-clamp-2 ${featured ? "text-xl sm:text-2xl md:text-3xl font-serif" : "text-base sm:text-xl"}`}
          data-testid={`text-title-${article.id}`}
        >
          {article.title}
        </h3>
        <p
          className={`text-muted-foreground mb-4 ${featured ? "text-base line-clamp-3" : "text-sm line-clamp-2"}`}
          data-testid={`text-description-${article.id}`}
        >
          {article.description}
        </p>
        <div className="flex items-center gap-4 text-sm text-muted-foreground">
          <span className="flex items-center gap-1">
            <Calendar className="h-4 w-4" />
            {timeAgo}
          </span>
          {article.source && (
            <span className="truncate" data-testid={`text-source-${article.id}`}>
              {article.source}
            </span>
          )}
        </div>
      </div>
    </Card>
  );

  return (
    <Link href={`/noticia/${encodeURIComponent(article.slug || article.id)}`} onClick={onClick} data-testid={`link-article-${article.id}`}>
      {content}
    </Link>
  );
}
