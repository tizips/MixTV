import { describe, expect, it, vi } from "vitest";
import {
  createFavorite,
  deleteFavorite,
  getFavoriteItem,
  hasFavorite,
  listFavorites,
} from "@/modules/favorites/server/favorite-service";
import type { VideoSourceResource } from "@/integrations/video-sources";
import type { VideoSourceStore } from "@/modules/admin/server/video-source-service";
import { createFakePgDb } from "../../helpers/fake-pg-db";
import { createScriptFavoriteStore } from "./favorite-test-store";

function createVideoSourceStore(): VideoSourceStore {
  return createFakePgDb({
    video_sources: [
      {
        adult: false,
        api_url: "https://alpha.test/api",
        key: "alpha",
        name: "Alpha Source",
        no: 1,
        status: "enabled",
        type: "normal",
        updated_at: null,
        validity: "valid",
        weight: 10,
      },
    ],
  });
}

function createDetail(overrides: Partial<VideoSourceResource> = {}): VideoSourceResource {
  return {
    description: "detail",
    episodeTitles: ["1", "2", "3"],
    episodes: [
      "https://alpha.test/1.m3u8",
      "https://alpha.test/2.m3u8",
      "https://alpha.test/3.m3u8",
    ],
    id: "100",
    posterUrl: "https://image.test/poster.jpg",
    remarks: "更新至3集",
    sourceKey: "alpha",
    sourceName: "Alpha Source",
    title: "Alpha Movie",
    year: "2026",
    ...overrides,
  };
}

describe("favorite service", () => {
  it("creates a user-scoped favorite from third-party detail data", async () => {
    const store = createScriptFavoriteStore();
    const detailFetcher = vi.fn(async () => createDetail());

    const favorite = await createFavorite(
      { id: "100", source: "alpha" },
      {
        detailFetcher,
        now: () => 1768435200000,
        store,
        userId: "user-1",
        videoSourceStore: createVideoSourceStore(),
      },
    );

    expect(detailFetcher).toHaveBeenCalledWith(
      expect.objectContaining({ apiUrl: "https://alpha.test/api", key: "alpha", name: "Alpha Source" }),
      "100",
      {},
    );
    expect(favorite).toEqual({
      cover: "https://image.test/poster.jpg",
      douban_id: 0,
      id: "100",
      index: "2026:unknown:alphamovie",
      original_episodes: 3,
      remarks: "更新至3集",
      save_time: 1768435200000,
      search_title: "",
      source: "alpha",
      source_name: "Alpha Source",
      title: "Alpha Movie",
      year: "2026",
    });
    expect(favorite).not.toHaveProperty("favoriteKey");
    expect(favorite).not.toHaveProperty("play_time");
    expect(favorite).not.toHaveProperty("total_time");
    await expect(listFavorites("user-1", { store })).resolves.toEqual([favorite]);
    await expect(listFavorites("user-2", { store })).resolves.toEqual([]);
  });

  it("deletes a favorite by source and id from the favorites table", async () => {
    const store = createScriptFavoriteStore();
    const options = {
      detailFetcher: vi.fn(async () => createDetail()),
      now: () => 1768435200000,
      store,
      userId: "user-1",
      videoSourceStore: createVideoSourceStore(),
    };
    await createFavorite({ id: "100", source: "alpha" }, options);

    const favorites = await deleteFavorite("user-1", { id: "100", source: "alpha" }, { store });

    expect(favorites).toEqual([]);
  });

  it("checks one favorite by key without listing all favorites", async () => {
    const store = createScriptFavoriteStore();
    const options = {
      detailFetcher: vi.fn(async () => createDetail()),
      now: () => 1768435200000,
      store,
      userId: "user-1",
      videoSourceStore: createVideoSourceStore(),
    };

    await createFavorite({ id: "100", source: "alpha" }, options);

    await expect(hasFavorite("user-1", { id: "100", source: "alpha" }, { store })).resolves.toBe(true);
    await expect(hasFavorite("user-1", { id: "missing", source: "alpha" }, { store })).resolves.toBe(false);
    expect(store.queryMock).toHaveBeenLastCalledWith(
      expect.stringContaining("WHERE user_id = $1 AND source = $2 AND resource_id = $3"),
      ["user-1", "alpha", "missing"],
    );
  });

  it("gets one favorite item by source and id", async () => {
    const store = createScriptFavoriteStore();
    const options = {
      detailFetcher: vi.fn(async () => createDetail()),
      now: () => 1768435200000,
      store,
      userId: "user-1",
      videoSourceStore: createVideoSourceStore(),
    };

    await createFavorite({ id: "100", source: "alpha" }, options);

    await expect(getFavoriteItem("user-1", { id: "100", source: "alpha" }, { store })).resolves.toEqual(
      expect.objectContaining({
        id: "100",
        index: "2026:unknown:alphamovie",
        source: "alpha",
        title: "Alpha Movie",
      }),
    );
    await expect(getFavoriteItem("user-1", { id: "missing", source: "alpha" }, { store })).resolves.toBeNull();
  });
});
