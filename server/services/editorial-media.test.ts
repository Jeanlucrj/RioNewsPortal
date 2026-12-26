import { test } from "node:test";
import assert from "node:assert/strict";
import { mediaPlan } from "./editorial-media.js";

test("busca protagonistas antes do tema e rejeita sósias e retratos genéricos", () => {
  const plan = mediaPlan({ title: "Lula diz que Neymar foi o último craque brasileiro",
    description: "Vinícius Júnior é citado" }, ["Neymar", "Lula", "Vinícius Júnior", "Messi"], ["man speaking"]);
  assert.deepEqual(plan.queries, ["Neymar", "Lula", "Vinícius Júnior", "soccer ball grass", "empty soccer stadium"]);
  assert.equal(plan.rank("Vinicius Junior at training"), 2);
  assert.equal(plan.rank("empty football stadium with colorful seats"), 1);
  for (const d of ["Neymar look-alike", "Man speaking on stage", "soccer player on field",
    "Neymar fan", "portrait of Neymarson", "American football stadium", ""]) assert.equal(plan.rank(d), 0);
});

test("exige ligação com o assunto e preserva nomes completos", () => {
  const plan = mediaPlan({ title: "Maria Silva anuncia turnê", description: "" }, ["Maria Silva"], ["empty concert stage"]);
  assert.equal(plan.rank("Maria performing"), 0);
  assert.equal(plan.rank("Maria Silva performing"), 2);
  assert.equal(plan.rank("empty concert stage at night"), 1);
  assert.equal(plan.rank("woman singing on concert stage"), 0);
  assert.equal(plan.rank("empty soccer field"), 0);
});

test("mantém cenas coletivas quando não há protagonista específico", () => {
  const plan = mediaPlan({title: "Mutirão de doação", description: ""}, [], ["volunteers serving food"]);
  assert.equal(plan.rank("people serving food"), 1);
});
