import "dotenv/config";
import { handleSchedule } from "@vercel/schedules";
import { repairPendingEditorialMedia } from "../../server/services/daily-editorial-runner.js";

/**
 * Dedicated schedule for 7-day automatic media health checks & retries.
 * Keeps small batches per run and saves each item immediately so it never hits
 * the 60s timeout or competes with editorial publishing.
 */
export const POST = handleSchedule(async (metadata) => {
  console.log(`⏰ [Schedule:${metadata.name}] exec=${metadata.executionId} at=${metadata.scheduledAt.toISOString()}`);
  const result = await repairPendingEditorialMedia(2, { maxVideoRetries: 2 });
  console.log(`🔄 [Schedule:media-repair] result=${JSON.stringify(result)}`);
});
