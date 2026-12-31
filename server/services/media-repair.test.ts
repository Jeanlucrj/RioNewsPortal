import test from "node:test";
import assert from "node:assert/strict";
import { resolveDisplayedMedia } from "../../shared/schema.js";
import {
  isMediaUrlHealthy,
  orderVideoRetryQueue,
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
