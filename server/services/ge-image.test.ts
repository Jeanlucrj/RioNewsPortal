import assert from "node:assert/strict";
import test from "node:test";
import { geMatchImage, isGenericShareImage } from "./ge-image.js";

const match = "https://ge.globo.com/futebol/jogo/26-12-2026/hull-city-Liverpool.ghtml";
const cover = "https://s04.video.glbimg.com/x720/15365748.jpg";

test("bloqueia capas genéricas e mantém a imagem específica da partida", () => {
  assert.ok(isGenericShareImage("https://s3.glbimg.com/static/preview-share-min.png?v=1"));
  assert.ok(isGenericShareImage("https://s3.glbimg.com/static/background/default_background.jpg"));
  assert.equal(isGenericShareImage(cover), false);
  assert.equal(geMatchImage(match, `immersionAreaBackground: "${cover}"`), cover);
});

test("ignora imagens de outros sites, vídeos relacionados e partidas sem capa", () => {
  assert.equal(geMatchImage(match, `related: "${cover}"`), undefined);
  assert.equal(geMatchImage(match, 'immersionAreaBackground: "https://s3.glbimg.com/static/default_background.jpg"'), undefined);
  assert.equal(geMatchImage(match, 'immersionAreaBackground: "https://example.org/x720/123.jpg"'), undefined);
  assert.equal(geMatchImage("https://ge.globo.com/futebol/", `immersionAreaBackground: "${cover}"`), undefined);
});
