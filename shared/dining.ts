export interface DiningVenue {
  id: string;
  slug: string;
  title: string;
  kind: "restaurant" | "bar";
  neighborhood: string;
  cuisines: string[];
  image?: string;
  description?: string;
  dailyPosition?: number;
  point?: [number, number];
}

export const diningUrl = "https://www.riotur.rio/onde-comer";
export const diningLink = (lang: string) => lang === "en" ? "https://www.riotur.rio/en/restaurants"
  : lang === "es" ? "https://www.riotur.rio/es/restaurantes" : diningUrl;

export const rioDay = (now = new Date()) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(now);
