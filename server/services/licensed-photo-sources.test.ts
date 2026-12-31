import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  canPublishPhotoWithCredit,
  formatPhotoCredit,
  isForbiddenPhotoSource,
  validateAgenciaBrasilCredit,
  validateWikimediaLicense,
} from "./licensed-photo-sources.js";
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
