import type { GuideEntry, GuideUpdate } from "./schema";

export function currentEntries(update?: GuideUpdate, now = Date.now()) {
  return update?.entries.filter(item => Date.parse(item.end) > now) ?? [];
}

export function guideDate(entry: GuideEntry, lang = "pt") {
  const fmt = new Intl.DateTimeFormat(lang === "pt" ? "pt-BR" : lang, {
    timeZone: "America/Sao_Paulo", day: "numeric", month: "short", year: "numeric",
  });
  const first = fmt.format(new Date(entry.start)), last = fmt.format(new Date(entry.end));
  return first === last ? first : first + " – " + last;
}

export function guideLink(item: GuideEntry) {
  return "https://www.riotur.rio/eventos/" + encodeURIComponent(item.slug);
}
