import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

const g = globalThis as unknown as { pool?: pg.Pool };
export const pool = (g.pool ??= new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 10 }));
export const db = drizzle(pool, { schema });
export type Db = typeof db;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export * from "./schema";
