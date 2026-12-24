import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "../shared/schema.js";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  console.warn("⚠️ DATABASE_URL is not set. Database features will be unavailable.");
}

const isLocalDb = !connectionString || /@(localhost|127\.0\.0\.1|::1)(:|\/)/i.test(connectionString);
const forceSsl = connectionString ? /[?&]sslmode=(require|verify-ca|verify-full)\b/i.test(connectionString) : false;
const isPooled = connectionString ? /-pooler\.|pgbouncer=true/i.test(connectionString) : false;

const client = postgres(connectionString || "postgresql://stub:stub@localhost:5432/stub", {
  max: 3,
  ssl: isLocalDb && !forceSsl ? false : "require",
  prepare: !isPooled,
  onnotice: () => { },
  connect_timeout: 15,
  idle_timeout: 10,
  max_lifetime: 60,
});

export const db = drizzle(client, { schema });
