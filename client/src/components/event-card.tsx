import { Calendar, MapPin, Ticket } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { Event } from "@shared/schema";
import { format } from "date-fns";
import { useLanguage } from "@/lib/i18n";

interface EventCardProps {
  event: Event;
}

const categoryColors: Record<string, string> = {
  cultura: "bg-cultura",
  esportes: "bg-esportes",
  shows: "bg-shows",
  gastronomia: "bg-gastronomia",
  "vida-noturna": "bg-vida-noturna",
  cidade: "bg-cidade",
  geral: "bg-primary",
};

export function EventCard({ event }: EventCardProps) {
  const { lang, t, categoryLabel, dateLocale } = useLanguage();
  const eventDate = new Date(event.date);
  const day = format(eventDate, "dd", { locale: dateLocale });
  const month = format(eventDate, "MMM", { locale: dateLocale }).toUpperCase();
  const year = format(eventDate, "yyyy", { locale: dateLocale });
  const fullDate = format(
    eventDate,
    lang === "en" ? "MMMM dd, yyyy" : "dd 'de' MMMM 'de' yyyy",
    { locale: dateLocale }
  );

  return (
    <Card
      className="overflow-hidden hover-elevate active-elevate-2 transition-all duration-200"
      data-testid={`card-event-${event.id}`}
    >
      <div className="flex gap-4 p-6">
        <div className="flex-shrink-0">
          <div className="w-20 h-20 bg-accent rounded-md flex flex-col items-center justify-center">
            <span className="text-2xl font-bold" data-testid={`text-event-day-${event.id}`}>
              {day}
            </span>
            <span className="text-xs text-muted-foreground font-medium" data-testid={`text-event-month-${event.id}`}>
              {month}
            </span>
            <span className="text-xs text-muted-foreground mt-0.5" data-testid={`text-event-year-${event.id}`}>
              {year}
            </span>
          </div>
        </div>

        {event.imageUrl && (
          <div className="w-24 h-24 flex-shrink-0 rounded-md overflow-hidden bg-muted">
            <img
              src={event.imageUrl}
              alt={event.title}
              loading="lazy"
              decoding="async"
              className="w-full h-full object-cover object-center"
              data-testid={`img-event-${event.id}`}
              onError={(e) => {
                e.currentTarget.style.display = "none";
              }}
            />
          </div>
        )}

        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <Badge
              className={`uppercase text-xs font-bold tracking-wide ${categoryColors[event.category] || "bg-primary"} text-white`}
              data-testid={`badge-event-category-${event.id}`}
            >
              {categoryLabel(event.category)}
            </Badge>
            {event.price === "Gratuito" && (
              <Badge
                variant="outline"
                className="text-xs font-semibold border-emerald-500/40 text-emerald-600 dark:text-emerald-400"
              >
                {lang === "en" ? "Free" : lang === "es" ? "Gratis" : "Gratuito"}
              </Badge>
            )}
          </div>
          <h3
            className="text-lg font-semibold mb-2 line-clamp-1"
            data-testid={`text-event-title-${event.id}`}
          >
            {event.title}
          </h3>
          <p
            className="text-sm text-muted-foreground mb-3 line-clamp-2"
            data-testid={`text-event-description-${event.id}`}
          >
            {event.description}
          </p>

          <div className="space-y-1 text-sm text-muted-foreground">
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4" />
              <span data-testid={`text-event-fulldate-${event.id}`}>
                {fullDate}
                {event.time && ` ${t("event.at")} ${event.time}`}
              </span>
            </div>
            {event.venue && (
              <div className="flex items-center gap-2">
                <MapPin className="h-4 w-4" />
                <span data-testid={`text-event-venue-${event.id}`}>{event.venue}</span>
              </div>
            )}
          </div>

          {event.ticketUrl && (
            <Button
              size="sm"
              variant="outline"
              className="mt-3"
              asChild
              data-testid={`button-tickets-${event.id}`}
            >
              <a href={event.ticketUrl} target="_blank" rel="noopener noreferrer">
                <Ticket className="h-4 w-4 mr-2" />
                {t("event.tickets")}
              </a>
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
}
