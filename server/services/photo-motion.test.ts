import assert from "node:assert/strict";
import test from "node:test";
import { parseMotion, thumbnail } from "./photo-motion.js";

test("enquadramento usa apenas coordenadas e movimentos válidos", () => {
  const plan = { x: 0, y: 100, shot: "reveal" };
  assert.deepEqual(parseMotion("\x60\x60\x60json\n" + JSON.stringify(plan) + "\n\x60\x60\x60", "Groq"), { ...plan, provider: "Groq" });
  for (const change of [{ x: -1 }, { y: 101 }, { x: null }, { shot: "spin" }]) {
    assert.throws(() => parseMotion(JSON.stringify({ ...plan, ...change }), "Gemini"));
  }
});

test("só envia fotos de bancos autorizados para a análise", () => {
  assert.equal(thumbnail("https://images.pexels.com/photos/1/img.jpeg?w=2000").searchParams.get("w"), "480");
  assert.equal(thumbnail("https://cdn.pixabay.com/photo/a.jpg").hostname, "cdn.pixabay.com");
  for (const url of ["https://images.pexels.com.example.org/photo", "http://pixabay.com/a", "https://example.org/a"]) {
    assert.throws(() => thumbnail(url));
  }
});
