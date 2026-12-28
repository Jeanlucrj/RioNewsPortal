import type { SupportedLang } from "./article-languages";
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

export const guideLabels = {
  pt: ["Atualizado", "Programação no Rio", "Confira horários e programação completa na Riotur", "Ver evento"],
  en: ["Updated", "Upcoming events", "Check times and the full schedule at Riotur", "View event"],
  es: ["Actualizado", "Agenda de eventos", "Consulta horarios y agenda completa en Riotur", "Ver evento"],
  it: ["Aggiornato", "Eventi a Rio", "Consulta gli orari e il programma completo su Riotur", "Vedi evento"],
  fr: ["Mis à jour", "Agenda des événements", "Consultez les horaires et le programme complet sur Riotur", "Voir l’événement"],
  ru: ["Обновлено", "Афиша Рио", "Расписание и полная программа на сайте Riotur", "Подробнее о событии"],
  zh: ["更新于", "里约活动日程", "在 Riotur 查看时间和完整日程", "查看活动"],
  hi: ["अपडेट किया गया", "रियो के कार्यक्रम", "समय और पूरा कार्यक्रम Riotur पर देखें", "कार्यक्रम देखें"],
} satisfies Record<SupportedLang, [updated: string, heading: string, schedule: string, details: string]>;

export function guideUpdated(lang: SupportedLang, relative: string) {
  const label = guideLabels[lang][0];
  return lang === "hi" ? relative + " " + label : label + " " + relative;
}
