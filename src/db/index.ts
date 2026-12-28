import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { attachDatabasePool } from "@vercel/functions";
import { HOSTED } from "@/lib/hosted";
import { log } from "@/lib/log";
import * as schema from "./schema";

const g = globalThis as unknown as { pool?: pg.Pool };
function connect() {
  const p = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 10, connectionTimeoutMillis: 10_000 });
  // Without a listener, a database restart would end this whole process. The pool replaces the connection by itself.
  p.on("error", (e) => log.error("Lost a database connection", e));
  if (HOSTED) attachDatabasePool(p); // closes idle connections before Vercel pauses the program
  return p;
}
export const pool = (g.pool ??= connect());
export const db = drizzle(pool, { schema });
export type Db = typeof db;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export * from "./schema";
