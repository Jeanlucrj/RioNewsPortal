import test from "node:test";
import assert from "node:assert/strict";
import { compatibleClip } from "./editorial-media.js";
import { isNiteroiArticle } from "./media-vision-guard.js";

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
