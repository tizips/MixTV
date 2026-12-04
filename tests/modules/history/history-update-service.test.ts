import { describe, expect, it, vi } from "vitest";
import { checkAllHistoryUpdates, checkHistoryUpdates } from "@/modules/history/server/history-update-service";
import type { VideoSourceStore } from "@/modules/admin/server/video-source-service";
import { createFakePgDb } from "../../helpers/fake-pg-db";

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

function createHistoryRow(userId: string, resourceId: string, overrides: Partial<Record<string, unknown>> = {}) {
  return {
    user_id: userId,
    source: "alpha",
    resource_id: resourceId,
    cover: "https://image.test/poster.jpg",
    douban_id: 0,
    search_index: null,
    original_episodes: 12,
    play_time: 1061,
    play_episodes: 2,
    remarks: "更新至12集",
    save_time: 1768471200000,
    search_title: "",
    source_name: "Alpha Source",
    title: "Alpha Movie",
    total_time: 1247,
    year: "2026",
    ...overrides,
  };
}

describe("checkHistoryUpdates", () => {
  it("skips history older than 30 days", async () => {
    const now = 1768535315661;
    const historyStore = createFakePgDb({
      playback_progress: [
        createHistoryRow("user-1", "100", { save_time: now - 31 * 24 * 60 * 60 * 1000 }),
        createHistoryRow("user-1", "101", { original_episodes: 10, save_time: now - 2 * 24 * 60 * 60 * 1000 }),
      ],
    });
    const cacheStore = createFakePgDb();
    const detailFetcher = vi.fn(async () => ({
      description: "detail",
      episodeTitles: ["1", "2"],
      episodes: ["https://alpha.test/1.m3u8", "https://alpha.test/2.m3u8"],
      id: "101",
      posterUrl: "https://image.test/poster.jpg",
      remarks: "更新至2集",
      sourceKey: "alpha",
      sourceName: "Alpha Source",
      title: "Alpha Movie",
      year: "2026",
    }));

    const events = [];

    for await (const event of checkHistoryUpdates("user-1", {
      cacheStore,
      detailFetcher,
      historyStore,
      now: () => now,
      videoSourceStore: createVideoSourceStore(),
    })) {
      events.push(event);
    }

    expect(events.map((event) => event.type)).toEqual(["start", "unchanged", "skip", "done"]);
    expect(detailFetcher).toHaveBeenCalledTimes(1);
    expect(cacheStore.state.history_update_cache[0]).toMatchObject({
      source: "alpha",
      resource_id: "101",
      original_episodes: 2,
    });
  });

  it("updates history totals and caches update checks for 2 hours", async () => {
    const historyStore = createFakePgDb({
      playback_progress: [createHistoryRow("user-1", "100", { original_episodes: 12 })],
    });
    const cacheStore = createFakePgDb();
    const detailFetcher = vi.fn(async () => ({
      description: "detail",
      episodeTitles: Array.from({ length: 14 }, (_, index) => String(index + 1)),
      episodes: Array.from({ length: 14 }, (_, index) => `https://alpha.test/${index + 1}.m3u8`),
      id: "100",
      posterUrl: "https://image.test/poster.jpg",
      remarks: "更新至14集",
      sourceKey: "alpha",
      sourceName: "Alpha Source",
      title: "Alpha Movie",
      year: "2026",
    }));

    const events = [];

    for await (const event of checkHistoryUpdates("user-1", {
      cacheStore,
      detailFetcher,
      historyStore,
      now: () => 1768535315661,
      videoSourceStore: createVideoSourceStore(),
    })) {
      events.push(event);
    }

    expect(events.some((event) => event.type === "update" && event.updated)).toBe(true);
    expect(historyStore.state.playback_progress[0]).toMatchObject({
      original_episodes: 14,
    });
    expect(cacheStore.state.history_update_cache[0]).toMatchObject({
      source: "alpha",
      resource_id: "100",
      original_episodes: 14,
    });
  });

  it("reuses the same cache for different users", async () => {
    const cacheStore = createFakePgDb({
      history_update_cache: [
        {
          source: "alpha",
          resource_id: "100",
          original_episodes: 14,
          expires_at: new Date(Date.now() + 3600_000).toISOString(),
        },
      ],
    });
    const detailFetcher = vi.fn(async () => {
      throw new Error("detail fetch should not run when cache is shared");
    });

    const firstUserHistoryStore = createFakePgDb({
      playback_progress: [createHistoryRow("user-1", "100", { original_episodes: 12 })],
    });
    const secondUserHistoryStore = createFakePgDb({
      playback_progress: [createHistoryRow("user-2", "100", { original_episodes: 10 })],
    });

    const firstEvents = [];
    for await (const event of checkHistoryUpdates("user-1", {
      cacheStore,
      detailFetcher,
      historyStore: firstUserHistoryStore,
      now: () => 1768535315661,
      videoSourceStore: createVideoSourceStore(),
    })) {
      firstEvents.push(event);
    }

    const secondEvents = [];
    for await (const event of checkHistoryUpdates("user-2", {
      cacheStore,
      detailFetcher,
      historyStore: secondUserHistoryStore,
      now: () => 1768535315661,
      videoSourceStore: createVideoSourceStore(),
    })) {
      secondEvents.push(event);
    }

    expect(firstEvents.some((event) => event.type === "update" && event.updated)).toBe(true);
    expect(secondEvents.some((event) => event.type === "update" && event.updated)).toBe(true);
    expect(detailFetcher).not.toHaveBeenCalled();
  });
});

describe("checkAllHistoryUpdates", () => {
  it("updates history for every user and keeps the shared cache hot", async () => {
    const historyStore = createFakePgDb({
      playback_progress: [
        createHistoryRow("user-1", "100", { original_episodes: 12 }),
        createHistoryRow("user-2", "100", { original_episodes: 10 }),
      ],
    });
    const cacheStore = createFakePgDb();
    const detailFetcher = vi.fn(async () => ({
      description: "detail",
      episodeTitles: Array.from({ length: 14 }, (_, index) => String(index + 1)),
      episodes: Array.from({ length: 14 }, (_, index) => `https://alpha.test/${index + 1}.m3u8`),
      id: "100",
      posterUrl: "https://image.test/poster.jpg",
      remarks: "更新至14集",
      sourceKey: "alpha",
      sourceName: "Alpha Source",
      title: "Alpha Movie",
      year: "2026",
    }));

    const summary = await checkAllHistoryUpdates({
      cacheStore,
      detailFetcher,
      historyStore,
      now: () => 1768535315661,
      videoSourceStore: createVideoSourceStore(),
    });

    expect(summary).toMatchObject({
      checked: 2,
      errors: 0,
      skipped: 0,
      updated: 2,
      users: 2,
    });
    expect(detailFetcher).toHaveBeenCalledTimes(1);
    expect(historyStore.state.playback_progress.find((r) => r.user_id === "user-1")).toMatchObject({
      original_episodes: 14,
    });
    expect(historyStore.state.playback_progress.find((r) => r.user_id === "user-2")).toMatchObject({
      original_episodes: 14,
    });
  });
});
