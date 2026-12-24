import type { Event, NewsCategory } from "../../shared/schema.js";
import { randomUUID } from "crypto";
import { SymplaService } from "./sympla-service.js";
import { EventbriteService } from "./eventbrite-service.js";
import { BloggerEventsService } from "./blogger-events-service.js";
import { VejaRioEventsService } from "./vejario-events-service.js";
import { storage } from "../storage.js";

const symplaService = new SymplaService();
const eventbriteService = new EventbriteService();
const bloggerService = new BloggerEventsService();
const vejaRioEventsService = new VejaRioEventsService();

export class EventsService {
  async fetchEvents(category?: NewsCategory): Promise<Event[]> {
    return storage.getEvents(category);
  }

  async syncExternalEvents(): Promise<{ saved: number; errors: number }> {
    console.log("🔄 Inciando sincronização de eventos de múltiplas fontes...");

    const results = await Promise.allSettled([
      symplaService.fetchEvents(),
      eventbriteService.fetchEvents(),
      bloggerService.fetchEvents(),
      vejaRioEventsService.fetchEvents(),
    ]);

    let allEvents: Event[] = [];
    let errorCount = 0;

    results.forEach((result, index) => {
      const sourceNames = ['Sympla', 'Eventbrite', 'Blogger', 'Veja Rio Programe-se'];
      if (result.status === 'fulfilled') {
        allEvents = [...allEvents, ...result.value];
        console.log(`✅ ${sourceNames[index]}: Encontrados ${result.value.length} eventos.`);
      } else {
        errorCount++;
        console.error(`❌ Erro ao buscar eventos do ${sourceNames[index]}:`, result.reason);
      }
    });

    if (allEvents.length === 0) {
      console.warn("⚠️ Nenhum evento encontrado em nenhuma das fontes.");
      return { saved: 0, errors: errorCount };
    }

    // Filter out past events before saving; fall back to last 30 days if no future events are returned
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const futureEvents = allEvents.filter(e => new Date(e.date) >= today);

    const thirtyDaysAgo = new Date(today);
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    const eventsToSave = futureEvents.length > 0
      ? futureEvents
      : allEvents.filter(e => new Date(e.date) >= thirtyDaysAgo);

    console.log(`💾 Salvando ${eventsToSave.length} eventos no banco de dados...`);
    const savedCount = await storage.saveEvents(eventsToSave);

    // Cleanup very old events
    await storage.cleanupOldEvents(30);

    return { saved: savedCount, errors: errorCount };
  }
}

export const eventsService = new EventsService();
