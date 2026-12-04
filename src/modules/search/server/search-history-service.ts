import { createDbAdapter } from "@/infrastructure/db/db-adapter";
import type { DbPort } from "@/shared/db/db-port";

const maxSearchHistoryItems = 20;

let searchHistoryStore: DbPort | null = null;
let lastSearchTimestamp = 0;

function nextSearchTimestamp() {
  const current = Date.now();
  lastSearchTimestamp = current > lastSearchTimestamp ? current : lastSearchTimestamp + 1;
  return lastSearchTimestamp;
}

function getSearchHistoryStore() {
  searchHistoryStore ??= createDbAdapter();

  return searchHistoryStore;
}

export function resetSearchHistoryStoreForTest() {
  searchHistoryStore = null;
  lastSearchTimestamp = 0;
}

function mapKeywords(rows: Array<{ keyword?: unknown }>): string[] {
  return rows
    .map((row) => (typeof row.keyword === "string" ? row.keyword : ""))
    .filter((keyword) => keyword.length > 0);
}

export async function listSearchHistory(userId: string) {
  const result = await getSearchHistoryStore().query<{ keyword: unknown }>(
    `SELECT keyword
     FROM search_histories
     WHERE user_id = $1
     ORDER BY searched_at DESC
     LIMIT $2`,
    [userId, maxSearchHistoryItems],
  );

  return mapKeywords(result.rows);
}

export async function addSearchHistory(userId: string, keyword: string) {
  const normalizedKeyword = keyword.trim();

  if (!normalizedKeyword) {
    return listSearchHistory(userId);
  }

  const searchedAt = nextSearchTimestamp();

  return getSearchHistoryStore().transaction(async (client) => {
    await client.query(
      `INSERT INTO search_histories (user_id, keyword, searched_at)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id, keyword) DO UPDATE SET
         searched_at = EXCLUDED.searched_at`,
      [userId, normalizedKeyword, searchedAt],
    );

    await client.query(
      `DELETE FROM search_histories
       WHERE user_id = $1
         AND keyword NOT IN (
           SELECT keyword
           FROM search_histories
           WHERE user_id = $1
           ORDER BY searched_at DESC
           LIMIT $2
         )`,
      [userId, maxSearchHistoryItems],
    );

    const result = await client.query<{ keyword: unknown }>(
      `SELECT keyword
       FROM search_histories
       WHERE user_id = $1
       ORDER BY searched_at DESC
       LIMIT $2`,
      [userId, maxSearchHistoryItems],
    );

    return mapKeywords(result.rows);
  });
}

export async function deleteSearchHistory(userId: string, keyword: string) {
  const normalizedKeyword = keyword.trim();

  if (normalizedKeyword) {
    await getSearchHistoryStore().query(
      "DELETE FROM search_histories WHERE user_id = $1 AND keyword = $2",
      [userId, normalizedKeyword],
    );
  }

  return listSearchHistory(userId);
}

export async function clearSearchHistory(userId: string) {
  await getSearchHistoryStore().query(
    "DELETE FROM search_histories WHERE user_id = $1",
    [userId],
  );

  return [] as string[];
}
