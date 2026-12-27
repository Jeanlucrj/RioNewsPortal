import assert from "node:assert/strict";
import test from "node:test";
import { sql } from "drizzle-orm";
import express from "express";
import { once } from "node:events";
import { db } from "../../db/index.js";
import { recordArticleView } from "./article-views.js";

test("controle de leituras por navegador em tabelas temporárias", { skip: !process.env.DATABASE_URL }, async () => {
  await db.transaction(async tx => {
    await tx.execute(sql`CREATE TEMP TABLE news_articles (
      id text PRIMARY KEY, slug text, views integer DEFAULT 0, is_draft boolean DEFAULT false
    ) ON COMMIT DROP`);
    await tx.execute(sql`CREATE TEMP TABLE article_view_windows (
      view_key text PRIMARY KEY, counted_at timestamptz NOT NULL
    ) ON COMMIT DROP`);
    await tx.execute(sql`INSERT INTO pg_temp.news_articles(id,slug,is_draft)
      VALUES ('a','primeira',false),('b','segunda',false),('c','rascunho',true)`);
    const execute = db.execute;
    db.execute = tx.execute.bind(tx);
    const app = express();
    app.use(express.json());
    app.post("/increment", recordArticleView);
    app.post("/:id/view", recordArticleView);
    const server = app.listen(0, "127.0.0.1");
    try {
      await once(server, "listening");
      const address = server.address();
      assert.ok(address && typeof address === "object");
      let cookie = "";
      async function visit(id: string, expected: boolean, agent = "Mozilla/5.0", legacy = false) {
        const r = await fetch("http://127.0.0.1:" + address.port + (legacy ? "/" + id + "/view" : "/increment"), {
          method: "POST", headers: { cookie, "user-agent": agent, "content-type": "application/json" },
          body: JSON.stringify({ id }),
        });
        assert.equal(r.status, 200);
        assert.equal((await r.json()).counted, expected, id);
        cookie = r.headers.get("set-cookie")?.split(";")[0] || cookie;
      }
      await visit("a", false, "Googlebot/2.1");
      await visit("a", true);
      assert.match(cookie, /^oc_reader=/);
      await visit("a", false);
      await visit("primeira", false, "Mozilla/5.0", true);
      await visit("c", false);
      await visit("missing", false);
      await visit("b", true);
      await tx.execute(sql`UPDATE pg_temp.article_view_windows SET counted_at = now() - interval '23 hours 59 minutes'`);
      await visit("a", false);
      await tx.execute(sql`UPDATE pg_temp.article_view_windows SET counted_at = now() - interval '24 hours'`);
      await visit("a", true);
      cookie = "";
      await visit("a", true);
      const rows = await tx.execute(sql`SELECT views FROM pg_temp.news_articles ORDER BY id`);
      assert.deepEqual(rows.map(row => row.views), [3, 1, 0]);
    } finally {
      db.execute = execute;
      server.close();
    }
  });
});
