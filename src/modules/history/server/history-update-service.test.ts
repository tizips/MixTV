import { describe, expect, it, vi } from "vitest";
import { countHistoryUpdates } from "./history-update-service";
import { createFakePgDb } from "../../../../tests/helpers/fake-pg-db";

function createHistoryRow(resourceId: string, overrides: Record<string, unknown> = {}) {
  return {
    user_id: "user-1",
    source: "alpha",
    resource_id: resourceId,
    cover: "https://example.com/poster.jpg",
    douban_id: 1,
    search_index: null,
    play_episodes: 1,
    original_episodes: 1,
    play_time: 120,
    remarks: "",
    save_time: Date.now(),
    search_title: "test",
    source_name: "测试源",
    title: "测试剧集",
    total_time: 240,
    year: "2026",
    ...overrides,
  };
}

describe("countHistoryUpdates", () => {
  it("counts only stored history items whose saved total is newer than the original total", async () => {
    const historyStore = createFakePgDb({
      playback_progress: [
        createHistoryRow("movie-1", { original_episodes: 3, play_episodes: 1 }),
        createHistoryRow("movie-2", { original_episodes: 4, play_episodes: 2, save_time: Date.now() - 31 * 24 * 60 * 60 * 1000 }),
        createHistoryRow("movie-3", { original_episodes: 4, play_episodes: 4 }),
      ],
    });

    const detailFetcher = vi.fn(async () => {
      throw new Error("detail fetch should not run when counting stored update data");
    });

    const result = await countHistoryUpdates("user-1", {
      detailFetcher: detailFetcher as never,
      historyStore,
    });

    expect(result).toEqual({ history: 2 });
    expect(detailFetcher).not.toHaveBeenCalled();
  });
});
