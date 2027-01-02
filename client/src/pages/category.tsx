import { useQuery } from "@tanstack/react-query";
import { useRoute } from "wouter";
import { useState, useEffect } from "react";
import { Header } from "@/components/header";
import { Footer } from "@/components/footer";
import { NewsCard } from "@/components/news-card";
import { DailyVenue, useDining } from "@/components/dining-guide";
import { RioWeatherRadar } from "@/components/rio-weather-radar";
import { WindyWebcamsStrip } from "@/components/windy-webcams-strip";
import { RevealOnScroll } from "@/components/cinematic-ui";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { NewsArticle, NewsCategory } from "@shared/schema";
import { Filter, ChevronLeft, ChevronRight } from "lucide-react";
import { useLanguage, withLangParam } from "@/lib/i18n";

const PAGE_SIZE = 12;

interface NewsPage {
  news: NewsArticle[];
  total: number;
  page: number;
  limit: number;
}

const categoryGradients: Record<NewsCategory, string> = {
  cultura: "from-purple-600 to-purple-400",
  esportes: "from-green-600 to-green-400",
  shows: "from-pink-600 to-pink-400",
  gastronomia: "from-orange-600 to-orange-400",
  internacional: "from-blue-600 to-blue-400",
  "vida-noturna": "from-purple-600 to-indigo-400",
  cidade: "from-cyan-600 to-cyan-400",
  "regiao-metropolitana": "from-rose-700 to-rose-500",
  geral: "from-primary to-chart-2",
};

export default function Category() {
  const [, params] = useRoute("/categoria/:category");
  const category = params?.category as NewsCategory;
  const [filter, setFilter] = useState<"recentes" | "populares">("recentes");
  const [page, setPage] = useState(1);
  const { lang, t, categoryLabel } = useLanguage();

  // Reset pagination whenever category changes
  useEffect(() => {
    setPage(1);
  }, [category]);

  const sortParam = filter === "populares" ? "popular" : "recentes";
  const isRecent = sortParam === "recentes";
  const showDining = category === "gastronomia" && isRecent && page === 1;
  const { data: venues } = useDining(showDining);
  const { data: newsPage, isLoading, isFetching, isPlaceholderData } = useQuery<NewsPage>({
    queryKey: ["/api/news/category", category, sortParam, page, lang],
    queryFn: () =>
      fetch(
        withLangParam(
          `/api/news/category/${category}?page=${page}&limit=${PAGE_SIZE}&sort=${sortParam}`,
          lang
        )
      ).then((r) => r.json()),
    placeholderData: (previous, query) =>
      query?.queryKey[1] === category && query.queryKey[2] === sortParam ? previous : undefined,
    staleTime: isRecent ? 0 : 5 * 60 * 1000,
    refetchOnWindowFocus: isRecent,
    refetchInterval: isRecent && page === 1 ? 60_000 : false,
    enabled: !!category,
  });

  const news = newsPage?.news ?? [];
  const cards = news.map((article, idx) => (
    <RevealOnScroll key={article.id} delayMs={(idx % 3) * 60}>
      <NewsCard article={article} />
    </RevealOnScroll>
  ));
  if (showDining) {
    const picks = venues?.filter(v => v.dailyPosition)
      .sort((a, b) => a.dailyPosition! - b.dailyPosition!) ?? [];
    picks.forEach((v, i) => cards.splice(i * 3 + 1, 0, <DailyVenue key={v.id} venue={v} />));
  }
  const total = newsPage?.total ?? 0;
  const totalPages = Math.ceil(total / PAGE_SIZE);
  const gradient = (category && categoryGradients[category]) || categoryGradients.geral;
  const label = categoryLabel(category || "geral");

  const handleFilter = (f: "recentes" | "populares") => {
    setFilter(f);
    setPage(1);
  };

  return (
    <div className="min-h-screen flex flex-col">
      <Header />
      <main className="flex-1">
        <div className={`relative overflow-hidden bg-gradient-to-r ${gradient} py-10`}>
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                "radial-gradient(ellipse at 82% 20%, rgba(255,255,255,0.24) 0%, transparent 55%), linear-gradient(to top, rgba(0,0,0,0.28) 0%, transparent 65%)",
            }}
          />
          <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <h1 className="text-4xl md:text-5xl font-bold font-serif text-white mb-2 flex items-center gap-3 flex-wrap" data-testid="text-category-title">
              <span>{label}</span>
              {isFetching && isPlaceholderData && lang !== "pt" && (
                <Badge variant="secondary" className="text-xs font-sans font-semibold animate-pulse">
                  {t("art.translating")}
                </Badge>
              )}
            </h1>
            <p className="text-white/90 text-lg">
              {category === "gastronomia"
                ? ({
                    pt: "Restaurantes, bares e notícias da cozinha carioca",
                    en: "Restaurants, bars and food news from Rio",
                    es: "Restaurantes, bares y noticias de la cocina carioca",
                    it: "Ristoranti, bar e notizie della cucina carioca",
                    fr: "Restaurants, bars et actualités de la cuisine carioca",
                    ru: "Рестораны, бары и новости гастрономии Рио",
                    zh: "里约餐厅、酒吧与美食资讯",
                    hi: "रियो के रेस्टोरेंट, बार और खान-पान की खबरें",
                  } as Record<string, string>)[lang] || "Restaurants, bars and food news from Rio"
                : category === "regiao-metropolitana"
                  ? ({
                      pt: "Notícias de Niterói, São Gonçalo, Maricá, Itaboraí, Rio Bonito e Tanguá",
                      en: "News from Niterói, São Gonçalo, Maricá, Itaboraí, Rio Bonito and Tanguá",
                      es: "Noticias de Niterói, São Gonçalo, Maricá, Itaboraí, Rio Bonito y Tanguá",
                      it: "Notizie da Niterói, São Gonçalo, Maricá, Itaboraí, Rio Bonito e Tanguá",
                      fr: "Actualités de Niterói, São Gonçalo, Maricá, Itaboraí, Rio Bonito et Tanguá",
                      ru: "Новости Нитерой, Сан-Гонсалу, Марика, Итабораи, Риу-Бониту и Тангуа",
                      zh: "尼泰罗伊、圣贡萨洛等大都市区资讯",
                      hi: "नितेरोई, साओ गोंसालो और मेट्रो क्षेत्र की खबरें",
                    } as Record<string, string>)[lang] || "News from Greater Rio"
                  : t("cat.subtitle", { cat: label.toLowerCase() })}
            </p>
          </div>
        </div>

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
          {category === "cidade" && page === 1 && (
            <div className="mb-8">
              <RioWeatherRadar compact />
            </div>
          )}
          {category === "internacional" && page === 1 && (
            <div className="mb-8">
              <WindyWebcamsStrip defaultScope="world" maxItems={4} />
            </div>
          )}
          {/* Filter bar */}
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-3">
              <Filter className="h-5 w-5 text-muted-foreground" />
              <div className="flex gap-2">
                <Button
                  variant={filter === "recentes" ? "default" : "outline"}
                  size="sm"
                  onClick={() => handleFilter("recentes")}
                  data-testid="button-filter-recentes"
                >
                  {t("cat.newest")}
                </Button>
                <Button
                  variant={filter === "populares" ? "default" : "outline"}
                  size="sm"
                  onClick={() => handleFilter("populares")}
                  data-testid="button-filter-populares"
                >
                  {t("cat.popular")}
                </Button>
              </div>
            </div>
            {total > 0 && (
              <span className="text-sm text-muted-foreground">
                {total} {total === 1 ? t("cat.news_one") : t("cat.news_many")}
              </span>
            )}
          </div>

          {/* Grid */}
          {isLoading && news.length === 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {[...Array(9)].map((_, i) => (
                <div key={i} className="h-80 bg-muted rounded-md animate-pulse" />
              ))}
            </div>
          ) : cards.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {cards}
            </div>
          ) : (
            <div className="text-center py-12">
              <p className="text-muted-foreground" data-testid="text-no-news">
                {t("cat.empty")}
              </p>
            </div>
          )}

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-center gap-2 mt-10">
              <Button
                variant="outline"
                size="sm"
                onClick={() => { setPage((p) => Math.max(1, p - 1)); window.scrollTo({ top: 0, behavior: "smooth" }); }}
                disabled={page === 1}
              >
                <ChevronLeft className="h-4 w-4" />
                {t("page.prev")}
              </Button>
              <div className="flex gap-1">
                {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
                  const p = Math.max(1, Math.min(totalPages - 4, page - 2)) + i;
                  return (
                    <Button
                      key={p}
                      variant={p === page ? "default" : "outline"}
                      size="sm"
                      className="w-9"
                      onClick={() => { setPage(p); window.scrollTo({ top: 0, behavior: "smooth" }); }}
                    >
                      {p}
                    </Button>
                  );
                })}
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => { setPage((p) => Math.min(totalPages, p + 1)); window.scrollTo({ top: 0, behavior: "smooth" }); }}
                disabled={page === totalPages}
              >
                {t("page.next")}
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
}
