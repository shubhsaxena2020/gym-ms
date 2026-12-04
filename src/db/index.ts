import { drizzle as drizzlePg, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { sql } from "drizzle-orm";
import * as schema from "./schema";
import { appDbUrl } from "./url";
import { withReadRetry } from "./retry";

export type DB = PostgresJsDatabase<typeof schema>;

/**
 * Demo mode: no DATABASE_URL configured. The app then runs on an in-memory PGlite
 * Postgres that migrates and seeds itself with clearly-labelled DEMO data on cold start.
 * Data is per server instance and resets on redeploy/cold start.
 */
type Pg = ReturnType<typeof postgres>;
const g = globalThis as unknown as {
  __gmsDb?: Promise<DB>;
  __gmsMode?: "postgres" | "demo" | "demo-fallback";
  __gmsPg?: { client: Pg; lastUsed: number };
  __gmsEverConnected?: boolean;
};

/** After this much idleness the pool is replaced rather than trusted (see getDb). */
const IDLE_RECYCLE_MS = 5_000;

export const isDemoMode = () => (g.__gmsMode ? g.__gmsMode !== "postgres" : !appDbUrl());
export const dbMode = () => g.__gmsMode ?? (appDbUrl() ? "postgres" : "demo");

async function createPglite(): Promise<DB> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrations } = await import("./migrations.generated");
  const client = new PGlite();
  for (const m of migrations) {
    for (const stmt of m.statements) await client.exec(stmt);
  }
  const db = drizzle(client, { schema }) as unknown as DB;
  const { seed } = await import("./seed");
  await seed(db);
  return db;
}

async function create(): Promise<DB> {
  const url = appDbUrl();
  if (url) {
    const client = postgres(url, { max: Number(process.env.DB_POOL_MAX ?? 2), prepare: false, idle_timeout: 60, max_lifetime: 600, connect_timeout: 8 });
    try {
      const t = performance.now();
      await withReadRetry(() => client`select 1`);
      console.log(`perf db.connect ${Math.round(performance.now() - t)}ms`);
      g.__gmsMode = "postgres";
      g.__gmsEverConnected = true;
      g.__gmsPg = { client, lastUsed: Date.now() };
      return drizzlePg(client, { schema });
    } catch (e) {
      // After a successful connection, never silently switch a live instance to demo data.
      if (g.__gmsEverConnected) {
        await client.end({ timeout: 1 }).catch(() => {});
        throw e;
      }
      // Keep the app usable (clearly labelled) if the database is unreachable or was deleted.
      console.error("DATABASE_URL unreachable, falling back to demo mode:", (e as Error).name);
      await client.end({ timeout: 1 }).catch(() => {});
      g.__gmsMode = "demo-fallback";
      return createPglite();
    }
  }
  g.__gmsMode = "demo";
  return createPglite();
}

function connect(): Promise<DB> {
  if (!g.__gmsDb) {
    g.__gmsDb = create().catch((e) => {
      g.__gmsDb = undefined;
      throw e;
    });
  }
  return g.__gmsDb;
}

/**
 * Serverless instances are frozen between requests and pooled sockets can die while frozen;
 * a query on such a socket hangs until a TCP timeout (we measured ~10 s navigations, and a
 * single ping is not enough because parallel queries fan out to other dead sockets). So
 * after IDLE_RECYCLE_MS without use we replace the whole pool. A fresh connection costs
 * ~25 ms when the function runs in the same region as the database.
 */
export async function getDb(): Promise<DB> {
  const pg = g.__gmsPg;
  if (pg && Date.now() - pg.lastUsed > IDLE_RECYCLE_MS) {
    console.log(`perf db.recycle idle=${Date.now() - pg.lastUsed}ms`);
    pg.client.end({ timeout: 0 }).catch(() => {});
    g.__gmsPg = undefined;
    g.__gmsDb = undefined;
  }
  const db = await connect();
  if (g.__gmsPg) g.__gmsPg.lastUsed = Date.now();
  return db;
}

/** For tests: a fresh isolated in-memory database. */
export async function createTestDb(withSeed = true): Promise<DB> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrations } = await import("./migrations.generated");
  const client = new PGlite();
  for (const m of migrations) for (const stmt of m.statements) await client.exec(stmt);
  const db = drizzle(client, { schema }) as unknown as DB;
  if (withSeed) {
    const { seed } = await import("./seed");
    await seed(db);
  }
  return db;
}

/** Atomic, concurrency-safe counter (member codes, invoice/receipt numbers). */
export async function nextCounter(db: DB | Tx, key: string): Promise<number> {
  const rows = await db.execute<{ value: number }>(
    sql`INSERT INTO counters (key, value) VALUES (${key}, 1)
        ON CONFLICT (key) DO UPDATE SET value = counters.value + 1
        RETURNING value`,
  );
  const list = Array.isArray(rows) ? rows : (rows as unknown as { rows: { value: number }[] }).rows;
  return Number(list[0].value);
}

export { schema };

export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
export type Executor = DB | Tx;

/** Rows from db.execute() for both postgres-js (array) and PGlite ({ rows }). */
export function rowsOf<T>(res: unknown): T[] {
  return (Array.isArray(res) ? res : (res as { rows: T[] }).rows) as T[];
}
