import test from "node:test";
import assert from "node:assert/strict";
import { filterAndPrioritizeRJSources, sameHeadline } from "./daily-editorial-runner.js";
import type { NewsArticle } from "../../shared/schema.js";

test("não reutiliza a lista de pautas quando todas já foram cobertas", () => {
  const title = "Incêndio no Méier mata dois bombeiros";
  const item = { title, source: "Prefeitura do Rio", category: "cidade", id: "1", description: "", publishedAt: new Date().toISOString(), url: "" } as NewsArticle;
  assert.deepEqual(filterAndPrioritizeRJSources([item], "cidade", true, [title]), []);
  assert.equal(filterAndPrioritizeRJSources([item], "cidade", true, []).length, 1);
});

test("compara o título gerado sem perder números relevantes", () => {
  assert.ok(sameHeadline("Incêndio no Méier!", "INCENDIO  no Meier"));
  assert.ok(!sameHeadline("Agenda 2026", "Agenda 2027"));
});
