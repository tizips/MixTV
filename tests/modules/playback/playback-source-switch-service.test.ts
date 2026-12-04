import { describe, expect, it, vi } from "vitest";
import type { VideoSourceResource } from "@/integrations/video-sources";
import { switchPlaybackSource } from "@/modules/playback/server/playback-source-switch-service";
import { createFakePgDb } from "../../helpers/fake-pg-db";

function createVideoSourceStore() {
  return createFakePgDb({
    video_sources: [
      {
        adult: false,
        api_url: "https://alpha.test/api.php/provide/vod",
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
    episodeTitles: ["第1集", "第2集", "第3集"],
    episodes: [
      "https://media.test/1.m3u8",
      "https://media.test/2.m3u8",
      "https://media.test/3.m3u8",
    ],
    id: "80474",
    posterUrl: "https://image.test/poster.jpg",
    remarks: "更新至3集",
    sourceKey: "alpha",
    sourceName: "Alpha Source",
    title: "深空彼岸",
    typeName: "动漫",
    year: "2026",
    ...overrides,
  };
}

describe("playback source switch service", () => {
  it("switches the user's progress to the new source and clamps the active episode", async () => {
    const progressStore = createFakePgDb({
      playback_progress: [
        {
          user_id: "user-1",
          source: "beta",
          resource_id: "80473",
          cover: "https://image.test/old.jpg",
          douban_id: 0,
          search_index: null,
          original_episodes: 12,
          play_time: 125,
          play_episodes: 2,
          remarks: "更新至12集",
          save_time: 1768535315661,
          search_title: "",
          source_name: "Beta Source",
          title: "深空彼岸",
          total_time: 2708,
          year: "2026",
        },
      ],
    });
    const cacheStore = createFakePgDb();
    const detailFetcher = vi.fn(async () => createDetail());

    const result = await switchPlaybackSource(
      {
        current: { id: "80473", source: "beta" },
        play_episodes: 5,
        play_time: 125,
        target: { id: "80474", source: "alpha" },
        total_time: 2708,
      },
      {
        cacheStore,
        detailFetcher,
        progressStore,
        userId: "user-1",
        videoSourceStore: createVideoSourceStore(),
      },
    );

    expect(detailFetcher).toHaveBeenCalledWith(
      expect.objectContaining({ key: "alpha", name: "Alpha Source" }),
      "80474",
      {},
    );
    expect(detailFetcher).toHaveBeenCalledTimes(1);
    expect(result.progress).toMatchObject({
      id: "80474",
      play_episodes: 3,
      play_time: 125,
      source: "alpha",
      total_time: 2708,
    });
    expect(result.sources).toHaveLength(3);
    expect(progressStore.state.playback_progress).toHaveLength(1);
    expect(progressStore.state.playback_progress[0]).toMatchObject({
      source: "alpha",
      resource_id: "80474",
    });
  });

  it("moves an existing favorite to the switched source", async () => {
    const progressStore = createFakePgDb();
    const favoriteStore = createFakePgDb({
      favorites: [
        {
          user_id: "user-1",
          source: "beta",
          resource_id: "80473",
          cover: "https://image.test/old.jpg",
          douban_id: 0,
          original_episodes: 12,
          search_index: null,
          remarks: "更新至12集",
          save_time: 1768535315661,
          search_title: "",
          source_name: "Beta Source",
          title: "深空彼岸",
          year: "2026",
        },
      ],
    });
    const detailFetcher = vi.fn(async () => createDetail());

    await switchPlaybackSource(
      {
        current: { id: "80473", source: "beta" },
        play_episodes: 2,
        play_time: 125,
        target: { id: "80474", source: "alpha" },
        total_time: 2708,
      },
      {
        cacheStore: createFakePgDb(),
        detailFetcher,
        favoriteStore,
        progressStore,
        userId: "user-1",
        videoSourceStore: createVideoSourceStore(),
      },
    );

    expect(favoriteStore.state.favorites).toHaveLength(1);
    expect(favoriteStore.state.favorites[0]).toMatchObject({
      source: "alpha",
      resource_id: "80474",
      cover: "https://image.test/poster.jpg",
      original_episodes: 3,
      source_name: "Alpha Source",
      title: "深空彼岸",
    });
  });
});
