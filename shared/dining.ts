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
export const diningLink = (lang: string) =>
  lang === "pt"
    ? diningUrl
    : lang === "es"
      ? "https://www.riotur.rio/es/restaurantes"
      : "https://www.riotur.rio/en/restaurants";

export const DINING_ROLLOVER_HOUR = 7;

export const rioDay = (now = new Date()) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(now);

// Daily dining picks roll over at 07:00 America/Sao_Paulo instead of midnight.
export const diningDay = (now = new Date()) =>
  rioDay(new Date(now.getTime() - DINING_ROLLOVER_HOUR * 60 * 60 * 1000));
