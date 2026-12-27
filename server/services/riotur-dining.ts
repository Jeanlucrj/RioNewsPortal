import { z } from "zod";
import type { DiningVenue } from "../../shared/dining.js";

const venue = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/),
  title: z.string().trim().min(1),
  kind: z.enum(["restaurant", "bar"]),
  neighborhood: z.object({ name: z.string() }).nullish(),
  cuisines: z.array(z.object({ label: z.string() })).nullish(),
  coverImage: z.object({ src: z.string().nullish() }).nullish(),
  location: z.object({ lat: z.number(), lng: z.number() }).nullish(),
});

async function fetchKind(kind: DiningVenue["kind"], lang: string): Promise<DiningVenue[]> {
  const params = new URLSearchParams({ kind, locale: lang === "pt" ? "pt-BR" : lang });
  const response = await fetch("https://www.riotur.rio/api/v1/venues?" + params, {
    headers: { Accept: "application/json", "User-Agent": "OlaCarioca/1.0 (https://olacarioca.com.br)" },
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error("Riotur HTTP " + response.status);
  const { data } = z.object({ data: z.array(z.unknown()) }).parse(await response.json());
  const places: DiningVenue[] = [];
  for (const item of data) {
    const result = venue.safeParse(item);
    if (!result.success || result.data.kind !== kind) continue;
    const v = result.data;
    const image = v.coverImage?.src;
    const p = v.location;
    places.push({
      slug: v.slug, kind, title: v.title, neighborhood: v.neighborhood?.name || "",
      cuisines: v.cuisines?.map(c => c.label).filter(Boolean) || [],
      image: image?.startsWith("https://media.riotur.rio/") ? image : undefined,
      point: p && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180 && (p.lat || p.lng)
        ? [p.lat, p.lng] : undefined,
    });
  }
  if (!places.length) throw new Error("Catálogo vazio da Riotur");
  return places;
}

// A consulta por grupo é limitada a 500 locais. Consulte cada tipo separadamente.
export async function getDining(lang: string) {
  const groups = await Promise.all([fetchKind("restaurant", lang), fetchKind("bar", lang)]);
  return Array.from(new Map(groups.flat().map(v => [v.slug, v])).values());
}
