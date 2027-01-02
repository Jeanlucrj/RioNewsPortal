import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  buildLicensedPhotoQueries,
  buildPlaceFallbackQueries,
  canPublishPhotoWithCredit,
  formatPhotoCredit,
  isForbiddenPhotoSource,
  USER_AGENT,
  validateAgenciaBrasilCredit,
  validateWikimediaLicense,
} from "./licensed-photo-sources.js";
import { compatibleClip, hasForeignPlace } from "./editorial-media.js";
import { hasRealCoverPhoto, selectHeroPool } from "../../shared/editorial-hero.js";
import { isSameFactAsRecentRedacao } from "./daily-editorial-runner.js";
import { PhotoCreditCaption } from "../../client/src/components/photo-credit.js";

test("foto com direitos reservados ou divulgação é recusada", () => {
  assert.equal(isForbiddenPhotoSource("Foto: Direitos Reservados/Agência Brasil"), true);
  assert.equal(isForbiddenPhotoSource("Divulgação/Flamengo"), true);
  assert.equal(isForbiddenPhotoSource("Foto: CBF/Divulgação"), true);
  assert.equal(isForbiddenPhotoSource("Riotur / Prefeitura"), true);
  assert.equal(isForbiddenPhotoSource("ge.globo.com"), true);

  assert.equal(validateAgenciaBrasilCredit("Direitos reservados/Agência Brasil").ok, false);
  assert.equal(validateAgenciaBrasilCredit("Divulgação/Agência Brasil").ok, false);
  assert.equal(validateAgenciaBrasilCredit("Marcelo Camargo/Agência Brasil", "Foto de divulgação do clube").ok, false);
  assert.equal(validateAgenciaBrasilCredit("Foto: Agência Brasil").ok, false);

  const ok = validateAgenciaBrasilCredit("Valter Campanato/Agência Brasil", "Vista do Estádio do Maracanã");
  assert.equal(ok.ok, true);
  assert.equal(ok.author, "Valter Campanato");
});

test("Wikimedia Commons aceita só domínio público, CC0, CC BY e CC BY-SA com autor e licença", () => {
  assert.equal(validateWikimediaLicense("CC BY-NC 4.0", "https://creativecommons.org/licenses/by-nc/4.0/", "João Silva").ok, false);
  assert.equal(validateWikimediaLicense("CC BY-ND 4.0", "https://creativecommons.org/licenses/by-nd/4.0/", "João Silva").ok, false);
  assert.equal(validateWikimediaLicense("CC BY-SA 4.0", "https://creativecommons.org/licenses/by-sa/4.0/", "").ok, false);
  assert.equal(validateWikimediaLicense("", "", "João Silva").ok, false);

  assert.equal(validateWikimediaLicense("Public domain", "", "Acervo Nacional").ok, true);
  assert.equal(validateWikimediaLicense("CC0", "", "Fotógrafo Livre").ok, true);
  assert.equal(validateWikimediaLicense("CC BY 2.0", "https://creativecommons.org/licenses/by/2.0/", "Maria Souza").ok, true);
  assert.equal(validateWikimediaLicense("CC BY-SA 4.0", "https://creativecommons.org/licenses/by-sa/4.0/", "Pedro Alves").ok, true);
});

test("foto sem crédito ou com link pixabay.com/get não é publicada", () => {
  assert.equal(
    canPublishPhotoWithCredit("https://imagens.ebc.com.br/abc/foto.jpg", null),
    false
  );
  assert.equal(
    canPublishPhotoWithCredit("https://images.pexels.com/photos/123/pexels-photo-123.jpeg", {
      author: "",
      source: "Pexels",
      creditLine: "Foto: /Pexels",
    }),
    false
  );
  assert.equal(
    canPublishPhotoWithCredit("https://pixabay.com/get/expiring123.jpg", {
      author: "Alguém",
      source: "Pexels",
      creditLine: "Foto: Alguém/Pexels",
    }),
    false
  );
  // Neutral brand art is always allowed so publishing never stops
  assert.equal(
    canPublishPhotoWithCredit("https://olacarioca.com.br/og-default.png", null),
    true
  );
  // Valid Agência Brasil photo is allowed
  assert.equal(
    canPublishPhotoWithCredit("https://imagens.ebc.com.br/abc/foto.jpg", {
      author: "Tânia Rêgo",
      source: "Agência Brasil",
      isArchive: true,
      creditLine: formatPhotoCredit({ author: "Tânia Rêgo", source: "Agência Brasil", isArchive: true }),
    }),
    true
  );
});

test("crédito é renderizado abaixo da foto no computador e no celular (com link da licença Wikimedia)", () => {
  const html = renderToStaticMarkup(
    React.createElement(PhotoCreditCaption, {
      credit: {
        author: "Chensiyuan",
        source: "Wikimedia Commons",
        license: "CC BY-SA 4.0",
        licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
        sourceUrl: "https://commons.wikimedia.org/wiki/File:Maracana.jpg",
        isArchive: true,
        creditLine: "Foto de arquivo · Chensiyuan/Wikimedia Commons (CC BY-SA 4.0)",
      },
    })
  );
  assert.ok(html.includes("Foto de arquivo"));
  assert.ok(html.includes("Chensiyuan/Wikimedia Commons"));
  assert.ok(html.includes("CC BY-SA 4.0"));
  assert.ok(html.includes("https://creativecommons.org/licenses/by-sa/4.0/"));
  // Responsive visibility: NEVER hidden on mobile or desktop
  assert.ok(!/\bhidden\b/.test(html));
  assert.ok(html.includes("text-[11px]") && html.includes("sm:text-xs"));
});

test("matéria com og-default ou sem foto fica fora do destaque e volta ao ganhar foto", () => {
  const withoutPhoto = {
    id: "a1",
    title: "Fila de turistas em Ipanema",
    imageUrl: "https://olacarioca.com.br/og-default.png",
  };
  const emptyPhoto = { id: "a2", title: "Outra matéria", imageUrl: "" };
  const ok1 = { id: "a3", title: "Rio retorna ao Calor 3", imageUrl: "https://imagens.ebc.com.br/1.jpg" };
  const ok2 = { id: "a4", title: "Carnaval 2027 abre venda de camarotes", imageUrl: "https://imagens.ebc.com.br/2.jpg" };

  assert.equal(hasRealCoverPhoto(withoutPhoto), false);
  assert.equal(hasRealCoverPhoto(emptyPhoto), false);
  assert.equal(hasRealCoverPhoto(ok1), true);

  const poolBefore = selectHeroPool([withoutPhoto, emptyPhoto, ok1, ok2], 5);
  assert.deepEqual(poolBefore.map((x) => x.id), ["a3", "a4"]);

  const restored = { ...withoutPhoto, imageUrl: "https://upload.wikimedia.org/ipanema.jpg" };
  const poolAfter = selectHeroPool([restored, ok1, ok2], 5);
  assert.deepEqual(poolAfter.map((x) => x.id), ["a1", "a3", "a4"]);
});

test("destaque da home permite no máximo 1 matéria por assunto", () => {
  const iran1 = { id: "i1", title: "EUA e Israel atacam Irã e Teerã responde com mísseis", imageUrl: "https://images.pexels.com/1.jpg" };
  const iran2 = { id: "i2", title: "EUA e Israel bombardeiam Irã; Irã lança mísseis contra bases", imageUrl: "https://images.pexels.com/2.jpg" };
  const city = { id: "c1", title: "Rio retorna ao Calor 3 nesta sexta", imageUrl: "https://imagens.ebc.com.br/3.jpg" };
  const pool = selectHeroPool([iran1, iran2, city], 5);
  assert.deepEqual(pool.map((x) => x.id), ["i1", "c1"]);
});

test("Stockport/England, Syria e Serbia são recusadas para matérias sem esses lugares", () => {
  assert.equal(
    compatibleClip(
      "Morre Cesar Augusto Barbiero, secretário de Fazenda de Niterói",
      "Historic town hall building",
      "https://www.pexels.com/photo/majestic-stockport-town-hall-in-england-31283302/"
    ),
    false
  );
  assert.equal(
    hasForeignPlace(
      "EUA e Israel atacam Irã",
      "war ruins",
      "https://www.pexels.com/photo/desolate-war-torn-ruins-in-damascus-syria-36798300/"
    ),
    true
  );
  assert.equal(
    hasForeignPlace(
      "EUA e Israel atacam Irã",
      "missiles exhibit",
      "https://www.pexels.com/photo/military-missiles-at-belgrade-fortress-exhibit-39497100/"
    ),
    true
  );
  assert.equal(
    hasForeignPlace(
      "Reino Unido anuncia nova regra de visto",
      "town hall in england",
      "https://www.pexels.com/photo/london-england-123/"
    ),
    false // mentioned in topic
  );
});

test("fallback de busca usa bairro/cidade citada e nunca 'newspaper journalism desk' nem 5 primeiras palavras", () => {
  const ipanema = buildPlaceFallbackQueries({
    title: "Fila de turistas estrangeiros toma calçada de Ipanema em loja de chinelos",
    description: "Movimento intenso na Rua Garcia d'Ávila.",
  });
  assert.equal(ipanema.placeLabel, "Ipanema");
  assert.ok(ipanema.pt.some((q) => /Ipanema/i.test(q)));

  const generic = buildLicensedPhotoQueries({
    title: "Situação inusitada surpreende moradores nesta tarde",
    description: "Relato local sem tema prévio.",
  });
  assert.ok(!generic.en.some((q) => /newspaper|journalism desk/i.test(q)));
  assert.ok(!generic.pt.some((q) => q === "Situação inusitada surpreende moradores nesta"));
});

test("assunto repetido na Redação é barrado e fato novo relevante é liberado", async () => {
  const recent = [
    {
      id: "r1",
      title: "EUA e Israel atacam Irã e Teerã responde com mísseis",
      description: "Ataques aéreos registrados pela manhã.",
      source: "Olá Carioca",
      publishedAt: new Date().toISOString(),
    },
  ];
  const blocked = await isSameFactAsRecentRedacao(
    { title: "EUA e Israel bombardeiam Irã e Teerã dispara mísseis", description: "Mesmo ataque." },
    recent,
    {
      customChecker: async () => new Map([[1, { sameFact: true, reason: "Mesmo ataque sem fato novo." }]]),
    }
  );
  assert.equal(blocked.duplicate, true);

  const allowed = await isSameFactAsRecentRedacao(
    { title: "Brasil anuncia retirada de cidadãos de zona de conflito no Irã", description: "Novo decreto do Itamaraty." },
    recent,
    {
      customChecker: async () => new Map([[1, { sameFact: false, reason: "Novo decreto brasileiro de retirada." }]]),
    }
  );
  assert.equal(allowed.duplicate, false);
});

test("USER_AGENT não contém nenhum e-mail pessoal", () => {
  assert.equal(USER_AGENT, "OlaCarioca/1.0 (https://olacarioca.com.br)");
  assert.ok(!/@/.test(USER_AGENT));
});
