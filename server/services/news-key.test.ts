import assert from "node:assert/strict";
import test from "node:test";
import { newsKey } from "./news-key.js";

const bulletin = {
  source: "COR-Rio",
  publishedAt: "2026-12-26T21:10:54Z",
  title: "Calor 5: confira a lista dos pontos de hidratação neste domingo (27/12/2026)",
};

test("unifica boletins da Prefeitura e do COR publicados no mesmo dia no Rio", () => {
  assert.equal(newsKey(bulletin), newsKey({
    source: "Prefeitura do Rio - Saúde",
    publishedAt: new Date("2026-12-27T00:05:00Z"),
    title: "Rio em Calor 5: confira a lista dos pontos de hidratação neste domingo",
  }));
});

test("mantém separados os boletins de outra semana e avisos para outro dia", () => {
  assert.notEqual(newsKey(bulletin), newsKey({ ...bulletin, publishedAt: "2027-01-02T21:10:54Z" }));
  assert.notEqual(newsKey(bulletin), newsKey({ ...bulletin, title: bulletin.title.replace("domingo", "sábado") }));
});

test("preserva datas de outras notícias e normaliza acentos e pontuação", () => {
  const key = (title: string) => newsKey({ ...bulletin, title });
  assert.equal(key("Trânsito: Centro"), key("transito - centro"));
  assert.notEqual(key("Interdição (26/12/2026)"), key("Interdição (27/12/2026)"));
});
