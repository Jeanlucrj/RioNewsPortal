import type { NewsCategory } from "../../shared/schema.js";

type Row = {
  id: string;
  title: string;
  description?: string | null;
  source: string;
  publishedAt: Date | string;
  category: string;
  isManual: boolean;
};

const hour = 3600000;
const normalize = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const events = [
  ["ataque", /\b(?:ataques?|atacam?|atacou|atacaram|bombardeios?|bombardeiam?|bombardeou|invasao|invadiu|invadem?)\b/],
  ["terremoto", /\b(?:terremoto|sismo|tsunami)\b/],
  ["enchente", /\b(?:enchentes?|inundacoes|inundacao|enxurradas?)\b/],
  ["desabamento", /\b(?:desabamento|desabou|desaba|deslizamento)\b/],
  ["incendio", /\b(?:incendio|explosao|explosoes)\b/],
  ["queda", /\b(?:queda de (?:um )?aviao|aviao cai|aviao caiu|acidente aereo)\b/],
  ["golpe", /\b(?:golpe de estado|golpe militar)\b/],
] as const;
const speculation = /\b(possivel|possiveis|possibilidade|hipotese|risco de|pode|poderia|ameaca|teme|simulacao|boato|fake news|desmente|nega|aniversario|relembre|ha \d+ anos)\b|\?/;
const commentary = /^(analise|opiniao|editorial|entenda|como|por que)\b|\b(repudia\w*|condena\w*|critica\w*|reage\w*|reacao|reacoes|repercute\w*)\b/;
const place = /\b(?:em|na|no|nas|nos|contra|a|ao|atinge|atingiu|ataca|atacam|atacou|atacaram|bombardeia|invade|invadiu|sacode|abala)\s+([A-ZÀ-Ý][\p{L}-]+(?:\s+(?:(?:do|da|de|dos|das)\s+)?[A-ZÀ-Ý][\p{L}-]+){0,3})/gu;

function identify(title: string) {
  const text = normalize(title);
  const event = events.find(([, pattern]) => pattern.test(text));
  if (!event) return;
  const after = title.slice(text.search(event[1]));
  const locations = Array.from(after.replace(/\b(atinge|atingiu|abala|invade|ataca|atacam|atacaram) (?:o|a|os|as) /gi, "$1 ").matchAll(place), m => normalize(m[1]));
  const target = locations.find(s => !/^(eua|estados unidos|trump|onu|governo|presidente)$/.test(s)) ?? locations[0];
  if (!target) return;
  return { key: event[0] + ":" + target, target, pattern: event[1] };
}

function compareReports(a: Row, b: Row) {
  const direct = (r: Row) => Number(/\b(atacam|atacou|atacaram|bombardeiam|bombardeou|anuncia ataque|atinge|atingiu|caiu|desaba|confirma ataque)\b/.test(normalize(r.title)));
  return direct(b) - direct(a) || +new Date(b.publishedAt) - +new Date(a.publishedAt);
}

export function pickUrgent(rows: Row[], enabled: NewsCategory[], now = Date.now()) {
  const recent = rows.filter(r => r.isManual && now - new Date(r.publishedAt).getTime() <= 72 * hour);
  const groups = new Map<string, Map<string, Row>>();
  for (const r of rows) {
    const age = now - new Date(r.publishedAt).getTime();
    if (r.isManual || !(age >= 0 && age <= 12 * hour) || !r.source ||
        !["internacional", "cidade", "geral", "regiao-metropolitana"].includes(r.category) ||
        !enabled.includes(r.category as NewsCategory)) continue;
    const title = normalize(r.title);
    if (speculation.test(title) || commentary.test(title) || /\b(cibernetico|hacker|cardiaco|tubarao|pitbull)\b/.test(title)) continue;
    const event = identify(r.title);
    if (!event) continue;
    if (event.key.startsWith("ataque:") && !/\b(militar\w*|eua|tropas|missil|misseis|drone\w*|forcas armadas|terrorista\w*|guerra|aereo\w*|bombarde\w*|exercito|marinha|invasao)\b/.test(normalize(r.title + " " + (r.description || "")))) continue;
    if (recent.some(a => {
      const text = normalize(a.title + " " + (a.description || ""));
      return event.pattern.test(text) && text.includes(event.target);
    })) continue;
    const outlet = normalize(r.source.split(/\s+[-|–]\s+/)[0].trim());
    const group = groups.get(event.key) ?? new Map<string, Row>();
    const prior = group.get(outlet);
    if (!prior || compareReports(r, prior) < 0) group.set(outlet, r);
    groups.set(event.key, group);
  }
  const candidates = [...groups.values()].filter(g => g.size >= 2).map(g =>
    [...g.values()].sort(compareReports)
  );
  return candidates.sort((a,b) => b.length - a.length || +new Date(b[0].publishedAt) - +new Date(a[0].publishedAt))[0];
}
