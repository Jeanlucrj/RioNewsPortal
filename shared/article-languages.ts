export type SupportedLang = "pt" | "en" | "es";
export const articleLocales = { pt: "pt-BR", en: "en", es: "es" } as const;
export const articleHref = (slug: string, lang: SupportedLang) =>
  "/noticia/" + encodeURIComponent(slug) + (lang === "pt" ? "" : "?lang=" + lang);

export const CATEGORY_LABELS: Record<SupportedLang, Record<string, string>> = {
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
