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
  // Lisbon / Oeiras / Carnaxide / Porto / Ecuador (in description OR video page URL)
  assert.equal(
    compatibleClip("Flamengo confirma ausência na Copinha 2027", "soccer match in stadium", "https://www.pexels.com/video/football-match-lisbon-123/"),
    false
  );
  assert.equal(
    compatibleClip("Flamengo confirma ausência na Copacabana", "oeiras sports complex"),
    false
  );
  assert.equal(
    compatibleClip("Botafogo reduz folha em R$ 10 mi", "aerial view of estadio rodrigo paz delgado"),
    false
  );
});

test("Série A gera busca de futebol, nunca de cinema, e não existe reserva genérica de caderno", () => {
  const serieA = buildSubjectVideoQueries({ title: "Flamengo conquista o 10º título da Série A com 24 vitórias em 2026" });
  assert.ok(serieA.length >= 6);
  assert.ok(serieA.some((q) => /soccer|futebol/i.test(q)));
  assert.ok(!serieA.some((q) => /cinema|movie|projector|theater/i.test(q)));

  const unknown = buildSubjectVideoQueries({ title: "Assunto inédito totalmente desconhecido xyz123" });
  assert.deepEqual(unknown, []);
  for (const title of [
    "Banqueteiras do Rio revelam bastidores",
    "Papais Noel da Tijuca encerram temporada",
    "Sopão do Bem entrega 600 ceias no Largo da Carioca",
    "Forte de Copacabana abre mostra de arte contemporânea",
    "Clint Eastwood: de anti-herói do western a diretor",
  ]) {
    const qs = buildSubjectVideoQueries({ title });
    assert.ok(!qs.some((q) => /newspaper desk|journalism notebook|mesa jornal|caderno redacao/i.test(q)), title);
  }
});

test("bola no gramado é aprovável em transferência de jogador inventado e regras não usam nomes de matérias", () => {
  const inventedTransfer = "Atacante fictício acerta transferência por empréstimo para clube do Sul";
  assert.ok(buildSubjectVideoQueries({ title: inventedTransfer }).some((q) => /soccer|futebol/i.test(q)));
  assert.equal(
    compatibleClip(inventedTransfer, "soccer ball on green grass pitch"),
    true
  );
  assert.equal(
    compatibleClip(inventedTransfer, "coastal town boat ocean island Portugal Azores"),
    false
  );
  assert.equal(
    compatibleClip(
      "Diretor de cinema recebe homenagem em festival",
      "cherry blossom flowers spring landscape republic of korea"
    ),
    false
  );
});

test("palavras ambíguas não trocam o tema (empréstimo, transferência, técnico, campeonato, diretor, outro esporte)", () => {
  assert.equal(
    buildSubjectVideoQueries({ title: "Caixa libera empréstimo para aposentados" }).some((q) => /soccer|futebol/i.test(q)),
    false
  );
  assert.equal(
    buildSubjectVideoQueries({ title: "Pix: nova regra de transferência entre bancos" }).some((q) => /soccer|futebol/i.test(q)),
    false
  );
  assert.equal(
    buildSubjectVideoQueries({ title: "Faetec abre vagas em curso técnico" }).some((q) => /soccer|futebol/i.test(q)),
    false
  );
  assert.equal(
    buildSubjectVideoQueries({ title: "Seleção de vôlei vence campeonato mundial", category: "esportes" }).some((q) => /soccer|futebol/i.test(q)),
    false
  );
  assert.equal(
    buildSubjectVideoQueries({ title: "Diretor da Cedae explica obra" }).some((q) => /cinema|movie|projector|theater/i.test(q)),
    false
  );
  // Clube em matéria da categoria esportes -> futebol!
  assert.equal(
    buildSubjectVideoQueries({ title: "Vasco anuncia novo reforço", category: "esportes" }).some((q) => /soccer|futebol/i.test(q)),
    true
  );
  // Mesmo clube fora da categoria esportes sem contexto de futebol -> não força futebol
  assert.equal(
    buildSubjectVideoQueries({ title: "Avenida no Vasco da Gama recebe recapeamento", category: "cidade" }).some((q) => /soccer|futebol/i.test(q)),
    false
  );
});
