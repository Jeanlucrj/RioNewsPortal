import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { useState, useEffect, useRef } from "react";
import { Link } from "wouter";
import { Header } from "@/components/header";
import { Footer } from "@/components/footer";
import { NewsCard } from "@/components/news-card";
import { EventCard } from "@/components/event-card";
import { RevealOnScroll, EditorialVideoLayer, isNewsroomArticle } from "@/components/cinematic-ui";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { NewsArticle, Event } from "@shared/schema";
import { Newspaper, Calendar as CalendarIcon, TrendingUp, ChevronLeft, ChevronRight, Eye, Sparkles, ArrowRight, Compass } from "lucide-react";
import { getDefaultImage } from "@/lib/image-service";
import { formatDistanceToNow } from "date-fns";
import { useLanguage, withLangParam, prefetchArticle } from "@/lib/i18n";
import { queryClient } from "@/lib/queryClient";

const PAGE_SIZE = 9;

interface NewsPage {
  news: NewsArticle[];
  total: number;
  page: number;
  limit: number;
}

export default function Home() {
  const [page, setPage] = useState(1);
  const [heroIndex, setHeroIndex] = useState(0);
  const [isHeroPaused, setIsHeroPaused] = useState(false);
  const [hasSwitchedSlide, setHasSwitchedSlide] = useState(false);
  const heroParallaxRef = useRef<HTMLDivElement | null>(null);
  const { lang, t, dateLocale } = useLanguage();

  const { data: newsPage, isLoading: newsLoading, isFetching: newsFetching, isPlaceholderData: newsIsPlaceholder } = useQuery<NewsPage>({
    queryKey: ["/api/news", page, lang],
    queryFn: () => fetch(withLangParam(`/api/news?page=${page}&limit=${PAGE_SIZE}`, lang)).then((r) => r.json()),
    placeholderData: keepPreviousData,
    staleTime: 5 * 60 * 1000,
    refetchInterval: 300000,
  });

  const { data: originals = [] } = useQuery<NewsArticle[]>({
    queryKey: ["/api/news/originals", lang],
    queryFn: () => fetch(withLangParam("/api/news/originals?limit=6", lang)).then((r) => (r.ok ? r.json() : [])),
    placeholderData: keepPreviousData,
    staleTime: 5 * 60 * 1000,
    refetchInterval: 300000,
  });

  const { data: guides = [] } = useQuery<NewsArticle[]>({
    queryKey: ["/api/news/guides", lang],
    queryFn: () => fetch(withLangParam("/api/news/guides", lang)).then((r) => (r.ok ? r.json() : [])),
    placeholderData: keepPreviousData,
    staleTime: 10 * 60 * 1000,
  });

  const { data: mostRead } = useQuery<NewsArticle[]>({
    queryKey: ["/api/news/most-read", lang],
    queryFn: () => fetch(withLangParam("/api/news/most-read?limit=5", lang)).then((r) => r.json()),
    placeholderData: keepPreviousData,
    staleTime: 5 * 60 * 1000,
    refetchInterval: 300000,
  });

  const { data: events, isLoading: eventsLoading } = useQuery<Event[]>({
    queryKey: ["/api/events"],
    staleTime: 5 * 60 * 1000,
  });

  const news = newsPage?.news ?? [];
  const total = newsPage?.total ?? 0;
  const totalPages = Math.ceil(total / PAGE_SIZE);

  // Prefetch next page quietly so pagination feels instant
  useEffect(() => {
    if (page < totalPages && lang === "pt") {
      const next = page + 1;
      queryClient.prefetchQuery({
        queryKey: ["/api/news", next, lang],
        queryFn: () => fetch(`/api/news?page=${next}&limit=${PAGE_SIZE}`).then((r) => r.json()),
        staleTime: 5 * 60 * 1000,
      });
    }
  }, [page, totalPages, lang]);

  // Hero pool: ALWAYS prioritize Redação original articles so RSS volume never hides them
  const heroPool = page === 1
    ? (originals.length > 0
        ? originals.slice(0, 5)
        : [
            ...news.filter(a => (a.isManual || a.source === "Diário do Carioca") && a.tags?.includes("destaque-capa")),
            ...news.filter(a => (a.isManual || a.source === "Diário do Carioca") && !a.tags?.includes("destaque-capa")),
            ...news.filter(a => a.source !== "Diário do Carioca" && !a.isManual),
          ].slice(0, 5))
    : [];
  const featuredNews = heroPool[heroIndex % Math.max(heroPool.length, 1)];
  const newsroomStrip = page === 1
    ? originals.filter(a => a.id !== featuredNews?.id).slice(0, 3)
    : [];
  const shownIds = new Set([
    ...(featuredNews ? [featuredNews.id] : []),
    ...newsroomStrip.map(a => a.id),
    ...guides.map(g => g.id),
  ]);
  const gridNews = page === 1 ? news.filter(a => !shownIds.has(a.id)) : news;

  const selectHeroSlide = (nextIndex: number) => {
    setHasSwitchedSlide(true);
    setHeroIndex((nextIndex + heroPool.length) % Math.max(heroPool.length, 1));
  };

  useEffect(() => {
    if (heroPool.length <= 1 || isHeroPaused) return;
    const timer = setInterval(() => {
      setHasSwitchedSlide(true);
      setHeroIndex((prev) => (prev + 1) % heroPool.length);
    }, 9000);
    return () => clearInterval(timer);
  }, [heroPool.length, isHeroPaused, heroIndex]);

  // Subtle desktop-only scroll parallax on hero image stack (GPU-only)
  useEffect(() => {
    let rafId = 0;
    const updateParallax = () => {
      rafId = 0;
      const el = heroParallaxRef.current;
      if (!el) return;
      if (window.innerWidth < 768) {
        el.style.transform = "translate3d(0, 0, 0)";
        return;
      }
      const offset = Math.min(window.scrollY * 0.14, 68);
      el.style.transform = `translate3d(0, ${offset}px, 0)`;
    };

    const schedule = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(updateParallax);
    };

    updateParallax();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [featuredNews?.id]);

  return (
    <div className="min-h-screen flex flex-col">
      <Header />
      <main className="flex-1">
        {newsLoading && news.length === 0 ? (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
            <div className="h-96 bg-muted rounded-md animate-pulse mb-8" />
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {[...Array(6)].map((_, i) => (
                <div key={i} className="h-80 bg-muted rounded-md animate-pulse" />
              ))}
            </div>
          </div>
        ) : (
          <>
            {/* Hero — only on first page */}
            {featuredNews && (
              <section
                className="mb-8 sm:mb-12 px-3 sm:px-4 md:px-6 lg:px-8"
                onMouseEnter={() => setIsHeroPaused(true)}
                onMouseLeave={() => setIsHeroPaused(false)}
              >
                <div className="relative h-[320px] sm:h-[420px] md:h-[520px] lg:h-[580px] max-w-7xl mx-auto rounded-xl overflow-hidden ring-1 ring-white/10 shadow-2xl">
                  <div className="cinema-ambient-beam z-[5]" aria-hidden="true" />
                  <div
                    ref={heroParallaxRef}
                    className="absolute -inset-y-6 inset-x-0 will-change-transform"
                  >
                    {heroPool.map((slide, idx) => {
                      const activeIdx = heroIndex % Math.max(heroPool.length, 1);
                      const isActive = idx === activeIdx;
                      const slideImg = slide.imageUrl || getDefaultImage(slide.category, slide.title, slide.description);
                      return (
                        <div
                          key={slide.id}
                          className={`absolute inset-0 transition-opacity duration-1000 ease-out ${
                            isActive ? "opacity-100 z-[1]" : "opacity-0 z-0 pointer-events-none"
                          }`}
                          aria-hidden={!isActive}
                        >
                          {isNewsroomArticle(slide) ? (
                            <EditorialVideoLayer
                              article={slide}
                              posterUrl={slideImg}
                              active={isActive}
                              eager={idx === 0}
                              showBadge={true}
                              badgeClassName="top-9 right-4"
                              className="w-full h-full"
                            />
                          ) : (
                            <img
                              key={`slide-${slide.id}-${isActive ? heroIndex : "idle"}`}
                              src={slideImg}
                              alt={slide.title}
                              className={`w-full h-full object-cover object-center ${
                                isActive ? "ken-burns-cinematic" : ""
                              }`}
                              loading={idx === 0 ? "eager" : "lazy"}
                              fetchPriority={idx === 0 ? "high" : "low"}
                              decoding="async"
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <div className="absolute inset-0 hero-vignette z-[2] pointer-events-none" />

                  {heroPool.length > 1 && (
                    <>
                      <button
                        type="button"
                        onClick={() => selectHeroSlide(heroIndex - 1)}
                        aria-label={t("page.prev")}
                        className="hidden sm:flex items-center justify-center absolute left-4 top-1/2 -translate-y-1/2 z-[4] h-10 w-10 rounded-full bg-black/35 hover:bg-black/60 text-white/90 backdrop-blur-md border border-white/15 transition-all duration-200 hover:scale-105"
                      >
                        <ChevronLeft className="h-5 w-5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => selectHeroSlide(heroIndex + 1)}
                        aria-label={t("page.next")}
                        className="hidden sm:flex items-center justify-center absolute right-4 top-1/2 -translate-y-1/2 z-[4] h-10 w-10 rounded-full bg-black/35 hover:bg-black/60 text-white/90 backdrop-blur-md border border-white/15 transition-all duration-200 hover:scale-105"
                      >
                        <ChevronRight className="h-5 w-5" />
                      </button>
                    </>
                  )}

                  <div className="relative z-[3] h-full flex items-end pb-9 sm:pb-10 md:pb-12 lg:pb-14 px-4 sm:px-6 md:px-10 lg:px-14">
                    <div
                      key={featuredNews.id}
                      className={`max-w-3xl ${hasSwitchedSlide ? "hero-text-enter" : ""}`}
                    >
                      <span className="inline-block px-2 py-0.5 sm:px-3 sm:py-1 bg-primary text-primary-foreground text-xs font-bold uppercase tracking-wide rounded mb-2 sm:mb-4 shadow-md">
                        {(featuredNews.source === "Diário do Carioca" || featuredNews.isManual) ? t("home.ourNewsroom") : t("home.featured")}
                      </span>
                      <h1 className="text-xl sm:text-2xl md:text-4xl lg:text-5xl font-bold font-serif text-white mb-2 sm:mb-3 md:mb-4 leading-tight line-clamp-3 drop-shadow-[0_2px_12px_rgba(0,0,0,0.55)]">
                        {featuredNews.title}
                      </h1>
                      <p className="hidden sm:block text-sm md:text-base lg:text-lg text-white/90 mb-4 md:mb-6 line-clamp-2 drop-shadow-[0_1px_6px_rgba(0,0,0,0.45)]">
                        {featuredNews.description}
                      </p>
                      <Link
                        href={`/noticia/${encodeURIComponent(featuredNews.slug || featuredNews.id)}`}
                        onMouseEnter={() => prefetchArticle(featuredNews.slug || featuredNews.id, lang)}
                        className="group inline-flex items-center gap-2 px-4 py-2 sm:px-5 sm:py-2.5 md:px-6 md:py-3 bg-primary text-primary-foreground rounded-md text-sm sm:text-base font-semibold hover:bg-primary/90 transition-colors shadow-lg"
                      >
                        <span>{t("home.readMore")}</span>
                        <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1" />
                      </Link>
                    </div>
                  </div>

                  {heroPool.length > 1 && (
                    <div className="absolute bottom-3 sm:bottom-4 inset-x-4 sm:inset-x-8 md:inset-x-10 lg:inset-x-14 z-[4] flex items-center gap-2">
                      {heroPool.map((slide, idx) => {
                        const activeIdx = heroIndex % Math.max(heroPool.length, 1);
                        const isActive = idx === activeIdx;
                        return (
                          <button
                            key={`indicator-${slide.id}`}
                            type="button"
                            onClick={() => selectHeroSlide(idx)}
                            aria-label={`${idx + 1}. ${slide.title}`}
                            className="h-1 flex-1 max-w-16 rounded-full bg-white/25 overflow-hidden hover:bg-white/40 transition-colors"
                          >
                            {isActive ? (
                              <span
                                key={`progress-${heroIndex}`}
                                className="block h-full w-full bg-white hero-progress-fill"
                                style={{ animationPlayState: isHeroPaused ? "paused" : "running" }}
                              />
                            ) : idx < activeIdx ? (
                              <span className="block h-full w-full bg-white/75" />
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* Main content + Mais Lidas sidebar */}
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
              <div className="flex flex-col lg:flex-row gap-8">

                {/* News grid */}
                <div className="flex-1 min-w-0">
                  {page === 1 && newsroomStrip.length > 0 && (
                    <section className="mb-10">
                      <div className="flex items-center gap-2.5 mb-5">
                        <Sparkles className="h-5 w-5 text-primary" />
                        <h2 className="text-xl sm:text-2xl md:text-3xl font-bold font-serif">
                          {t("home.newsroomSection")}
                        </h2>
                        <Badge className="uppercase text-[10px] tracking-wider">
                          {t("home.newsroomBadge")}
                        </Badge>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                        {newsroomStrip.map((article, idx) => (
                          <RevealOnScroll key={article.id} delayMs={idx * 70}>
                            <NewsCard article={article} cinematicVideo />
                          </RevealOnScroll>
                        ))}
                      </div>
                    </section>
                  )}

                  <div className="flex items-center gap-3 mb-6">
                    <Newspaper className="h-5 w-5 sm:h-6 sm:w-6 text-primary" />
                    <h2 className="text-xl sm:text-2xl md:text-3xl font-bold font-serif">{t("home.recent")}</h2>
                    {newsFetching && newsIsPlaceholder && lang !== "pt" && (
                      <Badge variant="outline" className="text-xs animate-pulse">
                        {t("art.translating")}
                      </Badge>
                    )}
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    {gridNews.map((article, idx) => (
                      <RevealOnScroll key={article.id} delayMs={(idx % 3) * 65}>
                        <NewsCard article={article} />
                      </RevealOnScroll>
                    ))}
                  </div>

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

                {/* Sidebar — Mais Lidas */}
                {mostRead && mostRead.length > 0 && (
                  <aside className="lg:w-72 shrink-0">
                    <RevealOnScroll className="sticky top-20">
                      <div className="flex items-center gap-2 mb-4">
                        <TrendingUp className="h-5 w-5 text-red-500" />
                        <h3 className="text-xl font-bold font-serif">{t("home.mostRead")}</h3>
                      </div>
                      <div className="space-y-4">
                        {mostRead.map((article, idx) => (
                          <Link
                            key={article.id}
                            href={`/noticia/${encodeURIComponent(article.slug || article.id)}`}
                            onMouseEnter={() => prefetchArticle(article.slug || article.id, lang)}
                            className="flex gap-3 group"
                          >
                            <span className="text-3xl font-bold text-muted-foreground/30 leading-none w-8 shrink-0 mt-1">
                              {idx + 1}
                            </span>
                            <div className="min-w-0">
                              <p className="text-sm font-semibold leading-snug line-clamp-3 group-hover:text-primary transition-colors">
                                {article.title}
                              </p>
                              <div className="flex items-center gap-2 mt-1 text-xs text-muted-foreground">
                                <Eye className="h-3 w-3" />
                                <span>{(article.views ?? 0).toLocaleString(lang === "en" ? "en-US" : lang === "es" ? "es-ES" : "pt-BR")} {t("home.reads")}</span>
                                <span>·</span>
                                <span>{formatDistanceToNow(new Date(article.publishedAt), { addSuffix: true, locale: dateLocale })}</span>
                              </div>
                            </div>
                          </Link>
                        ))}
                      </div>
                    </RevealOnScroll>
                  </aside>
                )}
              </div>
            </div>

            {/* Events */}
            {events && events.length > 0 && (
              <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
                <RevealOnScroll>
                  <div className="flex items-center gap-3 mb-6">
                    <CalendarIcon className="h-6 w-6 text-primary" />
                    <h2 className="text-3xl font-bold font-serif">{t("home.events")}</h2>
                  </div>
                  {eventsLoading ? (
                    <div className="space-y-4">
                      {[...Array(3)].map((_, i) => (
                        <div key={i} className="h-32 bg-muted rounded-md animate-pulse" />
                      ))}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                      {events.slice(0, 6).map((event) => (
                        <EventCard key={event.id} event={event} />
                      ))}
                    </div>
                  )}
                </RevealOnScroll>
              </section>
            )}

            {/* Permanent Rio Pillar Guides — SEO / GEO internal authority */}
            {page === 1 && guides.length > 0 && (
              <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 border-t border-border/60">
                <RevealOnScroll>
                  <div className="flex flex-wrap items-center gap-2.5 mb-2">
                    <Compass className="h-5 w-5 text-primary" />
                    <h2 className="text-2xl sm:text-3xl font-bold font-serif">
                      {t("home.guidesSection")}
                    </h2>
                    <Badge className="uppercase text-[10px] tracking-wider">
                      {t("home.guidesBadge")}
                    </Badge>
                  </div>
                  <p className="text-sm sm:text-base text-muted-foreground mb-6 max-w-2xl">
                    {t("home.guidesSubtitle")}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                    {guides.map((guide, idx) => (
                      <RevealOnScroll key={guide.id} delayMs={(idx % 3) * 60}>
                        <NewsCard article={guide} />
                      </RevealOnScroll>
                    ))}
                  </div>
                </RevealOnScroll>
              </section>
            )}

            {/* Editorial FAQ — improves AI search visibility (GEO) & user answers */}
            {page === 1 && (
              <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 border-t border-border/60">
                <RevealOnScroll>
                  <h2 className="text-2xl sm:text-3xl font-bold font-serif mb-6">
                    {lang === "en"
                      ? "Frequently Asked Questions"
                      : lang === "es"
                        ? "Preguntas Frecuentes"
                        : "Perguntas Frequentes"}
                  </h2>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {(lang === "en"
                      ? [
                          {
                            q: "What is Diário do Carioca?",
                            a: "Diário do Carioca (odiariocarioca.com.br) is an independent Rio de Janeiro digital newspaper covering city services, sports, culture, concerts, nightlife, gastronomy, and world news.",
                          },
                          {
                            q: "Which Rio de Janeiro topics and neighborhoods are covered?",
                            a: "We cover traffic, MetrôRio, BRT, health, public services, and events across Zona Sul, Zona Norte, Zona Oeste, Centro, Barra da Tijuca, Copacabana, Ipanema, Lapa, and Maracanã.",
                          },
                          {
                            q: "How often are articles updated?",
                            a: "Curated news feeds refresh continuously and our newsroom publishes 15 original reports daily across morning, afternoon, and evening shifts (Brasília time).",
                          },
                          {
                            q: "Where can I find concerts, cultural events, and nightlife in Rio?",
                            a: "Browse Shows, Culture, and Nightlife in the navigation menu for concerts, festivals, theater, museums, bars, and weekend agendas in Rio.",
                          },
                          {
                            q: "Do you cover Flamengo, Fluminense, Vasco, and Botafogo?",
                            a: "Yes. Our Sports section prioritizes Rio's four major clubs, Maracanã matches, and national championships.",
                          },
                          {
                            q: "Can I read the portal in Portuguese, English, or Spanish?",
                            a: "Yes. Use the PT | EN | ES selector in the top header to switch the site language at any time.",
                          },
                        ]
                      : lang === "es"
                        ? [
                            {
                              q: "¿Qué es Diário do Carioca?",
                              a: "Diário do Carioca (odiariocarioca.com.br) es un portal independiente de noticias de Río de Janeiro con reportajes propios y cobertura de ciudad, deportes, cultura, shows, gastronomía y vida nocturna.",
                            },
                            {
                              q: "¿Qué temas y barrios de Río de Janeiro cubre el portal?",
                              a: "Cubrimos tránsito, transporte público, salud, servicios y eventos en Zona Sur, Zona Norte, Zona Oeste, Centro, Barra da Tijuca, Copacabana, Ipanema, Lapa y Maracaná.",
                            },
                            {
                              q: "¿Con qué frecuencia se actualizan las noticias?",
                              a: "La curaduría se actualiza continuamente y la Redacción publica 15 reportajes originales al día en tres turnos: mañana, tarde y noche.",
                            },
                            {
                              q: "¿Dónde encontrar shows, cultura y vida nocturna en Río?",
                              a: "En las secciones Shows, Cultura y Vida Nocturna reunimos conciertos, festivales, teatro, museos, bares y agenda de fin de semana.",
                            },
                            {
                              q: "¿Cubren a Flamengo, Fluminense, Vasco y Botafogo?",
                              a: "Sí. Nuestra sección de Deportes prioriza los cuatro grandes clubes cariocas y los partidos en el Maracaná.",
                            },
                            {
                              q: "¿Puedo leer el sitio en portugués, inglés o español?",
                              a: "Sí. En el encabezado puedes cambiar entre PT, EN y ES cuando quieras.",
                            },
                          ]
                        : [
                            {
                              q: "O que é o Diário do Carioca?",
                              a: "O Diário do Carioca (odiariocarioca.com.br) é um portal independente de jornalismo digital do Rio de Janeiro, com reportagens próprias da Redação e cobertura atualizada de cidade, esportes, cultura, shows, gastronomia e vida noturna.",
                            },
                            {
                              q: "Quais assuntos e bairros do Rio de Janeiro o portal cobre?",
                              a: "Cobrimos trânsito, CET-Rio, MetrôRio, BRT, saúde, obras e serviços públicos da Zona Sul, Zona Norte, Zona Oeste, Centro, Barra da Tijuca e Região Metropolitana, além de eventos em Copacabana, Ipanema, Lapa e Maracanã.",
                            },
                            {
                              q: "Com que frequência as notícias são atualizadas?",
                              a: "O portal atualiza a curadoria continuamente ao longo do dia e a Redação publica 15 reportagens originais por dia em três turnos: manhã (07h–11h), tarde (13h–17h) e noite (19h–23h).",
                            },
                            {
                              q: "Onde acompanhar a agenda de shows, eventos culturais e vida noturna?",
                              a: "As editorias Shows, Cultura e Vida Noturna reúnem estreias, festivais, peças, exposições, bares e programações de fim de semana no Rio.",
                            },
                            {
                              q: "O portal cobre Flamengo, Fluminense, Vasco e Botafogo?",
                              a: "Sim. A editoria Esportes prioriza os quatro grandes clubes do Rio de Janeiro, partidas no Maracanã e campeonatos nacionais.",
                            },
                            {
                              q: "Posso ler as notícias em inglês ou espanhol?",
                              a: "Sim. O cabeçalho oferece alternância rápida entre Português (PT), Inglês (EN) e Espanhol (ES).",
                            },
                          ]
                    ).map((item, idx) => (
                      <details
                        key={item.q}
                        open={idx < 2}
                        className="group rounded-lg border border-border/70 bg-card/60 p-4 transition-colors hover:border-primary/40"
                      >
                        <summary className="cursor-pointer list-none font-semibold text-sm sm:text-base flex items-center justify-between gap-2">
                          <span>{item.q}</span>
                          <span className="text-primary text-lg leading-none transition-transform group-open:rotate-45">+</span>
                        </summary>
                        <p className="mt-2.5 text-sm text-muted-foreground leading-relaxed">
                          {item.a}
                        </p>
                      </details>
                    ))}
                  </div>
                </RevealOnScroll>
              </section>
            )}
          </>
        )}
      </main>
      <Footer />
    </div>
  );
}
