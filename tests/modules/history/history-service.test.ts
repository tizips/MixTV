import { describe, expect, it } from "vitest";
import {
  deleteHistoryPlaybackProgress,
  getPlaybackHistoryItem,
  listPlaybackHistory,
} from "@/modules/history/server/history-service";
import { createFakePgDb } from "../../helpers/fake-pg-db";

describe("history service", () => {
  it("lists playback history ordered by most recent save time", async () => {
    const store = createFakePgDb({
      playback_progress: [
        {
          user_id: "user-1",
          source: "alpha",
          resource_id: "100",
          cover: "https://image.test/one.jpg",
          douban_id: 0,
          search_index: null,
          original_episodes: 12,
          play_time: 1061,
          play_episodes: 2,
          remarks: "更新至12集",
          save_time: 1768471200000,
          search_title: "",
          source_name: "Alpha",
          title: "Alpha Movie",
          total_time: 1247,
          year: "2026",
        },
        {
          user_id: "user-1",
          source: "beta",
          resource_id: "200",
          cover: "https://image.test/two.jpg",
          douban_id: 0,
          search_index: null,
          original_episodes: 8,
          play_time: 25,
          play_episodes: 1,
          remarks: "更新至8集",
          save_time: 1768535315661,
          search_title: "",
          source_name: "Beta",
          title: "Beta Movie",
          total_time: 900,
          year: "2025",
        },
      ],
    });

    await expect(listPlaybackHistory("user-1", { store })).resolves.toEqual([
      expect.objectContaining({ id: "200", source: "beta", title: "Beta Movie" }),
      expect.objectContaining({ id: "100", source: "alpha", title: "Alpha Movie" }),
    ]);
  });

  it("gets one playback history item by source and id", async () => {
    const store = createFakePgDb({
      playback_progress: [
        {
          user_id: "user-1",
          source: "alpha",
          resource_id: "100",
          cover: "https://image.test/one.jpg",
          douban_id: 0,
          search_index: "2026:movie:alpha movie",
          original_episodes: 12,
          play_time: 1061,
          play_episodes: 2,
          remarks: "更新至12集",
          save_time: 1768471200000,
          search_title: "",
          source_name: "Alpha",
          title: "Alpha Movie",
          total_time: 1247,
          year: "2026",
        },
      ],
    });

    await expect(
      getPlaybackHistoryItem("user-1", { id: "100", source: "alpha" }, { store }),
    ).resolves.toEqual(
      expect.objectContaining({
        id: "100",
        index: "2026:movie:alpha movie",
        source: "alpha",
        title: "Alpha Movie",
      }),
    );
    await expect(
      getPlaybackHistoryItem("user-1", { id: "missing", source: "alpha" }, { store }),
    ).resolves.toBeNull();
  });

  it("deletes a history entry and returns the remaining list", async () => {
    const store = createFakePgDb({
      playback_progress: [
        {
          user_id: "user-1",
          source: "alpha",
          resource_id: "100",
          cover: "https://image.test/one.jpg",
          douban_id: 0,
          search_index: null,
          original_episodes: 12,
          play_time: 1061,
          play_episodes: 2,
          remarks: "更新至12集",
          save_time: 1768471200000,
          search_title: "",
          source_name: "Alpha",
          title: "Alpha Movie",
          total_time: 1247,
          year: "2026",
        },
        {
          user_id: "user-1",
          source: "beta",
          resource_id: "200",
          cover: "https://image.test/two.jpg",
          douban_id: 0,
          search_index: null,
          original_episodes: 8,
          play_time: 25,
          play_episodes: 1,
          remarks: "更新至8集",
          save_time: 1768535315661,
          search_title: "",
          source_name: "Beta",
          title: "Beta Movie",
          total_time: 900,
          year: "2025",
        },
      ],
    });

    await expect(
      deleteHistoryPlaybackProgress("user-1", { id: "200", source: "beta" }, { store }),
    ).resolves.toEqual([
      expect.objectContaining({ id: "100", source: "alpha", title: "Alpha Movie" }),
    ]);
  });
});
