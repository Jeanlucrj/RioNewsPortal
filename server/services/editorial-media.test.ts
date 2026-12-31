import test from "node:test";
import assert from "node:assert/strict";
import { compatibleClip } from "./editorial-media.js";
import { evaluateVisionVerdict, isNiteroiArticle } from "./media-vision-guard.js";
import { buildSubjectVideoQueries } from "./stock-video-service.js";

test("matéria de trânsito com Réveillon ou Copacabana não recebe praia", () => {
  assert.equal(
    compatibleClip(
      "Operação de trânsito e transporte para Encontro de Natal em Copacabana",
      "aerial view of copacabana beach ocean waves"
    ),
    false
  );
  assert.equal(
    compatibleClip(
      "CET-Rio define interdições de trânsito no Réveillon de Copacabana",
      "sunny beach coast palm trees sand"
    ),
    false
  );
  assert.equal(
    compatibleClip(
      "CET-Rio suspende faixas reversíveis em toda a cidade",
      "urban highway traffic cars asphalt road"
    ),
    true
  );
});

test("basquete não recebe futebol", () => {
  assert.equal(
    compatibleClip(
      "Flamengo bate Minas por 77 a 68 e amplia sequência de quatro vitórias",
      "soccer stadium pitch grass football"
    ),
    false
  );
  assert.equal(
    compatibleClip(
      "Flamengo bate Minas por 77 a 68 e amplia sequência de quatro vitórias",
      "indoor basketball hoop court"
    ),
    true
  );
});

test("filme e série não recebem galeria de arte", () => {
  assert.equal(
    compatibleClip(
      "Harry Potter na HBO Max: estreia, calendário e novidades",
      "modern art gallery exhibition painting room"
    ),
    false
  );
  assert.equal(
    compatibleClip(
      "Tigre de Papel: thriller de James Gray estreia nos cinemas",
      "contemporary art museum sculpture gallery"
    ),
    false
  );
  assert.equal(
    compatibleClip(
      "Harry Potter na HBO Max: estreia, calendário e novidades",
      "movie theater dark cinema screen seats"
    ),
    true
  );
});

test("matéria de Niterói não recebe cartão-postal do Rio", () => {
  assert.equal(
    isNiteroiArticle({ title: "Niterói inicia licitação do Caminho Niemeyer", description: "" }),
    true
  );
  assert.equal(
    compatibleClip(
      "Niterói inicia licitação do Caminho Niemeyer",
      "christ the redeemer statue rio de janeiro sunset"
    ),
    false
  );
  assert.equal(
    compatibleClip(
      "Celebra Niterói traz música gospel à Praia de Icaraí",
      "copacabana beach sugarloaf mountain rio"
    ),
    false
  );
});

test("nada é salvo sem conferência visual válida (nota >= 8, assunto e lugar ok)", () => {
  // Null / invalid response -> reject
  assert.equal(evaluateVisionVerdict(null).approved, false);
  assert.equal(evaluateVisionVerdict(undefined).approved, false);

  // Score below 8 -> reject even if model wrote approved: true
  assert.equal(
    evaluateVisionVerdict({
      description: "Avenida com carros",
      matchesSubject: true,
      placeOk: true,
      score: 7,
      approved: true,
      reason: "Boa mas genérica",
    }).approved,
    false
  );

  // Wrong place -> reject even with score 9
  assert.equal(
    evaluateVisionVerdict({
      description: "Viatura americana em Nova York",
      matchesSubject: true,
      placeOk: false,
      score: 9,
      approved: true,
    }).approved,
    false
  );

  // Wrong subject -> reject even with score 9
  assert.equal(
    evaluateVisionVerdict({
      description: "Praia vazia",
      matchesSubject: false,
      placeOk: true,
      score: 9,
      approved: true,
    }).approved,
    false
  );

  // Valid approval: matchesSubject + placeOk + score >= 8
  assert.equal(
    evaluateVisionVerdict({
      description: "Cesta de basquete em quadra coberta",
      matchesSubject: true,
      placeOk: true,
      score: 8,
      approved: true,
    }).approved,
    true
  );
});

test("buscas de vídeo geram pelo menos 6 consultas EN e PT dentro do assunto", () => {
  const q1 = buildSubjectVideoQueries({ title: "Flamengo bate Minas por 77 a 68" });
  assert.ok(q1.length >= 6);
  assert.ok(q1.some((q) => /basketball/i.test(q)));
  assert.ok(q1.some((q) => /basquete/i.test(q)));

  const q2 = buildSubjectVideoQueries({ title: "Operação de trânsito para Encontro de Natal em Copacabana" });
  assert.ok(q2.length >= 6);
  assert.ok(!q2.some((q) => /beach|praia/i.test(q)));
});

test("vídeo ou foto de cidade estrangeira ou aeroporto é bloqueado em trânsito do Rio", () => {
  assert.equal(
    compatibleClip("CET-Rio suspende faixas reversíveis em toda a cidade", "madrid paseo de la castellana"),
    false
  );
  assert.equal(
    compatibleClip("Vila Isabel enfrenta acúmulo de lixo nas ruas", "colombia cartagena basura contamination"),
    false
  );
  assert.equal(
    compatibleClip("Operação de trânsito para Encontro de Natal em Copacabana", "hong kong international airport"),
    false
  );
});
