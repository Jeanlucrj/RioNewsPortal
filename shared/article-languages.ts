export type SupportedLang = "pt" | "en" | "es" | "it" | "fr" | "ru" | "zh" | "hi";

export const ALL_LANGS: readonly SupportedLang[] = [
  "pt",
  "en",
  "es",
  "it",
  "fr",
  "ru",
  "zh",
  "hi",
] as const;

export const NON_DEFAULT_LANGS: readonly Exclude<SupportedLang, "pt">[] = [
  "en",
  "es",
  "it",
  "fr",
  "ru",
  "zh",
  "hi",
] as const;

export const articleLocales: Record<SupportedLang, string> = {
  pt: "pt-BR",
  en: "en",
  es: "es",
  it: "it",
  fr: "fr",
  ru: "ru",
  zh: "zh-CN",
  hi: "hi",
};

export const LANG_OG_LOCALES: Record<SupportedLang, string> = {
  pt: "pt_BR",
  en: "en_US",
  es: "es_ES",
  it: "it_IT",
  fr: "fr_FR",
  ru: "ru_RU",
  zh: "zh_CN",
  hi: "hi_IN",
};

export const LANG_META: Record<
  SupportedLang,
  { code: SupportedLang; short: string; nativeName: string; numberLocale: string }
> = {
  pt: { code: "pt", short: "PT", nativeName: "Português", numberLocale: "pt-BR" },
  en: { code: "en", short: "EN", nativeName: "English", numberLocale: "en-US" },
  es: { code: "es", short: "ES", nativeName: "Español", numberLocale: "es-ES" },
  it: { code: "it", short: "IT", nativeName: "Italiano", numberLocale: "it-IT" },
  fr: { code: "fr", short: "FR", nativeName: "Français", numberLocale: "fr-FR" },
  ru: { code: "ru", short: "RU", nativeName: "Русский", numberLocale: "ru-RU" },
  zh: { code: "zh", short: "ZH", nativeName: "中文", numberLocale: "zh-CN" },
  hi: { code: "hi", short: "HI", nativeName: "हिन्दी", numberLocale: "hi-IN" },
};

export function isSupportedLang(value: unknown): value is SupportedLang {
  return typeof value === "string" && (ALL_LANGS as readonly string[]).includes(value);
}

const COUNTRY_TO_LANG: Record<string, SupportedLang> = {
  // Portuguese
  BR: "pt", PT: "pt", AO: "pt", MZ: "pt", CV: "pt", GW: "pt", ST: "pt", TL: "pt",
  // English
  US: "en", GB: "en", CA: "en", AU: "en", NZ: "en", IE: "en", ZA: "en", JM: "en",
  // Spanish
  ES: "es", AR: "es", UY: "es", PY: "es", CL: "es", BO: "es", PE: "es", EC: "es",
  CO: "es", VE: "es", MX: "es", CR: "es", PA: "es", GT: "es", HN: "es", SV: "es",
  NI: "es", DO: "es", CU: "es", PR: "es",
  // Italian
  IT: "it", SM: "it", VA: "it",
  // French
  FR: "fr", MC: "fr", BE: "fr", LU: "fr", SN: "fr", CI: "fr", CM: "fr",
  // Russian
  RU: "ru", BY: "ru", KZ: "ru", KG: "ru",
  // Mandarin Chinese
  CN: "zh", TW: "zh", HK: "zh", MO: "zh", SG: "zh",
  // Hindi
  IN: "hi",
};

export function detectLangFromCountry(countryCode?: string | null): SupportedLang | null {
  if (!countryCode) return null;
  const cc = countryCode.trim().toUpperCase();
  return COUNTRY_TO_LANG[cc] || null;
}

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
  it: {
    cidade: "Città",
    cultura: "Cultura",
    esportes: "Sport",
    shows: "Concerti",
    "vida-noturna": "Vita Notturna",
    gastronomia: "Gastronomia",
    "regiao-metropolitana": "Area Metropolitana",
    internacional: "Mondo",
    geral: "Generale",
  },
  fr: {
    cidade: "Ville",
    cultura: "Culture",
    esportes: "Sports",
    shows: "Concerts",
    "vida-noturna": "Vie Nocturne",
    gastronomia: "Gastronomie",
    "regiao-metropolitana": "Métropole",
    internacional: "Monde",
    geral: "Général",
  },
  ru: {
    cidade: "Город",
    cultura: "Культура",
    esportes: "Спорт",
    shows: "Концерты",
    "vida-noturna": "Ночная жизнь",
    gastronomia: "Еда",
    "regiao-metropolitana": "Агломерация",
    internacional: "Мир",
    geral: "Главное",
  },
  zh: {
    cidade: "城市",
    cultura: "文化",
    esportes: "体育",
    shows: "演出",
    "vida-noturna": "夜生活",
    gastronomia: "美食",
    "regiao-metropolitana": "大都市区",
    internacional: "国际",
    geral: "综合",
  },
  hi: {
    cidade: "शहर",
    cultura: "संस्कृति",
    esportes: "खेल",
    shows: "कॉन्सर्ट",
    "vida-noturna": "नाइटलाइफ़",
    gastronomia: "खान-पान",
    "regiao-metropolitana": "मेट्रो क्षेत्र",
    internacional: "विश्व",
    geral: "सामान्य",
  },
};
