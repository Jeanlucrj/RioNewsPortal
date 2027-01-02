import "dotenv/config";
import { handleSchedule } from "@vercel/schedules";
import { ensureDiningPicks } from "../../server/services/dining-picks.js";
import { preparePhotoMotion } from "../../server/services/photo-motion.js";

/**
 * Separated hourly editorial extras schedule: Riotur dining picks & photo motion framing.
 */
export const POST = handleSchedule(async (metadata) => {
  const startedAt = Date.now();
  console.log(`⏰ [Schedule:${metadata.name}] exec=${metadata.executionId} at=${metadata.scheduledAt.toISOString()}`);

  const tDining = Date.now();
  let diningOk = true;
  await ensureDiningPicks().catch((err) => {
    diningOk = false;
    console.warn("⚠️  [Schedule:editorial-extras] Falha destaques Riotur:", err?.message || err);
  });
  const diningMs = Date.now() - tDining;

  const tMotion = Date.now();
  let motionCount = 0;
  try {
    const res = await preparePhotoMotion();
    motionCount = Array.isArray(res) ? res.filter(Boolean).length : 0;
  } catch (err: any) {
    console.warn("⚠️  [Schedule:editorial-extras] Falha movimento de fotos:", err?.message || err);
  }
  const motionMs = Date.now() - tMotion;

  console.log(
    `✅ [Schedule:editorial-extras] diningOk=${diningOk} diningMs=${diningMs} motionCount=${motionCount} motionMs=${motionMs} totalMs=${Date.now() - startedAt}`
  );
});
