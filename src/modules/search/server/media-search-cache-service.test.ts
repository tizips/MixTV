import { describe, expect, it } from "vitest";
import {
  deleteMediaSearchCacheEntry,
  readMediaSearchCacheEntries,
  saveMediaSearchCacheEntries,
} from "./media-search-cache-service";
import { createFakePgDb } from "../../../../tests/helpers/fake-pg-db";

describe("media search cache service", () => {
  it("stores, reads, and deletes results in media_search_cache", async () => {
    const store = createFakePgDb();

    await saveMediaSearchCacheEntries(
      "2024:tv:庆余年第二季",
      [
        {
          id: "movie-1",
          quality: "1080p",
          resourceKey: "alpha",
          name: "电影天堂资源",
          total_episodes: 12,
        },
      ],
      { store },
    );

    await expect(
      readMediaSearchCacheEntries("2024:tv:庆余年第二季", { store }),
    ).resolves.toEqual([
      {
        id: "movie-1",
        quality: "1080p",
        resourceKey: "alpha",
        name: "电影天堂资源",
        total_episodes: 12,
      },
    ]);

    await deleteMediaSearchCacheEntry("2024:tv:庆余年第二季", "alpha", { store });
    await expect(
      readMediaSearchCacheEntries("2024:tv:庆余年第二季", { store }),
    ).resolves.toEqual([]);
  });
});
