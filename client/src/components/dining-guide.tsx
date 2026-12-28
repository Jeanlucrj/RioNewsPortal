import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, Heart, List, Map, MapPin, Search, Utensils } from "lucide-react";
import { diningDay, diningLink, type DiningVenue } from "@shared/dining";
import { useLanguage, withLangParam, type SupportedLang } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { TiltCard3D } from "@/components/cinematic-ui";

const DiningMap = lazy(() => import("./dining-map"));
const copy = {
  pt: {
    title: "Onde comer e beber no Rio", news: "Ir para notícias", search: "Nome ou palavra-chave",
    area: "Bairro", cuisine: "Tipo de cozinha", all: "Todos", any: "Todas", searchBtn: "Buscar",
    results: "Locais encontrados", map: "Ver mapa", list: "Ver lista", mapped: "Locais com coordenadas",
    sort: "Mais relevantes", clear: "Limpar filtros", more: "Ver mais", saved: "Favoritos",
    restaurant: "Restaurante", error: "Guia indisponível no momento.", retry: "Tentar novamente",
  },
  en: {
    title: "Where to eat and drink in Rio", news: "Go to news", search: "Name or keyword",
    area: "Neighborhood", cuisine: "Cuisine", all: "All", any: "All", searchBtn: "Search",
    results: "Places found", map: "View map", list: "View list", mapped: "Places with coordinates",
    sort: "Most relevant", clear: "Clear filters", more: "Show more", saved: "Favorites",
    restaurant: "Restaurant", error: "Guide temporarily unavailable.", retry: "Try again",
  },
  es: {
    title: "Dónde comer y beber en Río", news: "Ir a noticias", search: "Nombre o palabra clave",
    area: "Barrio", cuisine: "Tipo de cocina", all: "Todos", any: "Todas", searchBtn: "Buscar",
    results: "Lugares encontrados", map: "Ver mapa", list: "Ver lista", mapped: "Lugares con coordenadas",
    sort: "Más relevantes", clear: "Borrar filtros", more: "Ver más", saved: "Favoritos",
    restaurant: "Restaurante", error: "Guía no disponible por el momento.", retry: "Reintentar",
  },
};

const savedKey = "oc-dining-favorites";
const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const field = "mt-1.5 block w-full min-w-0 h-11 bg-background border rounded-lg px-3 text-base font-normal";

function diningCopy(lang: string) {
  return (copy as Record<string, typeof copy.pt>)[lang] || copy.en;
}

function DiningCard({ venue, saved, toggle }: { venue: DiningVenue; saved: boolean; toggle: () => void }) {
  const { lang } = useLanguage();
  const [broken, setBroken] = useState(false);
  const kind = venue.kind === "bar" ? "Bar" : diningCopy(lang).restaurant;
  return (
    <article className="relative rounded-xl border bg-card overflow-hidden transition-colors hover:border-orange-500">
      <a className="group block h-full" href={diningLink(lang) + "/" + venue.slug} target="_blank" rel="noopener noreferrer">
        {venue.image && !broken && (
          <img loading="lazy" src={venue.image} onError={() => setBroken(true)} alt=""
            className="w-full aspect-[2/1] object-cover" />
        )}
        <div className="p-4">
          <div className="pr-10 text-xs font-bold uppercase tracking-wide text-orange-700 dark:text-orange-400">
            {[kind, ...venue.cuisines].join(" · ")}
          </div>
          <h3 className="mt-1 font-semibold text-lg leading-snug break-words">
            {venue.title} <ArrowUpRight className="inline size-4 text-muted-foreground group-hover:text-orange-500" />
          </h3>
          {venue.neighborhood && <p className="mt-2 text-sm text-muted-foreground">
            <MapPin className="inline size-4 mr-1" />{venue.neighborhood}
          </p>}
        </div>
      </a>
      <button className="absolute top-2 right-2 grid place-items-center size-10 rounded-full bg-background/95 shadow"
        aria-pressed={saved} aria-label={diningCopy(lang).saved + " · " + venue.title} onClick={toggle}>
        <Heart className={saved ? "size-5 text-rose-500 fill-current" : "size-5"} />
      </button>
    </article>
  );
}

export function DiningGuide() {
  const { lang } = useLanguage();
  return <Guide key={lang} lang={lang} />;
}

export function useDining(enabled: boolean) {
  const { lang } = useLanguage();
  const [day, setDay] = useState(() => diningDay());
  useEffect(() => {
    if (!enabled) return;
    setDay(diningDay());
    const timer = setInterval(() => setDay(diningDay()), 60000);
    return () => clearInterval(timer);
  }, [enabled]);
  return useQuery<DiningVenue[]>({
    enabled,
    queryKey: ["/api/riotur/dining", lang, day],
    queryFn: async () => {
      const res = await fetch(withLangParam("/api/riotur/dining?daily=1&day=" + day, lang));
      if (!res.ok) throw new Error("Riotur");
      return res.json();
    },
    staleTime: 900000,
    refetchInterval: 900000,
    retry: 1,
  });
}

export function DailyVenue({ venue }: { venue: DiningVenue }) {
  const { lang } = useLanguage();
  const [broken, setBroken] = useState(false);
  const label = ({
    pt: "Dica do dia",
    en: "Today's pick",
    es: "Recomendación del día",
    it: "Consiglio del giorno",
    fr: "Suggestion du jour",
    ru: "Выбор дня",
    zh: "今日推荐",
    hi: "आज की पसंद",
  } as Record<string, string>)[lang] || "Today's pick";
  const kind = venue.kind === "bar" ? "Bar" : diningCopy(lang).restaurant;
  return (
    <TiltCard3D className="h-full rounded-xl">
      <a
        href={diningLink(lang) + "/" + venue.slug}
        target="_blank"
        rel="noopener noreferrer"
        data-testid={"daily-venue-" + venue.id}
        className="block h-full rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <Card className="group cinematic-card h-full overflow-hidden hover-elevate active-elevate-2 border-border/75 hover:border-primary/40">
          <div className="relative overflow-hidden h-40 sm:h-48">
            {venue.image && !broken ? (
              <img
                className="w-full h-full object-cover transition-transform duration-700 ease-out will-change-transform group-hover:scale-[1.06]"
                loading="lazy"
                decoding="async"
                alt={venue.title}
                src={venue.image}
                onError={() => setBroken(true)}
              />
            ) : (
              <div className="relative flex flex-col justify-end overflow-hidden w-full h-full p-6 text-white bg-gradient-to-br from-orange-700 via-orange-800 to-stone-950">
                <Utensils className="absolute -right-3 -top-4 size-40 rotate-12 opacity-10" aria-hidden />
                <span className="flex gap-1 items-center text-xs tracking-widest uppercase"><MapPin className="size-4" />Rio de Janeiro</span>
                <span className="font-serif text-3xl font-bold mt-2">{venue.neighborhood || kind}</span>
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent opacity-90 group-hover:opacity-75 transition-opacity duration-500 pointer-events-none" />
          </div>
          <div className="p-4 sm:p-6">
            <span className="inline-flex rounded-md bg-orange-700 text-white text-xs font-bold uppercase tracking-wide px-3 py-1">{label} - Olá Carioca</span>
            <h3 className="mt-3 text-base sm:text-xl font-semibold leading-snug line-clamp-2 transition-colors duration-300 group-hover:text-primary">
              {venue.title} <ArrowUpRight className="inline size-4" />
            </h3>
            {venue.description && <p className="mt-2 line-clamp-2 text-muted-foreground text-sm">{venue.description}</p>}
            <p className="mt-4 text-sm text-muted-foreground">
              {[kind, ...venue.cuisines, venue.neighborhood].filter(Boolean).join(" · ")}
            </p>
          </div>
        </Card>
      </a>
    </TiltCard3D>
  );
}

function Guide({ lang }: { lang: SupportedLang }) {
  const t = diningCopy(lang);
  const { data, isError, refetch } = useQuery<DiningVenue[]>({
    queryKey: ["/api/admin/riotur/dining", lang],
    queryFn: async () => {
      const res = await fetch(withLangParam("/api/admin/riotur/dining", lang), { credentials: "include" });
      if (!res.ok) throw new Error("Riotur");
      return res.json();
    },
    gcTime: 0,
    staleTime: 900000,
  });
  const [q, setQ] = useState("");
  const [area, setArea] = useState("");
  const [cuisine, setCuisine] = useState("");
  const [sort, setSort] = useState("default");
  const [limit, setLimit] = useState(6);
  const [map, setMap] = useState(false);
  const [onlySaved, setOnlySaved] = useState(false);
  const [saved, setSaved] = useState<Set<string>>(() => {
    try { return new Set<string>(JSON.parse(localStorage.getItem(savedKey) || "[]")); }
    catch { return new Set<string>(); }
  });
  function toggle(slug: string) {
    const next = new Set(saved);
    if (next.has(slug)) next.delete(slug); else next.add(slug);
    setSaved(next);
    try { localStorage.setItem(savedKey, JSON.stringify([...next])); } catch { /* Session only */ }
  }
  const { areas, cuisines } = useMemo(() => {
    const unique = (items: string[]) => [...new Set(items.filter(Boolean))].sort((a,b) => a.localeCompare(b, lang));
    return { areas: unique(data?.map(v => v.neighborhood) || []), cuisines: unique(data?.flatMap(v => v.cuisines) || []) };
  }, [data, lang]);
  const matches = useMemo(() => {
    const terms = normalize(q).split(/\s+/);
    const items = (data || []).filter(v => {
      if ((onlySaved && !saved.has(v.slug)) || (area && area !== v.neighborhood) ||
        (cuisine && !v.cuisines.includes(cuisine))) return false;
      const text = normalize([v.title, v.neighborhood, v.kind === "bar" ? "bar" : t.restaurant, ...v.cuisines].join(" "));
      return terms.every(term => text.includes(term));
    });
    const score = (v: DiningVenue) => Number(normalize(v.title).startsWith(normalize(q))) * 4 +
      Number(!!v.image) * 2 + Number(!!v.cuisines.length);
    return items.sort((a,b) => (sort === "default" ? score(b) - score(a) : 0) ||
      a.title.localeCompare(b.title, lang) * (sort === "desc" ? -1 : 1));
  }, [data, lang, q, area, cuisine, sort, onlySaved, saved, t]);
  const mapped = matches.filter(v => v.point).length;
  const clear = () => { setQ(""); setArea(""); setCuisine(""); setOnlySaved(false); setLimit(6); };

  return (
    <section aria-label={t.title} className="mb-8 pb-8 border-b">
      <div className="flex flex-wrap justify-between items-center gap-3 mb-5">
        <h2 className="text-2xl sm:text-3xl font-bold font-serif">
          <Utensils className="inline size-6 text-orange-500 mr-2" />{t.title}
        </h2>
        <div className="flex items-center gap-4 text-sm">
          <a className="hover:underline" href={diningLink(lang)} target="_blank" rel="noopener noreferrer">
            Riotur <ArrowUpRight className="inline size-4" />
          </a>
        </div>
      </div>
      {isError ? <p>{t.error} <Button variant="outline" onClick={() => refetch()}>{t.retry}</Button></p>
        : !data ? <div className="animate-pulse h-32 bg-muted rounded-xl" aria-busy /> : <>
        <form className="grid grid-cols-2 lg:grid-cols-[1.5fr_1fr_1fr_auto] gap-3 items-end border rounded-xl bg-card p-4 text-sm font-medium"
          onSubmit={e => { e.preventDefault(); document.getElementById("dining-results")?.scrollIntoView({ block: "start" }); }}>
          <label className="min-w-0 col-span-full lg:col-span-1">{t.search}
            <input type="search" className={field} value={q} onChange={e => {setQ(e.target.value); setLimit(6);}} />
          </label>
          <label className="min-w-0">{t.area}
            <select className={field} value={area} onChange={e => {setArea(e.target.value); setLimit(6);}}>
              <option value="">{t.all}</option>{areas.map(a => <option key={a}>{a}</option>)}
            </select>
          </label>
          <label className="min-w-0">{t.cuisine}
            <select className={field} value={cuisine} onChange={e => {setCuisine(e.target.value); setLimit(6);}}>
              <option value="">{t.any}</option>{cuisines.map(c => <option key={c}>{c}</option>)}
            </select>
          </label>
          <Button type="submit" className="col-span-full lg:col-span-1 h-11 px-6"><Search />{t.searchBtn}</Button>
        </form>
        <div id="dining-results" className="flex flex-wrap items-center gap-2 my-4 scroll-mt-32">
          <span className="text-sm mr-auto" aria-live="polite">{t.results} · <b>{matches.length}</b></span>
          {(q || area || cuisine || onlySaved) && <Button size="sm" variant="ghost" onClick={clear}>{t.clear}</Button>}
          <Button variant={onlySaved ? "default" : "outline"} aria-pressed={onlySaved}
            onClick={() => {setOnlySaved(!onlySaved); setLimit(6);}}><Heart />{t.saved}</Button>
          <Button variant="outline" disabled={!map && !mapped} onClick={() => setMap(!map)}>
            {map ? <List /> : <Map />}{map ? t.list : t.map}
          </Button>
          <select className="border rounded-md h-9 px-2 bg-background text-sm" aria-label={t.sort}
            value={sort} onChange={e => {setSort(e.target.value); setLimit(6);}}>
            <option value="default">{t.sort}</option><option value="asc">A – Z</option><option value="desc">Z – A</option>
          </select>
        </div>
        {map && <div className="mb-5">
          <p className="mb-2 text-sm text-muted-foreground">{t.mapped} · {mapped} / {matches.length}</p>
          {mapped > 0 && <Suspense fallback={<div className="h-[380px] bg-muted animate-pulse" />}>
            <DiningMap places={matches} />
          </Suspense>}
        </div>}
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {matches.slice(0, limit).map(v => <DiningCard key={v.slug} venue={v} saved={saved.has(v.slug)} toggle={() => toggle(v.slug)} />)}
        </div>
        {limit < matches.length && <Button className="mt-4 flex mx-auto" variant="outline" onClick={() => setLimit(limit+6)}>{t.more}</Button>}
      </>}
    </section>
  );
}
