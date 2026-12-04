import { describe, expect, it } from "vitest";
import { listPlaybackHistory } from "@/modules/history/server/history-service";
import { savePlaybackProgress } from "./playback-progress-service";
import { createFakePgDb } from "../../../../tests/helpers/fake-pg-db";

function createVideoSourceStore() {
  return createFakePgDb({
    video_sources: [
      {
        adult: false,
        api_url: "https://example.com/api",
        key: "alpha",
        name: "测试源",
        no: 1,
        status: "enabled",
        type: "normal",
        validity: "valid",
        weight: 1,
        updated_at: null,
      },
    ],
  });
}

describe("playback progress storage", () => {
  it("stores index on saved playback progress records", async () => {
    const store = createFakePgDb();

    const result = await savePlaybackProgress(
      {
        id: "resource-1",
        play_episodes: 3,
        play_time: 180,
        source: "alpha",
        total_time: 240,
      },
      {
        detailFetcher: async () =>
          ({
            className: "电视剧",
            episodes: [{}, {}, {}],
            posterUrl: "https://example.com/poster.jpg",
            remarks: "",
            sourceName: "测试源",
            title: "测试剧集",
            typeName: "电视剧",
            year: "2026",
          }) as never,
        now: () => 123456789,
        store,
        userId: "user-1",
        videoSourceStore: createVideoSourceStore(),
      },
    );

    expect(store.state.playback_progress).toHaveLength(1);
    expect(store.state.playback_progress[0]).toMatchObject({
      user_id: "user-1",
      source: "alpha",
      resource_id: "resource-1",
      search_index: "2026:tv:测试剧集",
      play_episodes: 3,
      source_name: "测试源",
      title: "测试剧集",
      year: "2026",
    });
    expect(result.index).toBe("2026:tv:测试剧集");
  });

  it("reads playback history records without index", async () => {
    const store = createFakePgDb({
      playback_progress: [
        {
          user_id: "user-1",
          source: "alpha",
          resource_id: "resource-1",
          cover: "https://example.com/poster.jpg",
          douban_id: 0,
          search_index: null,
          original_episodes: 3,
          play_episodes: 1,
          play_time: 0,
          remarks: "",
          save_time: 123456789,
          search_title: "",
          source_name: "测试源",
          title: "测试剧集",
          total_time: 240,
          year: "2026",
        },
      ],
    });

    const history = await listPlaybackHistory("user-1", { store });

    expect(history).toHaveLength(1);
    expect(history[0].id).toBe("resource-1");
    expect(history[0].source).toBe("alpha");
    expect(history[0].title).toBe("测试剧集");
    expect(history[0].index).toBeUndefined();
  });

  it("reads BigInt save_time returned as strings from pg", async () => {
    const store = createFakePgDb({
      playback_progress: [
        {
          user_id: "user-1",
          source: "alpha",
          resource_id: "resource-1",
          cover: "https://example.com/poster.jpg",
          douban_id: 0,
          search_index: null,
          original_episodes: 3,
          play_episodes: 2,
          play_time: 0,
          remarks: "",
          save_time: "123456789" as unknown as number,
          search_title: "",
          source_name: "测试源",
          title: "测试剧集",
          total_time: 240,
          year: "2026",
        },
      ],
    });

    const history = await listPlaybackHistory("user-1", { store });

    expect(history).toHaveLength(1);
    expect(history[0].play_episodes).toBe(2);
    expect(history[0].save_time).toBe(123456789);
    expect(history[0].index).toBeUndefined();
  });
});
