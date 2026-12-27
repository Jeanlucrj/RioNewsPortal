import session from "express-session";
import { sql } from "drizzle-orm";
import { db } from "../../db/index.js";

const DEFAULT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function getExpireDate(sess: session.SessionData): Date {
  const cookieExpires = sess.cookie?.expires;
  if (cookieExpires) {
    const d = cookieExpires instanceof Date ? cookieExpires : new Date(cookieExpires);
    if (!Number.isNaN(d.getTime())) return d;
  }
  const maxAge = typeof sess.cookie?.maxAge === "number" ? sess.cookie.maxAge : DEFAULT_TTL_MS;
  return new Date(Date.now() + maxAge);
}

/**
 * Shared Postgres-backed session store for express-session.
 * Keeps admin sessions consistent across all Vercel serverless instances and deploys.
 */
export class PgSessionStore extends session.Store {
  private lastPruneAt = 0;

  private maybePruneExpired() {
    const now = Date.now();
    if (now - this.lastPruneAt < 15 * 60 * 1000) return;
    this.lastPruneAt = now;
    db.execute(sql`DELETE FROM app_sessions WHERE expire <= NOW()`).catch((err) => {
      console.warn("[PgSessionStore] prune failed:", err?.message || err);
    });
  }

  get(sid: string, callback: (err: any, session?: session.SessionData | null) => void) {
    db.execute(sql`
      SELECT sess
      FROM app_sessions
      WHERE sid = ${sid} AND expire > NOW()
      LIMIT 1
    `)
      .then((rows: any) => {
        const row = Array.isArray(rows) ? rows[0] : undefined;
        if (!row) return callback(null, null);
        const sess = typeof row.sess === "string" ? JSON.parse(row.sess) : row.sess;
        return callback(null, sess as session.SessionData);
      })
      .catch((err) => callback(err));
  }

  set(sid: string, sess: session.SessionData, callback?: (err?: any) => void) {
    const expire = getExpireDate(sess).toISOString();
    const payload = JSON.stringify(sess);
    db.execute(sql`
      INSERT INTO app_sessions (sid, sess, expire)
      VALUES (${sid}, ${payload}::jsonb, ${expire}::timestamptz)
      ON CONFLICT (sid)
      DO UPDATE SET sess = EXCLUDED.sess, expire = EXCLUDED.expire
    `)
      .then(() => {
        this.maybePruneExpired();
        callback?.();
      })
      .catch((err) => callback?.(err));
  }

  touch(sid: string, sess: session.SessionData, callback?: () => void) {
    const expire = getExpireDate(sess).toISOString();
    db.execute(sql`
      UPDATE app_sessions
      SET expire = ${expire}::timestamptz
      WHERE sid = ${sid}
    `)
      .then(() => callback?.())
      .catch(() => callback?.());
  }

  destroy(sid: string, callback?: (err?: any) => void) {
    db.execute(sql`DELETE FROM app_sessions WHERE sid = ${sid}`)
      .then(() => callback?.())
      .catch((err) => callback?.(err));
  }
}
