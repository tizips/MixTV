import { Pool } from "pg";
import type { DbPort, SqlExecutor, SqlQueryResult } from "@/shared/db/db-port";
import { POSTGRES_SCHEMA_SQL } from "./pg-schema";

export interface PostgresEnv {
  [key: string]: string | undefined;
  DATABASE_URL?: string;
}

export interface PgPoolClientLike {
  query<TRow = Record<string, unknown>>(
    text: string,
    params?: unknown[],
  ): Promise<SqlQueryResult<TRow>>;
  release(): void;
}

export interface PgPoolLike {
  query<TRow = Record<string, unknown>>(
    text: string,
    params?: unknown[],
  ): Promise<SqlQueryResult<TRow>>;
  connect(): Promise<PgPoolClientLike>;
  end(): Promise<void>;
}

export interface PostgresDbOptions {
  env?: PostgresEnv;
  pool?: PgPoolLike;
  skipAutoInit?: boolean;
  url?: string;
}

const globalForPg = globalThis as typeof globalThis & {
  __mixtvPgPool?: PgPoolLike;
  __mixtvPgUrl?: string;
};

const schemaInitByPool = new WeakMap<object, Promise<void>>();
let localSingletonPool: PgPoolLike | null = null;
let localSingletonUrl = "";

function readDatabaseUrl(
  options: Pick<PostgresDbOptions, "env" | "url">,
): string {
  const env = options.env ?? process.env;
  const rawUrl = options.url ?? env.DATABASE_URL;
  const trimmedUrl = rawUrl?.trim() ?? "";

  if (!trimmedUrl) {
    throw new Error("DATABASE_URL is required for PostgreSQL storage.");
  }

  if (!/^postgres(?:ql)?:\/\//i.test(trimmedUrl)) {
    throw new Error(
      `DATABASE_URL must start with postgres:// or postgresql://. Received "${trimmedUrl}".`,
    );
  }

  return trimmedUrl;
}

function getSharedPool(url: string): PgPoolLike {
  const isTestEnv = process.env.NODE_ENV === "test";

  if (!isTestEnv) {
    if (globalForPg.__mixtvPgPool && globalForPg.__mixtvPgUrl === url) {
      return globalForPg.__mixtvPgPool;
    }

    const pool = new Pool({
      connectionString: url,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    }) as unknown as PgPoolLike;

    globalForPg.__mixtvPgPool = pool;
    globalForPg.__mixtvPgUrl = url;
    return pool;
  }

  if (localSingletonPool && localSingletonUrl === url) {
    return localSingletonPool;
  }

  const pool = new Pool({
    connectionString: url,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  }) as unknown as PgPoolLike;

  localSingletonPool = pool;
  localSingletonUrl = url;
  return pool;
}

function ensureSchemaInitialized(
  pool: PgPoolLike,
  skipAutoInit: boolean,
): Promise<void> {
  if (skipAutoInit) {
    return Promise.resolve();
  }

  const existing = schemaInitByPool.get(pool);
  if (existing) {
    return existing;
  }

  const initPromise = pool
    .query(POSTGRES_SCHEMA_SQL)
    .then(() => undefined)
    .catch((error) => {
      schemaInitByPool.delete(pool);
      throw error;
    });

  schemaInitByPool.set(pool, initPromise);
  return initPromise;
}

export function createPostgresDbAdapter(
  options: PostgresDbOptions = {},
): DbPort {
  const pool = options.pool ?? getSharedPool(readDatabaseUrl(options));
  const skipAutoInit = options.skipAutoInit ?? false;

  return {
    async query<TRow = Record<string, unknown>>(
      text: string,
      params?: readonly unknown[],
    ): Promise<SqlQueryResult<TRow>> {
      await ensureSchemaInitialized(pool, skipAutoInit);
      return pool.query<TRow>(text, params ? [...params] : undefined);
    },

    async transaction<TResult>(
      fn: (client: SqlExecutor) => Promise<TResult>,
    ): Promise<TResult> {
      await ensureSchemaInitialized(pool, skipAutoInit);
      const client = await pool.connect();

      try {
        await client.query("BEGIN");
        const executor: SqlExecutor = {
          query<TRow = Record<string, unknown>>(
            text: string,
            params?: readonly unknown[],
          ) {
            return client.query<TRow>(text, params ? [...params] : undefined);
          },
        };
        const result = await fn(executor);
        await client.query("COMMIT");
        return result;
      } catch (error) {
        try {
          await client.query("ROLLBACK");
        } catch {
          // Ignore rollback failure so the original error surfaces.
        }
        throw error;
      } finally {
        client.release();
      }
    },
  };
}

export function getPostgresDb(): DbPort {
  return createPostgresDbAdapter();
}

export async function disconnectPostgresDb(): Promise<void> {
  if (globalForPg.__mixtvPgPool) {
    await globalForPg.__mixtvPgPool.end();
    globalForPg.__mixtvPgPool = undefined;
    globalForPg.__mixtvPgUrl = undefined;
  }

  if (localSingletonPool) {
    await localSingletonPool.end();
    localSingletonPool = null;
    localSingletonUrl = "";
  }
}

export async function resetPostgresDbForTest(): Promise<void> {
  await disconnectPostgresDb();
}
