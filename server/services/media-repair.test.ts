import test from "node:test";
import assert from "node:assert/strict";
import { resolveDisplayedMedia } from "../../shared/schema.js";
import {
  applyVideoRepairDecision,
  buildPreAttemptMatchReason,
  canAssignVideoUnderQuota,
  isMediaUrlHealthy,
  isVideoQueueEligible,
  mapWithConcurrency,
  orderPhotoRetryQueue,
  orderVideoRetryQueue,
  prioritizeVideoQueue,
  stampVideoAttempt,
} from "./daily-editorial-runner.js";

test("crédito exibido é sempre o da imagem exibida, inclusive nos guias", () => {
  const articleCredit = {
    author: "Tomaz Silva",
    source: "Agência Brasil" as const,
    isArchive: true,
    creditLine: "Foto de arquivo · Tomaz Silva/Agência Brasil",
  };
  const posterCredit = {
    author: "João Pexels",
    source: "Pexels" as const,
    isArchive: true,
    creditLine: "Foto de arquivo · João Pexels/Pexels",
  };

  // Guia com poster SEM posterCredit -> NÃO pode mostrar crédito errado da image_url:
  // deve cair para image_url + photoCredit correspondente
  const mismatch = resolveDisplayedMedia({
    imageUrl: "https://imagens.ebc.com.br/carnaval.jpg",
    photoCredit: articleCredit,
    guideUpdate: {
      checked: "2026-12-28",
      entries: [],
      poster: "https://images.pexels.com/videos/30007934/pexels-photo-30007934.jpeg",
    },
  });
  assert.equal(mismatch.imageUrl, "https://imagens.ebc.com.br/carnaval.jpg");
  assert.equal(mismatch.photoCredit?.author, "Tomaz Silva");

  // Guia com poster COM posterCredit -> exibe poster + posterCredit correspondentes
  const matched = resolveDisplayedMedia({
    imageUrl: "https://imagens.ebc.com.br/carnaval.jpg",
    photoCredit: articleCredit,
    guideUpdate: {
      checked: "2026-12-28",
      entries: [],
      poster: "https://images.pexels.com/videos/999/pexels-photo-999.jpeg",
      posterCredit,
    },
  });
  assert.equal(matched.imageUrl, "https://images.pexels.com/videos/999/pexels-photo-999.jpeg");
  assert.equal(matched.photoCredit?.author, "João Pexels");

  // Matéria comum -> imageUrl + photoCredit
  const normal = resolveDisplayedMedia({
    imageUrl: "https://imagens.ebc.com.br/normal.jpg",
    photoCredit: articleCredit,
    guideUpdate: null,
  });
  assert.equal(normal.imageUrl, "https://imagens.ebc.com.br/normal.jpg");
  assert.equal(normal.photoCredit?.author, "Tomaz Silva");
});

test("foto ou vídeo quebrado é detectado automaticamente", async () => {
  const okImg: typeof fetch = async () =>
    new Response(null, { status: 200, headers: { "content-type": "image/jpeg" } });
  const okVid: typeof fetch = async () =>
    new Response(null, { status: 206, headers: { "content-type": "video/mp4" } });
  const notFound: typeof fetch = async () =>
    new Response(null, { status: 404, headers: { "content-type": "text/html" } });
  const htmlInsteadOfImg: typeof fetch = async () =>
    new Response(null, { status: 200, headers: { "content-type": "text/html" } });

  assert.equal(await isMediaUrlHealthy("https://imagens.ebc.com.br/ok.jpg", "image", okImg), true);
  assert.equal(await isMediaUrlHealthy("https://videos.pexels.com/ok.mp4", "video", okVid), true);
  assert.equal(await isMediaUrlHealthy("https://imagens.ebc.com.br/404.jpg", "image", notFound), false);
  assert.equal(await isMediaUrlHealthy("https://imagens.ebc.com.br/page", "image", htmlInsteadOfImg), false);
  assert.equal(await isMediaUrlHealthy("https://pixabay.com/get/expiring.jpg", "image", okImg), false);
  assert.equal(await isMediaUrlHealthy("https://videos.pexels.com/404.mp4", "video", notFound), false);
});

test("com 3 vídeos pendentes, todos os 3 são ordenados e tentados (nunca só o primeiro)", () => {
  const t1 = "2026-12-30T10:00:00.000Z";
  const t2 = "2026-12-31T08:00:00.000Z";
  const pending = [
    { articleId: "a-recent", matchReason: `[foto-temporaria] [tentativa=${t2}]` },
    { articleId: "b-never", matchReason: "[foto-temporaria] Sem vídeo aprovado" },
    { articleId: "c-older", matchReason: `[foto-temporaria] [tentativa=${t1}]` },
  ];

  const ordered = orderVideoRetryQueue(pending);
  assert.deepEqual(
    ordered.map((x) => x.articleId),
    ["b-never", "c-older", "a-recent"]
  );

  // After trying b-never, stamping moves it to the back so every video rotates cleanly
  const stamped = stampVideoAttempt(pending[1].matchReason, "2026-12-31T12:00:00.000Z");
  const nextRound = orderVideoRetryQueue([
    pending[0],
    { articleId: "b-never", matchReason: stamped },
    pending[2],
  ]);
  assert.deepEqual(
    nextRound.map((x) => x.articleId),
    ["c-older", "a-recent", "b-never"]
  );
});

test("vídeo quebrado com substituto aprovado é salvo e sem substituto vai para [foto-temporaria] com backup", async () => {
  let saved: any = null;
  const outcomeReplaced = await applyVideoRepairDecision({
    articleId: "art-1",
    previousVideoUrl: "https://videos.pexels.com/broken-old.mp4",
    previousMatchReason: "old reason",
    replacement: {
      videoUrl: "https://videos.pexels.com/new-ok.mp4",
      posterUrl: "https://images.pexels.com/new-ok.jpg",
      provider: "pexels",
      query: "soccer ball grass",
      description: "soccer ball on green pitch",
      matchReason: "[visão Groq nota 9/10, 3q: Bola de futebol no gramado]",
    },
    persist: async (upd) => { saved = upd; },
  });
  assert.equal(outcomeReplaced, "replaced");
  assert.equal(saved.videoUrl, "https://videos.pexels.com/new-ok.mp4");
  assert.equal(saved.backupVideoUrl, "https://videos.pexels.com/broken-old.mp4");

  let cleared: any = null;
  const outcomeCleared = await applyVideoRepairDecision({
    articleId: "art-2",
    previousVideoUrl: "https://videos.pexels.com/broken-404.mp4",
    previousMatchReason: "old",
    replacement: null,
    attemptIso: "2026-12-31T19:00:00.000Z",
    persist: async (upd) => { cleared = upd; },
  });
  assert.equal(outcomeCleared, "cleared_to_temp");
  assert.equal(cleared.videoUrl, null);
  assert.ok(cleared.matchReason.includes("[foto-temporaria]"));
  assert.ok(cleared.matchReason.includes("[backup-video=https://videos.pexels.com/broken-404.mp4]"));
  assert.ok(cleared.matchReason.includes("[tentativa=2026-12-31T19:00:00.000Z]"));

  // Photo retry queue orders oldest-attempt-first (never-attempted first)
  const photoQueue = orderPhotoRetryQueue([
    { id: "p-recent", photoCredit: { lastAttemptAt: "2026-12-31T10:00:00.000Z" } },
    { id: "p-never", photoCredit: null },
    { id: "p-old", photoCredit: { lastAttemptAt: "2026-12-29T10:00:00.000Z" } },
  ]);
  assert.deepEqual(photoQueue.map((p) => p.id), ["p-never", "p-old", "p-recent"]);
});

test("matérias inventadas: falha temporária entra na fila, prioridade correta e limite diário respeitado", () => {
  // 1) Falha temporária (sem registro em editorial_videos) entra na fila automaticamente
  assert.equal(isVideoQueueEligible({ guideUpdate: null }, null, false), true);
  // Recusa antiga também entra na fila
  assert.equal(
    isVideoQueueEligible({ guideUpdate: null }, { videoUrl: null, matchReason: "Sem vídeo exclusivo compatível" }, false),
    true
  );
  // Guia com vídeo próprio fica fora da fila
  assert.equal(
    isVideoQueueEligible({ guideUpdate: { videoUrl: "https://videos.pexels.com/guia.mp4" } }, null, false),
    false
  );
  // Prioridade: 1º quebrado, 2º matéria nova/sem registro, 3º tentativa mais antiga
  const prioritized = prioritizeVideoQueue([
    { articleId: "retry-recent", isBroken: false, hasRow: true, matchReason: "[foto-temporaria] [tentativa=2026-12-31T12:00:00Z]" },
    { articleId: "new-no-row", isBroken: false, hasRow: false, publishedAt: "2026-12-31T15:00:00Z" },
    { articleId: "retry-old", isBroken: false, hasRow: true, matchReason: "[foto-temporaria] [tentativa=2026-12-30T10:00:00Z]" },
    { articleId: "broken-vid", isBroken: true, hasRow: true, matchReason: "ok" },
  ]);
  assert.deepEqual(
    prioritized.map((p) => p.articleId),
    ["broken-vid", "new-no-row", "retry-old", "retry-recent"]
  );
  // Limite diário respeitado para matéria nova, mas troca de vídeo quebrado não conta no limite
  assert.equal(canAssignVideoUnderQuota(2, 2, false), false);
  assert.equal(canAssignVideoUnderQuota(1, 2, false), true);
  assert.equal(canAssignVideoUnderQuota(2, 2, true), true);
});

test("rotina cortada no meio não repete a mesma matéria na rodada seguinte e respeita concorrência máxima", async () => {
  // Simula matéria A (sem registro) sendo pré-marcada antes da busca e a rotina sendo cortada
  const preReasonA = buildPreAttemptMatchReason(null, "2026-12-31T20:00:00.000Z");
  assert.ok(preReasonA.includes("[foto-temporaria]"));
  assert.ok(preReasonA.includes("[tentativa=2026-12-31T20:00:00.000Z]"));

  // Na rodada seguinte, matéria B (sem tentativa) e matéria C (tentativa mais antiga) vêm ANTES de A!
  const nextRound = prioritizeVideoQueue([
    { articleId: "art-a", isBroken: false, hasRow: true, matchReason: preReasonA },
    { articleId: "art-c", isBroken: false, hasRow: true, matchReason: "[foto-temporaria] [tentativa=2026-12-30T08:00:00.000Z]" },
    { articleId: "art-b", isBroken: false, hasRow: false, publishedAt: "2026-12-31T19:00:00.000Z" },
  ]);
  assert.deepEqual(
    nextRound.map((x) => x.articleId),
    ["art-b", "art-c", "art-a"]
  );

  // Checagem paralela nunca ultrapassa 8 simultâneos
  let active = 0;
  let peak = 0;
  const out = await mapWithConcurrency(Array.from({ length: 20 }, (_, i) => i), 8, async (n) => {
    active++;
    peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, 5));
    active--;
    return n * 2;
  });
  assert.ok(peak <= 8);
  assert.equal(out.length, 20);
  assert.equal(out[19], 38);
});
