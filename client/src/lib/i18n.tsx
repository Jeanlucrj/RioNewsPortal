import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from "react";
import { ptBR, enUS, es } from "date-fns/locale";
import type { Locale } from "date-fns";
import type { NewsArticle, NewsCategory } from "@shared/schema";
import { queryClient } from "./queryClient";

export type SupportedLang = "pt" | "en" | "es";

const STORAGE_KEY = "ddc_lang";

const DATE_LOCALES: Record<SupportedLang, Locale> = {
  pt: ptBR,
  en: enUS,
  es,
};

const CATEGORY_LABELS: Record<SupportedLang, Record<string, string>> = {
  pt: {
    cidade: "Cidade",
    cultura: "Cultura",
    esportes: "Esportes",
    shows: "Shows",
    "vida-noturna": "Vida Noturna",
    gastronomia: "Gastronomia",
    "regiao-metropolitana": "Região Metropolitana",
    internacional: "Internacional",
    geral: "Geral",
  },
  en: {
    cidade: "City",
    cultura: "Culture",
    esportes: "Sports",
    shows: "Concerts",
    "vida-noturna": "Nightlife",
    gastronomia: "Food",
    "regiao-metropolitana": "Metro Area",
    internacional: "World",
    geral: "General",
  },
  es: {
    cidade: "Ciudad",
    cultura: "Cultura",
    esportes: "Deportes",
    shows: "Shows",
    "vida-noturna": "Vida Nocturna",
    gastronomia: "Gastronomía",
    "regiao-metropolitana": "Región Metropolitana",
    internacional: "Internacional",
    geral: "General",
  },
};

const MESSAGES: Record<SupportedLang, Record<string, string>> = {
  pt: {
    "nav.home": "Início",
    "nav.search": "Buscar",
    "nav.menu": "Menu",
    "ticker.latest": "Últimas",
    "ticker.sports": "Esportes",
    "home.recent": "Notícias Recentes",
    "home.newsroomSection": "Da Redação · Exclusivos",
    "home.newsroomBadge": "Original",
    "home.guidesSection": "Guias do Rio",
    "home.guidesSubtitle": "Roteiros permanentes e atualizados pela Redação para aproveitar o melhor do Rio",
    "home.guidesBadge": "Guia Completo",
    "home.mostRead": "Mais Lidas",
    "home.events": "Agenda de Eventos",
    "home.readMore": "Ler Notícia",
    "home.ourNewsroom": "Nossa Redação",
    "home.featured": "Destaque",
    "home.read": "leitura",
    "home.reads": "leituras",
    "page.prev": "Anterior",
    "page.next": "Próxima",
    "page.loading": "Carregando...",
    "cat.subtitle": "As últimas notícias sobre {cat} no Rio de Janeiro",
    "cat.newest": "Mais Recentes",
    "cat.popular": "Mais Lidas",
    "cat.news_one": "notícia",
    "cat.news_many": "notícias",
    "cat.empty": "Nenhuma notícia encontrada nesta categoria",
    "art.notFound": "Notícia não encontrada",
    "art.source": "Fonte",
    "art.by": "Por",
    "art.viewOriginal": "Ver fonte original",
    "art.share": "Compartilhar:",
    "art.copied": "Copiado!",
    "art.copyLink": "Copiar link",
    "art.readOriginalPrompt": "Leia a matéria completa na fonte original:",
    "art.readOriginalBtn": "Ver notícia original",
    "art.related": "Veja também",
    "art.translating": "Traduzindo...",
    "art.minRead": "min de leitura",
    "art.fontSize": "Tamanho da letra",
    "search.placeholder": "Buscar notícias...",
    "search.minChars": "Digite pelo menos 3 caracteres para buscar",
    "search.noResults": "Nenhum resultado encontrado",
    "footer.tagline": "Seu portal de notícias sobre cultura, esportes, shows e vida noturna no Rio de Janeiro.",
    "footer.categories": "Categorias",
    "footer.guides": "Guias do Rio",
    "footer.social": "Redes Sociais",
    "footer.newsletter": "Newsletter",
    "footer.newsletterDesc": "Receba as últimas notícias do Rio",
    "footer.emailPlaceholder": "Seu email",
    "footer.subscribe": "Assinar",
    "footer.rights": "Todos os direitos reservados.",
    "footer.about": "Sobre Nós",
    "footer.contact": "Contato",
    "footer.privacy": "Política de Privacidade",
    "footer.terms": "Termos de Uso",
    "footer.invalidEmail": "E-mail inválido",
    "footer.invalidEmailDesc": "Por favor, insira um e-mail válido.",
    "footer.subSuccess": "Sucesso!",
    "footer.subSuccessDesc": "Você foi inscrito na nossa newsletter.",
    "footer.subError": "Erro",
    "footer.subErrorDesc": "Não foi possível realizar a inscrição. Tente novamente.",
    "ad.label": "Publicidade",
    "video.badge": "Redação · Vídeo",
    "event.at": "às",
    "event.tickets": "Ingressos",
  },
  en: {
    "nav.home": "Home",
    "nav.search": "Search",
    "nav.menu": "Menu",
    "ticker.latest": "Breaking",
    "ticker.sports": "Sports",
    "home.recent": "Latest News",
    "home.newsroomSection": "From Our Newsroom",
    "home.newsroomBadge": "Original",
    "home.guidesSection": "Rio de Janeiro Guides",
    "home.guidesSubtitle": "Permanent newsroom guides to make the most of Rio de Janeiro",
    "home.guidesBadge": "Complete Guide",
    "home.mostRead": "Most Read",
    "home.events": "Events Calendar",
    "home.readMore": "Read Article",
    "home.ourNewsroom": "Our Newsroom",
    "home.featured": "Featured",
    "home.read": "view",
    "home.reads": "views",
    "page.prev": "Previous",
    "page.next": "Next",
    "page.loading": "Loading...",
    "cat.subtitle": "The latest {cat} news in Rio de Janeiro",
    "cat.newest": "Latest",
    "cat.popular": "Most Read",
    "cat.news_one": "article",
    "cat.news_many": "articles",
    "cat.empty": "No articles found in this category",
    "art.notFound": "Article not found",
    "art.source": "Source",
    "art.by": "By",
    "art.viewOriginal": "View original source",
    "art.share": "Share:",
    "art.copied": "Copied!",
    "art.copyLink": "Copy link",
    "art.readOriginalPrompt": "Read the full story at the original source:",
    "art.readOriginalBtn": "View original article",
    "art.related": "Related stories",
    "art.translating": "Translating...",
    "art.minRead": "min read",
    "art.fontSize": "Text size",
    "search.placeholder": "Search news...",
    "search.minChars": "Type at least 3 characters to search",
    "search.noResults": "No results found",
    "footer.tagline": "Your Rio de Janeiro news portal covering culture, sports, concerts, and nightlife.",
    "footer.categories": "Categories",
    "footer.guides": "Rio Guides",
    "footer.social": "Social Media",
    "footer.newsletter": "Newsletter",
    "footer.newsletterDesc": "Get the latest news from Rio",
    "footer.emailPlaceholder": "Your email",
    "footer.subscribe": "Subscribe",
    "footer.rights": "All rights reserved.",
    "footer.about": "About Us",
    "footer.contact": "Contact",
    "footer.privacy": "Privacy Policy",
    "footer.terms": "Terms of Use",
    "footer.invalidEmail": "Invalid email",
    "footer.invalidEmailDesc": "Please enter a valid email address.",
    "footer.subSuccess": "Success!",
    "footer.subSuccessDesc": "You are now subscribed to our newsletter.",
    "footer.subError": "Error",
    "footer.subErrorDesc": "Could not subscribe right now. Please try again.",
    "ad.label": "Advertisement",
    "video.badge": "Newsroom · Video",
    "event.at": "at",
    "event.tickets": "Tickets",
  },
  es: {
    "nav.home": "Inicio",
    "nav.search": "Buscar",
    "nav.menu": "Menú",
    "ticker.latest": "Última Hora",
    "ticker.sports": "Deportes",
    "home.recent": "Últimas Noticias",
    "home.newsroomSection": "De Nuestra Redacción",
    "home.newsroomBadge": "Original",
    "home.guidesSection": "Guías de Río de Janeiro",
    "home.guidesSubtitle": "Guías permanentes de la Redacción para disfrutar lo mejor de Río",
    "home.guidesBadge": "Guía Completa",
    "home.mostRead": "Más Leídas",
    "home.events": "Agenda de Eventos",
    "home.readMore": "Leer Noticia",
    "home.ourNewsroom": "Nuestra Redacción",
    "home.featured": "Destacado",
    "home.read": "lectura",
    "home.reads": "lecturas",
    "page.prev": "Anterior",
    "page.next": "Siguiente",
    "page.loading": "Cargando...",
    "cat.subtitle": "Las últimas noticias de {cat} en Río de Janeiro",
    "cat.newest": "Más Recientes",
    "cat.popular": "Más Leídas",
    "cat.news_one": "noticia",
    "cat.news_many": "noticias",
    "cat.empty": "No se encontraron noticias en esta categoría",
    "art.notFound": "Noticia no encontrada",
    "art.source": "Fuente",
    "art.by": "Por",
    "art.viewOriginal": "Ver fuente original",
    "art.share": "Compartir:",
    "art.copied": "¡Copiado!",
    "art.copyLink": "Copiar enlace",
    "art.readOriginalPrompt": "Lee la noticia completa en la fuente original:",
    "art.readOriginalBtn": "Ver noticia original",
    "art.related": "Ver también",
    "art.translating": "Traduciendo...",
    "art.minRead": "min de lectura",
    "art.fontSize": "Tamaño de letra",
    "search.placeholder": "Buscar noticias...",
    "search.minChars": "Escribe al menos 3 caracteres para buscar",
    "search.noResults": "No se encontraron resultados",
    "footer.tagline": "Tu portal de noticias sobre cultura, deportes, shows y vida nocturna en Río de Janeiro.",
    "footer.categories": "Categorías",
    "footer.guides": "Guías de Río",
    "footer.social": "Redes Sociales",
    "footer.newsletter": "Boletín",
    "footer.newsletterDesc": "Recibe las últimas noticias de Río",
    "footer.emailPlaceholder": "Tu correo",
    "footer.subscribe": "Suscribirse",
    "footer.rights": "Todos los derechos reservados.",
    "footer.about": "Sobre Nosotros",
    "footer.contact": "Contacto",
    "footer.privacy": "Política de Privacidad",
    "footer.terms": "Términos de Uso",
    "footer.invalidEmail": "Correo inválido",
    "footer.invalidEmailDesc": "Por favor, ingresa un correo válido.",
    "footer.subSuccess": "¡Éxito!",
    "footer.subSuccessDesc": "Te suscribiste a nuestro boletín.",
    "footer.subError": "Error",
    "footer.subErrorDesc": "No se pudo completar la suscripción. Intenta nuevamente.",
    "ad.label": "Publicidad",
    "video.badge": "Redacción · Video",
    "event.at": "a las",
    "event.tickets": "Entradas",
  },
};

export function langQuery(lang: SupportedLang): string {
  return lang === "pt" ? "" : `lang=${lang}`;
}

export function withLangParam(url: string, lang: SupportedLang): string {
  if (lang === "pt") return url;
  return `${url}${url.includes("?") ? "&" : "?"}lang=${lang}&tv=2`;
}

export function prefetchArticle(slugOrId: string, lang: SupportedLang): void {
  if (!slugOrId) return;
  const key = ["/api/news/item", slugOrId, lang];
  const url = withLangParam(`/api/news/${encodeURIComponent(slugOrId)}`, lang);
  queryClient.prefetchQuery({
    queryKey: key,
    queryFn: () => fetch(url).then((r) => (r.ok ? r.json() : null)),
    staleTime: 5 * 60 * 1000,
  });
}

export function prefetchCategory(category: NewsCategory, lang: SupportedLang): void {
  if (!category) return;
  const url = withLangParam(`/api/news/category/${category}?page=1&limit=12&sort=recentes`, lang);
  queryClient.prefetchQuery({
    queryKey: ["/api/news/category", category, "recentes", 1, lang],
    queryFn: () => fetch(url).then((r) => r.json()),
    staleTime: 5 * 60 * 1000,
  });
}

export function findCachedArticle(slugOrId: string, lang: SupportedLang): NewsArticle | undefined {
  if (!slugOrId) return undefined;
  const queries = queryClient.getQueryCache().getAll();
  for (const q of queries) {
    // Only reuse cached placeholder data that matches the active language
    if (!Array.isArray(q.queryKey) || !q.queryKey.includes(lang)) continue;
    const data: any = q.state.data;
    if (!data) continue;
    const list: NewsArticle[] | undefined = Array.isArray(data)
      ? data
      : Array.isArray(data?.news)
        ? data.news
        : undefined;
    if (!list) continue;
    const found = list.find(
      (a) => a && (a.id === slugOrId || a.slug === slugOrId)
    );
    if (found) return found;
  }
  return undefined;
}

interface LanguageContextValue {
  lang: SupportedLang;
  setLang: (lang: SupportedLang) => void;
  t: (key: string, vars?: Record<string, string>) => string;
  categoryLabel: (category: string) => string;
  dateLocale: Locale;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

function detectInitialLang(): SupportedLang {
  if (typeof window === "undefined") return "pt";
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === "pt" || saved === "en" || saved === "es") return saved;
  } catch {
    // ignore storage errors
  }
  return "pt";
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<SupportedLang>(detectInitialLang);

  const setLang = useCallback((next: SupportedLang) => {
    setLangState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang === "pt" ? "pt-BR" : lang;
  }, [lang]);

  const t = useCallback(
    (key: string, vars?: Record<string, string>) => {
      let msg = MESSAGES[lang]?.[key] ?? MESSAGES.pt[key] ?? key;
      if (vars) {
        for (const [k, v] of Object.entries(vars)) {
          msg = msg.replace(new RegExp(`\\{${k}\\}`, "g"), v);
        }
      }
      return msg;
    },
    [lang]
  );

  const categoryLabel = useCallback(
    (category: string) => CATEGORY_LABELS[lang]?.[category] ?? CATEGORY_LABELS.pt[category] ?? category,
    [lang]
  );

  return (
    <LanguageContext.Provider
      value={{
        lang,
        setLang,
        t,
        categoryLabel,
        dateLocale: DATE_LOCALES[lang],
      }}
    >
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    throw new Error("useLanguage must be used within LanguageProvider");
  }
  return ctx;
}
