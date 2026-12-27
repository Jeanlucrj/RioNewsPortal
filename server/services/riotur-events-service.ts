import { z } from "zod";
import type { Event, NewsCategory } from "../../shared/schema.js";

const occurrenceSchema = z.object({
  startsAt: z.string(),
  endsAt: z.string(),
  allDay: z.boolean().nullish(),
});

const rioturEventSchema = z.object({
  id: z.string().nullish(),
  slug: z.string().regex(/^[a-z0-9-]+$/),
  title: z.string().trim().min(3).max(240),
  shortDescription: z.string().nullish(),
  category: z.object({ slug: z.string(), label: z.string().nullish() }),
  startsAt: z.string().nullish(),
  endsAt: z.string().nullish(),
  status: z.object({ code: z.string() }),
  entry: z
    .object({
      isFree: z.boolean().nullish(),
      ticketUrl: z.string().nullish(),
    })
    .nullish(),
  venue: z
    .object({
      title: z.string().nullish(),
      address: z.string().nullish(),
    })
    .nullish(),
  neighborhood: z
    .object({
      name: z.string().nullish(),
    })
    .nullish(),
  coverImage: z
    .object({
      src: z.string().nullish(),
    })
    .nullish(),
  occurrences: z.array(occurrenceSchema).nullish(),
});

type RioturRawEvent = z.infer<typeof rioturEventSchema>;

function mapCategory(slug: string, title: string): NewsCategory {
  if (slug === "festas") {
    const normTitle = title.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    if (/\b(natal|papai noel|shopping|arvore|infantil|crianca|parque|reveillon|carnaval|bloco)\b/.test(normTitle)) {
      return "shows";
    }
    return "vida-noturna";
  }
  switch (slug) {
    case "musica":
    case "mega-eventos":
      return "shows";
    case "esporte":
      return "esportes";
    case "gastronomia":
      return "gastronomia";
    case "cultura":
    default:
      return "cultura";
  }
}

function formatTimeBRT(iso: string): string | undefined {
  if (iso.endsWith("T03:00:00.000Z") || iso.endsWith("T00:00:00.000Z")) {
    return undefined;
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return undefined;
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

function getCurrentYearBRT(): number {
  const str = new Date().toLocaleDateString("en-CA", {
    timeZone: "America/Sao_Paulo",
  });
  return Number(str.slice(0, 4)) || new Date().getUTCFullYear();
}

function getTodayStartBRTMs(): number {
  const str = new Date().toLocaleDateString("en-CA", {
    timeZone: "America/Sao_Paulo",
  });
  return Date.parse(`${str}T00:00:00-03:00`);
}

async function fetchYear(year: number): Promise<RioturRawEvent[]> {
  const url = `https://www.riotur.rio/api/v1/agenda/calendario?year=${year}&locale=pt-BR`;
  const resp = await fetch(url, {
    signal: AbortSignal.timeout(12_000),
    headers: {
      "User-Agent": "OlaCarioca/1.0 (https://olacarioca.com.br)",
      Accept: "application/json",
    },
  });
  if (!resp.ok) {
    throw new Error(`Riotur HTTP ${resp.status} (year=${year})`);
  }
  const payload = (await resp.json()) as { data?: unknown };
  if (!Array.isArray(payload?.data)) {
    throw new Error(`Riotur payload inválido (year=${year})`);
  }
  const valid: RioturRawEvent[] = [];
  for (const item of payload.data) {
    const parsed = rioturEventSchema.safeParse(item);
    if (parsed.success) valid.push(parsed.data);
  }
  return valid;
}

export class RioturEventsService {
  async fetchEvents(limit = 60): Promise<Event[]> {
    const nowMs = Date.now();
    const todayStartMs = getTodayStartBRTMs();
    const year = getCurrentYearBRT();

    const [currRes, nextRes] = await Promise.allSettled([
      fetchYear(year),
      fetchYear(year + 1),
    ]);

    const raw: RioturRawEvent[] = [];
    if (currRes.status === "fulfilled") raw.push(...currRes.value);
    else console.warn(`⚠️  [Riotur] Ano ${year} falhou:`, currRes.reason?.message || currRes.reason);

    if (nextRes.status === "fulfilled") raw.push(...nextRes.value);
    else console.warn(`⚠️  [Riotur] Ano ${year + 1} falhou:`, nextRes.reason?.message || nextRes.reason);

    if (raw.length === 0) return [];

    // Deduplicate by slug, keeping the earliest active/upcoming occurrence
    const bySlug = new Map<string, Event>();

    for (const item of raw) {
      if (item.status.code !== "scheduled") continue;
      if (/cancelad[ao]|adiad[ao]/i.test(item.title)) continue;

      const occurrences = Array.isArray(item.occurrences) && item.occurrences.length > 0
        ? item.occurrences
        : item.startsAt && item.endsAt
          ? [{ startsAt: item.startsAt, endsAt: item.endsAt, allDay: true }]
          : [];

      const active = occurrences
        .map((occ) => ({
          occ,
          startMs: Date.parse(occ.startsAt),
          endMs: Date.parse(occ.endsAt),
        }))
        .filter((x) => Number.isFinite(x.startMs) && Number.isFinite(x.endMs) && x.endMs > nowMs)
        .sort((a, b) => a.startMs - b.startMs);

      if (active.length === 0) continue;

      const picked = active[0];
      // Clamp ongoing multi-week exhibitions to today so they stay visible at the top of the Agenda
      const displayDateMs = Math.max(picked.startMs, todayStartMs);
      const time = picked.occ.allDay ? undefined : formatTimeBRT(picked.occ.startsAt);

      const venueTitle = item.venue?.title?.trim() || "";
      const hoodName = item.neighborhood?.name?.trim() || "";
      const venue =
        venueTitle && hoodName && !venueTitle.toLowerCase().includes(hoodName.toLowerCase())
          ? `${venueTitle} · ${hoodName}`
          : venueTitle || hoodName || "Rio de Janeiro";

      const imageSrc = item.coverImage?.src?.trim();
      const imageUrl =
        imageSrc && imageSrc.startsWith("http") ? imageSrc : undefined;

      const ticketRaw = item.entry?.ticketUrl?.trim();
      const ticketUrl =
        ticketRaw && /^https?:\/\//i.test(ticketRaw)
          ? ticketRaw
          : `https://www.riotur.rio/eventos/${encodeURIComponent(item.slug)}`;

      const candidate: Event = {
        id: `riotur-${item.slug}`,
        title: item.title,
        description: (item.shortDescription || item.title).trim().slice(0, 320),
        imageUrl,
        category: mapCategory(item.category.slug, item.title),
        date: new Date(displayDateMs).toISOString(),
        time,
        venue,
        ticketUrl,
        price: item.entry?.isFree ? "Gratuito" : undefined,
      };

      const prev = bySlug.get(item.slug);
      if (!prev || Date.parse(candidate.date) < Date.parse(prev.date)) {
        bySlug.set(item.slug, candidate);
      }
    }

    return Array.from(bySlug.values())
      .sort((a, b) => Date.parse(a.date) - Date.parse(b.date) || a.title.localeCompare(b.title))
      .slice(0, limit);
  }
}
