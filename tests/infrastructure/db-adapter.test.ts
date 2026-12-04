import { afterEach, describe, expect, it, vi } from "vitest";
import { createDbAdapter } from "@/infrastructure/db/db-adapter";
import {
  createPostgresDbAdapter,
  resetPostgresDbForTest,
  type PgPoolClientLike,
  type PgPoolLike,
} from "@/infrastructure/db/pg-db-adapter";
import { POSTGRES_SCHEMA_SQL } from "@/infrastructure/db/pg-schema";

function createFakePool() {
  const client: PgPoolClientLike = {
    query: vi.fn(async () => ({ rows: [{ ok: true }], rowCount: 1 })) as unknown as PgPoolClientLike["query"],
    release: vi.fn(),
  };

  const pool: PgPoolLike = {
    query: vi.fn(async () => ({ rows: [{ id: "row-1" }], rowCount: 1 })) as unknown as PgPoolLike["query"],
    connect: vi.fn(async () => client),
    end: vi.fn(async () => undefined),
  };

  return { client, pool };
}

describe("PostgreSQL db adapter", () => {
  afterEach(async () => {
    await resetPostgresDbForTest();
  });

  it("requires DATABASE_URL to start with postgres:// or postgresql://", () => {
    expect(() =>
      createPostgresDbAdapter({
        env: {},
      }),
    ).toThrow("DATABASE_URL is required for PostgreSQL storage.");

    expect(() =>
      createPostgresDbAdapter({
        env: { DATABASE_URL: "mysql://user:pass@localhost:3306/mixtv" },
      }),
    ).toThrow("DATABASE_URL must start with postgres:// or postgresql://.");
  });

  it("initializes schema automatically once per pool before executing queries", async () => {
    const { pool } = createFakePool();
    const db = createDbAdapter({ pool });

    await db.query("SELECT 1");
    await db.query("SELECT 2");

    expect(pool.query).toHaveBeenCalledTimes(3);
    expect(pool.query).toHaveBeenNthCalledWith(1, POSTGRES_SCHEMA_SQL);
    expect(pool.query).toHaveBeenNthCalledWith(2, "SELECT 1", undefined);
    expect(pool.query).toHaveBeenNthCalledWith(3, "SELECT 2", undefined);
  });

  it("retries schema initialization if initial schema query fails", async () => {
    const { pool } = createFakePool();
    vi.mocked(pool.query)
      .mockRejectedValueOnce(new Error("connection refused"))
      .mockResolvedValueOnce({ rows: [], rowCount: 0 })
      .mockResolvedValueOnce({ rows: [{ ok: 1 }], rowCount: 1 });

    const db = createPostgresDbAdapter({ pool });

    await expect(db.query("SELECT 1")).rejects.toThrow("connection refused");
    await expect(db.query("SELECT 1")).resolves.toEqual({ rows: [{ ok: 1 }], rowCount: 1 });
    expect(pool.query).toHaveBeenCalledTimes(3);
  });

  it("commits transactions and releases client", async () => {
    const { client, pool } = createFakePool();
    const db = createPostgresDbAdapter({ pool, skipAutoInit: true });

    const result = await db.transaction(async (tx) => {
      await tx.query("INSERT INTO app_configs (key, value) VALUES ($1, $2)", ["k", "{}"]);
      return "done";
    });

    expect(result).toBe("done");
    expect(client.query).toHaveBeenNthCalledWith(1, "BEGIN");
    expect(client.query).toHaveBeenNthCalledWith(
      2,
      "INSERT INTO app_configs (key, value) VALUES ($1, $2)",
      ["k", "{}"],
    );
    expect(client.query).toHaveBeenNthCalledWith(3, "COMMIT");
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it("rolls back transactions on error and releases client", async () => {
    const { client, pool } = createFakePool();
    const db = createPostgresDbAdapter({ pool, skipAutoInit: true });

    await expect(
      db.transaction(async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");

    expect(client.query).toHaveBeenNthCalledWith(1, "BEGIN");
    expect(client.query).toHaveBeenNthCalledWith(2, "ROLLBACK");
    expect(client.release).toHaveBeenCalledTimes(1);
  });
});
