import { describe, expect, it } from "vitest";
import {
  clearCache,
  getCacheData,
  refreshCacheStats,
} from "@/modules/admin/server/cache-management-service";
import { createFakePgDb } from "../../helpers/fake-pg-db";

describe("cache management service", () => {
  it("reads, refreshes, and clears cache data", async () => {
    const store = createFakePgDb();
    const cache = await getCacheData(store);
    expect(cache.categories.length).toBeGreaterThan(0);

    const refreshed = await refreshCacheStats(store);
    expect(refreshed.updatedAt).toEqual(expect.any(String));

    const clearedOne = await clearCache({ key: "douban" }, store);
    expect(clearedOne.categories.find((category) => category.key === "douban")).toMatchObject({ items: 0, sizeKb: 0 });

    const clearedAll = await clearCache({ key: null }, store);
    expect(clearedAll.categories.every((category) => category.items === 0 && category.sizeKb === 0)).toBe(true);
  });
});
