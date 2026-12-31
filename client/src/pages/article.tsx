import { guideUpdated, guideLabels, currentEntries, guideDate, guideLink } from "@shared/guides";
import { useQuery } from "@tanstack/react-query";
import { useRoute, Link } from "wouter";
import { Fragment, useEffect, useState, type CSSProperties } from "react";
import { Header } from "@/components/header";
import { Footer } from "@/components/footer";
import { NewsCard } from "@/components/news-card";
import { AdSlot } from "@/components/ad-slot";
import { ReadingProgressBar, RevealOnScroll, EditorialVideoLayer, isNewsroomArticle } from "@/components/cinematic-ui";
import { PhotoCreditCaption } from "@/components/photo-credit";
import type { NewsArticle } from "@shared/schema";
import { articleHref, articleLocales } from "@shared/article-languages";
import { getDefaultImage } from "@/lib/image-service";
import { sanitizeHtml } from "@/lib/sanitize";
import { Calendar, Clock, ExternalLink, Share2, Copy, Check, Tag } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatDistanceToNow } from "date-fns";
import { ptBR } from "date-fns/locale";
import { useLanguage, withLangParam, findCachedArticle } from "@/lib/i18n";

const categoryColors: Record<string, string> = {
  cultura: "bg-purple-500 text-white",
  esportes: "bg-green-500 text-white",
  shows: "bg-pink-500 text-white",
  gastronomia: "bg-orange-500 text-white",
  internacional: "bg-blue-500 text-white",
  "vida-noturna": "bg-indigo-500 text-white",
  cidade: "bg-teal-500 text-white",
  "regiao-metropolitana": "bg-rose-600 text-white",
  geral: "bg-primary text-primary-foreground",
};

const categoryAccentVars: Record<string, string> = {
  cultura: "var(--cultura)",
  esportes: "var(--esportes)",
  shows: "var(--shows)",
  gastronomia: "var(--gastronomia)",
  internacional: "var(--internacional)",
  "vida-noturna": "var(--vida-noturna)",
  cidade: "var(--cidade)",
  "regiao-metropolitana": "var(--regiao-metropolitana)",
  geral: "var(--primary)",
};

type ArticleFontSize = "sm" | "md" | "lg";

const FONT_SIZE_STORAGE_KEY = "ddc_font_size";

const FONT_SIZE_VARS: Record<ArticleFontSize, { desktop: string; mobile: string }> = {
  sm: { desktop: "1.0625rem", mobile: "0.975rem" },
  md: { desktop: "1.1875rem", mobile: "1.0625rem" },
  lg: { desktop: "1.34rem", mobile: "1.1875rem" },
};

function readInitialFontSize(): ArticleFontSize {
  if (typeof window === "undefined") return "md";
  try {
    const saved = window.localStorage.getItem(FONT_SIZE_STORAGE_KEY);
    if (saved === "sm" || saved === "md" || saved === "lg") return saved;
  } catch {
    // ignore storage errors
  }
  return "md";
}

function splitHtmlParagraphs(html: string): string[] {
  const chunks: string[] = [];
  let cursor = 0;
  let blockquoteDepth = 0;
  const tagRe = /<\/?(?:blockquote|p)\b[^>]*>/gi;
  let match: RegExpExecArray | null;

  while ((match = tagRe.exec(html)) !== null) {
    const tag = match[0].toLowerCase();
    if (tag.startsWith("<blockquote")) {
      blockquoteDepth++;
    } else if (tag.startsWith("</blockquote")) {
      blockquoteDepth = Math.max(0, blockquoteDepth - 1);
      if (blockquoteDepth === 0) {
        const end = match.index + match[0].length;
        const piece = html.slice(cursor, end).trim();
        if (piece) chunks.push(piece);
        cursor = end;
      }
    } else if (tag.startsWith("</p") && blockquoteDepth === 0) {
      const end = match.index + match[0].length;
      const piece = html.slice(cursor, end).trim();
      if (piece) chunks.push(piece);
      cursor = end;
    }
  }

  const tail = html.slice(cursor).trim();
  if (tail) chunks.push(tail);

  return chunks.length > 0 ? chunks : [html];
}

interface NewsPage {
  news: NewsArticle[];
  total: number;
}

export default function Article() {
  const [, params] = useRoute("/noticia/:id");
  const articleId = params?.id ? decodeURIComponent(params.id) : undefined;
  const [copied, setCopied] = useState(false);
  const [failedHeroSrc, setFailedHeroSrc] = useState<string | null>(null);
  const [fontSize, setFontSize] = useState<ArticleFontSize>(readInitialFontSize);
  const { lang, t, categoryLabel, dateLocale } = useLanguage();

  const handleFontSize = (size: ArticleFontSize) => {
    setFontSize(size);
    try {
      window.localStorage.setItem(FONT_SIZE_STORAGE_KEY, size);
    } catch {
      // ignore storage errors
    }
  };

  const { data: article, isLoading, isFetching, isPlaceholderData } = useQuery<(NewsArticle & { translationPending?: boolean }) | null>({
    queryKey: ["/api/news/item", articleId, lang],
    queryFn: () =>
      fetch(withLangParam(`/api/news/${encodeURIComponent(articleId || "")}`, lang)).then((r) =>
        r.ok ? r.json() : null
      ),
    placeholderData: () => (articleId ? findCachedArticle(articleId, lang) ?? null : null),
    staleTime: 5 * 60 * 1000,
    enabled: !!articleId,
  });

  // Related articles (same category, excluding current)
  const { data: relatedPage } = useQuery<NewsPage>({
    queryKey: ["/api/news/category", article?.category, "recentes", 1, lang, 9],
    queryFn: () =>
      fetch(
        withLangParam(`/api/news/category/${article!.category}?page=1&limit=9`, lang)
      ).then((r) => r.json()),
    staleTime: 5 * 60 * 1000,
    enabled: !!article?.category,
  });

  const relatedArticles = (() => {
    const picked: NewsArticle[] = [];
    const sameImg = (a: NewsArticle, b: NewsArticle) => {
      if (a.imageHash && b.imageHash && a.imageHash.length === 64 && b.imageHash.length === 64) {
        let diff = 0;
        for (let i = 0; i < 64 && diff <= 10; i++) {
          const x = parseInt(a.imageHash[i], 16) ^ parseInt(b.imageHash[i], 16);
          for (let bIdx = 0; bIdx < 4; bIdx++) diff += (x >> bIdx) & 1;
        }
        if (diff <= 10) return true;
      }
      const norm = (u?: string) => {
        const clean = (u || "").split("?")[0].trim().toLowerCase();
        return clean.includes("cor.rio/") ? clean.replace(/-\d+(?=\.(?:png|jpe?g|webp)$)/i, "") : clean;
      };
      const ua = norm(a.imageUrl);
      const ub = norm(b.imageUrl);
      return Boolean(ua && ub && ua === ub);
    };
    for (const candidate of relatedPage?.news ?? []) {
      if (candidate.id === articleId) continue;
      if (article && sameImg(article, candidate)) continue;
      if (picked.some((p) => sameImg(p, candidate))) continue;
      picked.push(candidate);
      if (picked.length >= 4) break;
    }
    return picked;
  })();

  useEffect(() => {
    if (articleId) window.scrollTo(0, 0);
  }, [articleId]);

  useEffect(() => {
    if (!article?.id || isPlaceholderData || navigator.webdriver) return;
    const send = async () => {
      await fetch("/api/news/increment-view", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: article.id }),
        keepalive: true,
      });
    };
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      document.removeEventListener("visibilitychange", onVisible);
      // Serialize first visits across tabs until the browser receives the cookie.
      const request = navigator.locks ? navigator.locks.request("oc-reader", send) : send();
      void request.catch(() => {});
    };
    document.addEventListener("visibilitychange", onVisible);
    onVisible();
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [article?.id, isPlaceholderData]);

  const isOriginalArticle = Boolean(
    article?.isManual && article?.content && article.content.trim().length >= 300
  );

  useEffect(() => {
    if (!article || isPlaceholderData) return;
    const prevTitle = document.title;
    document.title = `${article.title} — Olá Carioca`;

    let robotsMeta = document.querySelector('meta[name="robots"]') as HTMLMetaElement | null;
    const prevRobots = robotsMeta?.content;
    if (!robotsMeta) {
      robotsMeta = document.createElement("meta");
      robotsMeta.name = "robots";
      document.head.appendChild(robotsMeta);
    }
    robotsMeta.content = isOriginalArticle && !article.translationPending ? "index, follow, max-image-preview:large" : "noindex, follow";
    const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    const previousHref = canonical?.href;
    if (canonical) canonical.href = articleHref(article.slug || article.id, article.translationPending ? "pt" : lang);

    return () => {
      document.title = prevTitle;
      if (canonical && previousHref) canonical.href = previousHref;
      if (robotsMeta) {
        robotsMeta.content = prevRobots || "index, follow, max-image-preview:large";
      }
    };
  }, [article, isOriginalArticle, isPlaceholderData, lang]);

  const handleShare = (platform: "facebook" | "twitter" | "whatsapp" | "copy") => {
    if (!article) return;
    const url = encodeURIComponent(window.location.href);
    const text = encodeURIComponent(article.title);

    if (platform === "facebook") {
      window.open(`https://www.facebook.com/sharer/sharer.php?u=${url}`, "_blank");
    } else if (platform === "twitter") {
      window.open(`https://twitter.com/intent/tweet?text=${text}&url=${url}`, "_blank");
    } else if (platform === "whatsapp") {
      window.open(`https://api.whatsapp.com/send?text=${text}%20${url}`, "_blank");
    } else if (platform === "copy") {
      navigator.clipboard.writeText(window.location.href).then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      });
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen flex flex-col">
        <Header />
        <main className="flex-1 max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
          <div className="h-96 bg-muted rounded-md animate-pulse mb-8" />
          <div className="space-y-4">
            <div className="h-12 bg-muted rounded animate-pulse" />
            <div className="h-4 bg-muted rounded animate-pulse w-3/4" />
            <div className="h-4 bg-muted rounded animate-pulse w-1/2" />
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  if (!article) {
    return (
      <div className="min-h-screen flex flex-col">
        <Header />
        <main className="flex-1 max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
          <p className="text-center text-muted-foreground" data-testid="text-article-not-found">
            {t("art.notFound")}
          </p>
        </main>
        <Footer />
      </div>
    );
  }

  const timeAgo = formatDistanceToNow(new Date(article.guideUpdate?.updatedAt || article.publishedAt), {
    addSuffix: true,
    locale: dateLocale || ptBR,
  });

  const cleanDesc = article.description?.replace(/<[^>]*>?/gm, '').trim() || "";
  const cleanContent = article.content?.replace(/<[^>]*>?/gm, '').trim() || "";
  const hideDescription = cleanContent.length > 0 && cleanDesc.length > 0 && 
    (cleanContent.includes(cleanDesc) || cleanContent.startsWith(cleanDesc.substring(0, 50)));

  const heroImage = article.imageUrl || getDefaultImage(article.category, article.title, article.description);
  const publishedIso = new Date(article.publishedAt).toISOString();
  const pageUrl = typeof window !== "undefined" ? window.location.href : "";

  const displaySource = article.source === "Diário do Carioca" ? "Olá Carioca" : article.source;
  const displayAuthor =
    article.author === "Redação Diário do Carioca" ? "Redação Olá Carioca" : article.author;

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "NewsArticle",
    "inLanguage": articleLocales[article.translationPending ? "pt" : lang],
    "headline": article.title,
    "description": cleanDesc.slice(0, 200),
    "image": {
      "@type": "ImageObject",
      "url": heroImage,
      "width": 1200,
      "height": 675,
    },
    "datePublished": publishedIso,
    "dateModified": article.guideUpdate?.updatedAt || publishedIso,
    "mainEntityOfPage": {
      "@type": "WebPage",
      "@id": pageUrl,
    },
    "author": [{
      "@type": "Person",
      "name": displayAuthor || "Redação Olá Carioca",
    }],
    "publisher": {
      "@type": "Organization",
      "name": "Olá Carioca",
      "logo": {
        "@type": "ImageObject",
        "url": `${typeof window !== "undefined" ? window.location.origin : "https://olacarioca.com.br"}/logo-google.png`,
        "width": 512,
        "height": 512,
      },
    },
  };

  const contentChunks = article.content ? splitHtmlParagraphs(article.content) : [];
  const wordCount = (cleanContent || cleanDesc).split(/\s+/).filter(Boolean).length;
  const readingMinutes = Math.max(1, Math.round(wordCount / 210));
  const firstChunkText = contentChunks[0] ? contentChunks[0].replace(/<[^>]+>/g, "").trim() : "";
  const enableDropCap = Boolean(
    isOriginalArticle &&
      contentChunks.length > 0 &&
      contentChunks[0].trim().toLowerCase().startsWith("<p") &&
      /^[A-Za-zÀ-ÖØ-öø-ÿ]/.test(firstChunkText)
  );
  const adSlot1 = import.meta.env.VITE_ADSENSE_SLOT_IN_ARTICLE_1 as string | undefined;
  const adSlot2 = import.meta.env.VITE_ADSENSE_SLOT_IN_ARTICLE_2 as string | undefined;
  const adSlotEnd = import.meta.env.VITE_ADSENSE_SLOT_END as string | undefined;

  return (
    <div className="min-h-screen flex flex-col">
      <ReadingProgressBar />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      <Header />
      <main className="flex-1">
        <article className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
          {/* Breadcrumb */}
          <nav className="text-sm text-muted-foreground mb-6" data-testid="breadcrumb">
            <Link href="/" className="hover:text-foreground">{t("nav.home")}</Link>
            {" / "}
            <Link href={`/categoria/${article.category}`} className="hover:text-foreground">
              {categoryLabel(article.category)}
            </Link>
          </nav>

          <div className="flex items-center gap-2 mb-4">
            <Badge className={`uppercase text-xs font-bold tracking-wide ${categoryColors[article.category]}`} data-testid="badge-article-category">
              {categoryLabel(article.category)}
            </Badge>
            {isFetching && isPlaceholderData && lang !== "pt" && (
              <Badge variant="outline" className="text-xs animate-pulse">
                {t("art.translating")}
              </Badge>
            )}
          </div>

          <h1 className="text-4xl md:text-5xl font-bold font-serif mb-4 leading-tight" data-testid="text-article-title">
            {article.title}
          </h1>

          {article.description && contentChunks.length > 0 && (
            <p
              className="font-editorial text-lg sm:text-xl leading-relaxed text-muted-foreground mb-6 max-w-3xl"
              data-testid="text-article-description"
            >
              {article.description}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-4 mb-8 text-sm text-muted-foreground">
            <span className="flex items-center gap-2">
              <Calendar className="h-4 w-4" />
              {article.guideUpdate?.updatedAt ? guideUpdated(lang, timeAgo) : timeAgo}
            </span>
            <span className="flex items-center gap-1.5" data-testid="text-reading-time">
              <Clock className="h-4 w-4" />
              {readingMinutes} {t("art.minRead")}
            </span>
            {displaySource && <span data-testid="text-article-source">{t("art.source")}: {displaySource}</span>}
            {displayAuthor && <span data-testid="text-article-author">{t("art.by")} {displayAuthor}</span>}
            {article.url && (
              <a href={article.url} target="_blank" rel="noopener noreferrer nofollow"
                className="flex items-center gap-1 text-primary hover:underline" data-testid="link-article-source">
                <ExternalLink className="h-4 w-4" />
                {t("art.viewOriginal")}
              </a>
            )}
          </div>

          {isNewsroomArticle(article) ? (
            <figure className="mb-8">
              <div className="relative h-[240px] sm:h-[360px] md:h-[440px] rounded-xl overflow-hidden shadow-2xl ring-1 ring-primary/30">
                <EditorialVideoLayer
                  article={article}
                  posterUrl={heroImage}
                  active={true}
                  eager={true}
                  showBadge={true}
                  className="w-full h-full"
                />
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/40 to-transparent" />
              </div>
              <PhotoCreditCaption credit={article.photoCredit} />
            </figure>
          ) : article.imageUrl && failedHeroSrc !== article.imageUrl ? (
            <figure className="mb-8">
              <div className="relative rounded-xl overflow-hidden shadow-lg ring-1 ring-border/50">
                <img
                  src={article.imageUrl}
                  alt={article.title}
                  width={1200}
                  height={675}
                  loading="eager"
                  fetchPriority="high"
                  className="w-full h-auto max-h-96 object-cover article-cover-settle"
                  data-testid="img-article-hero"
                  onLoad={(e) => {
                    const img = e.currentTarget;
                    if (img.naturalWidth <= 10 || img.naturalHeight <= 10) {
                      setFailedHeroSrc(article.imageUrl || null);
                    }
                  }}
                  onError={() => {
                    setFailedHeroSrc(article.imageUrl || null);
                  }}
                />
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/35 to-transparent" />
              </div>
              <PhotoCreditCaption credit={article.photoCredit} />
            </figure>
          ) : null}

          {article.guideUpdate && (
            <section className="mb-8 rounded-xl border border-primary/30 bg-card p-5" aria-labelledby="guide-program">
              <h2 id="guide-program" className="text-2xl font-serif font-bold">
                {guideLabels[lang][1]}
              </h2>
              <ul className="divide-y divide-border">
                {currentEntries(article.guideUpdate).map(item => (
                  <li key={item.slug} className="py-4">
                    <span className="block text-sm font-medium text-primary">{guideDate(item, lang)}</span>
                    <a className="font-semibold hover:underline" href={guideLink(item)} target="_blank" rel="noopener noreferrer">{item.title || guideLabels[lang][3]}</a>
                    {item.venue && <p className="text-sm text-muted-foreground">{item.venue}</p>}
                  </li>
                ))}
              </ul>
              <a className="block mt-2 text-sm underline" href="https://www.riotur.rio/ano-inteiro" target="_blank" rel="noopener noreferrer">
                {guideLabels[lang][2]}
              </a>
            </section>
          )}

          {/* Share bar */}
          <div className="flex items-center flex-wrap gap-2 mb-8 pb-8 border-b">
            <Share2 className="h-5 w-5 text-muted-foreground" />
            <span className="text-sm text-muted-foreground mr-1">{t("art.share")}</span>

            <Button variant="outline" size="sm" onClick={() => handleShare("whatsapp")}
              className="gap-2 text-green-600 border-green-200 hover:bg-green-50 hover:text-green-700 dark:hover:bg-green-950"
              data-testid="button-share-whatsapp">
              <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z"/><path d="M12 0C5.373 0 0 5.373 0 12c0 2.127.558 4.122 1.531 5.855L.057 23.995l6.302-1.453A11.944 11.944 0 0012 24c6.627 0 12-5.373 12-12S18.627 0 12 0zm0 21.893a9.866 9.866 0 01-5.03-1.375l-.36-.214-3.733.86.933-3.618-.235-.372A9.862 9.862 0 012.107 12C2.107 6.58 6.58 2.107 12 2.107S21.893 6.58 21.893 12 17.42 21.893 12 21.893z"/></svg>
              WhatsApp
            </Button>

            <Button variant="outline" size="sm" onClick={() => handleShare("facebook")} data-testid="button-share-facebook">
              <svg viewBox="0 0 24 24" className="h-4 w-4 mr-2 fill-[#1877F2]"><path d="M24 12.073C24 5.405 18.627 0 12 0S0 5.405 0 12.073C0 18.1 4.388 23.094 10.125 24v-8.437H7.078v-3.49h3.047V9.41c0-3.025 1.792-4.697 4.533-4.697 1.312 0 2.686.236 2.686.236v2.97h-1.513c-1.491 0-1.956.93-1.956 1.886v2.268h3.328l-.532 3.49h-2.796V24C19.612 23.094 24 18.1 24 12.073z"/></svg>
              Facebook
            </Button>

            <Button variant="outline" size="sm" onClick={() => handleShare("twitter")} data-testid="button-share-twitter">
              <svg viewBox="0 0 24 24" className="h-4 w-4 mr-2 fill-current"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-4.714-6.231-5.401 6.231H2.744l7.73-8.835L1.254 2.25H8.08l4.26 5.632L18.244 2.25zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>
              X / Twitter
            </Button>

            <Button variant="outline" size="sm" onClick={() => handleShare("copy")} data-testid="button-share-copy">
              {copied ? <Check className="h-4 w-4 mr-2 text-green-500" /> : <Copy className="h-4 w-4 mr-2" />}
              {copied ? t("art.copied") : t("art.copyLink")}
            </Button>

            <div
              className="ml-auto inline-flex items-center rounded-md border bg-muted/40 p-0.5 gap-0.5"
              role="group"
              aria-label={t("art.fontSize")}
              title={t("art.fontSize")}
            >
              {(["sm", "md", "lg"] as ArticleFontSize[]).map((size) => {
                const label = size === "sm" ? "A-" : size === "md" ? "A" : "A+";
                const isActive = fontSize === size;
                return (
                  <button
                    key={size}
                    type="button"
                    onClick={() => handleFontSize(size)}
                    aria-pressed={isActive}
                    data-testid={`button-font-size-${size}`}
                    className={`px-2 py-1 text-xs font-semibold rounded transition-colors ${
                      isActive
                        ? "bg-background text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="max-w-[680px] mx-auto">
            {/* Tags */}
            {article.tags && article.tags.length > 0 && (
              <div className="flex items-center flex-wrap gap-2 mb-8">
                <Tag className="h-4 w-4 text-muted-foreground shrink-0" />
                {article.tags.map(tag => (
                  <a
                    key={tag}
                    href={`/tag/${encodeURIComponent(tag)}`}
                    className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-muted hover:bg-muted/70 text-muted-foreground hover:text-foreground transition-colors capitalize"
                  >
                    #{tag}
                  </a>
                ))}
              </div>
            )}

            {/* Content */}
            <div
              className={`editorial-body mb-10 ${enableDropCap ? "editorial-dropcap" : ""}`}
              style={
                {
                  "--article-accent": categoryAccentVars[article.category] || "var(--primary)",
                  "--article-font-size": FONT_SIZE_VARS[fontSize].desktop,
                  "--article-font-size-sm": FONT_SIZE_VARS[fontSize].mobile,
                } as CSSProperties
              }
              data-testid="text-article-content"
            >
              {contentChunks.length === 0 && !hideDescription && article.description && (
                <p data-testid="text-article-description">{article.description}</p>
              )}
              {contentChunks.map((chunk, idx) => (
                <Fragment key={idx}>
                  <div
                    className={idx === 0 ? "contents editorial-chunk-first" : "contents"}
                    dangerouslySetInnerHTML={{ __html: sanitizeHtml(chunk) }}
                  />
                  {idx === 1 && contentChunks.length >= 3 && (
                    <div className="my-6">
                      <AdSlot format="in-article" slot={adSlot1} />
                    </div>
                  )}
                  {idx === 4 && contentChunks.length >= 6 && (
                    <div className="my-6">
                      <AdSlot format="in-article" slot={adSlot2} />
                    </div>
                  )}
                </Fragment>
              ))}
            </div>

            <AdSlot format="rectangle" slot={adSlotEnd} />

            {article.url && article.url.startsWith("http") && (
              <div className="mt-8 p-6 bg-muted rounded-lg">
                <p className="text-sm text-muted-foreground mb-3">{t("art.readOriginalPrompt")}</p>
                <Button asChild data-testid="button-read-original">
                  <a href={article.url} target="_blank" rel="noopener noreferrer nofollow">
                    <ExternalLink className="h-4 w-4 mr-2" />
                    {t("art.readOriginalBtn")}
                  </a>
                </Button>
              </div>
            )}
          </div>
        </article>

        {/* Related articles */}
        {relatedArticles.length > 0 && (
          <section className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 pb-12">
            <div className="border-t pt-10">
              <h2 className="text-2xl font-bold font-serif mb-6">{t("art.related")}</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {relatedArticles.map((a, idx) => (
                  <RevealOnScroll key={a.id} delayMs={idx * 70}>
                    <NewsCard article={a} />
                  </RevealOnScroll>
                ))}
              </div>
            </div>
          </section>
        )}
      </main>
      <Footer />
    </div>
  );
}
