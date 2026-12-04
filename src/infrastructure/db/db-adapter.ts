import type { DbPort } from "@/shared/db/db-port";
import {
  createPostgresDbAdapter,
  disconnectPostgresDb,
  getPostgresDb,
  resetPostgresDbForTest,
  type PgPoolClientLike,
  type PgPoolLike,
  type PostgresDbOptions,
  type PostgresEnv,
} from "./pg-db-adapter";

export type {
  PgPoolClientLike,
  PgPoolLike,
  PostgresDbOptions,
  PostgresEnv,
};

export interface DbAdapterOptions extends PostgresDbOptions {
  namespace?: string;
}

export function createDbAdapter(options: DbAdapterOptions = {}): DbPort {
  return createPostgresDbAdapter(options);
}

export function getDb(): DbPort {
  return getPostgresDb();
}

export {
  createPostgresDbAdapter,
  disconnectPostgresDb,
  getPostgresDb,
  resetPostgresDbForTest,
};
