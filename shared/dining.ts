export interface DiningVenue {
  slug: string;
  title: string;
  kind: "restaurant" | "bar";
  neighborhood: string;
  cuisines: string[];
  image?: string;
  point?: [number, number];
}

export const diningUrl = "https://www.riotur.rio/onde-comer";
