import type { Event, NewsCategory } from "../../shared/schema.js";
import { RioturEventsService } from "./riotur-events-service.js";
import { storage } from "../storage.js";

const rioturEventsService = new RioturEventsService();

export class EventsService {
  async fetchEvents(category?: NewsCategory): Promise<Event[]> {
    return storage.getEvents(category);
  }

  async syncExternalEvents(): Promise<{ saved: number; errors: number }> {
    console.log("🔄 Iniciando sincronização da Agenda oficial da Riotur...");

    let rioturEvents: Event[] = [];
    let errorCount = 0;

    try {
      rioturEvents = await rioturEventsService.fetchEvents(60);
      console.log(`✅ Riotur: Encontrados ${rioturEvents.length} eventos oficiais.`);
    } catch (err) {
      errorCount++;
      console.error("❌ Erro ao buscar eventos da Riotur:", err);
    }

    if (rioturEvents.length === 0) {
      console.warn("⚠️ Nenhum evento retornado pela Riotur — mantendo agenda atual.");
      return { saved: 0, errors: errorCount };
    }

    // Replace stale non-Riotur auto-imported blog events once Riotur succeeds
    const removedOld = await storage.cleanupNonRioturAutoEvents();
    if (removedOld > 0) {
      console.log(`🗑️  Removidos ${removedOld} eventos antigos de outras fontes.`);
    }

    console.log(`💾 Salvando ${rioturEvents.length} eventos oficiais da Riotur...`);
    const savedCount = await storage.saveEvents(rioturEvents);

    // Cleanup past events older than 2 days
    await storage.cleanupOldEvents(2);

    return { saved: savedCount, errors: errorCount };
  }
}

export const eventsService = new EventsService();
