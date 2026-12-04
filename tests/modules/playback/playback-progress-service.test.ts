import { describe, expect, it, vi } from "vitest";
import type { VideoSourceResource } from "@/integrations/video-sources";
import {
  getOrCreateInitialPlaybackProgress,
  migratePlaybackProgressRecord,
  savePlaybackProgress,
  PlaybackProgressValidationError,
} from "@/modules/playback/server/playback-progress-service";
import { createFakePgDb } from "../../helpers/fake-pg-db";

function createVideoSourceStore(keys: string[] = ["alpha"]) {
  return createFakePgDb({
    video_sources: keys.map((key, index) => ({
      adult: false,
      api_url: `https://${key}.test/api`,
      key,
      name: `${key[0].toUpperCase()}${key.slice(1)} Source`,
      no: index + 1,
      status: "enabled",
      type: "normal",
      updated_at: null,
      validity: "valid",
      weight: (index + 1) * 10,
    })),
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

describe("playback progress service", () => {
  it("saves user-scoped playback progress from third-party detail data", async () => {
    const store = createFakePgDb();
    const detailFetcher = vi.fn(async () => createDetail());

    const progress = await savePlaybackProgress(
      { id: "100", play_episodes: 2, play_time: 1061, source: "alpha", total_time: 1247 },
      {
        detailFetcher,
        now: () => 1768535315661,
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
    expect(progress).toEqual({
      cover: "https://image.test/poster.jpg",
      douban_id: 0,
      id: "100",
      index: "2026:unknown:alphamovie",
      original_episodes: 3,
      play_time: 1061,
      play_episodes: 2,
      remarks: "更新至3集",
      save_time: 1768535315661,
      search_title: "",
      source: "alpha",
      source_name: "Alpha Source",
      title: "Alpha Movie",
      total_time: 1247,
      year: "2026",
    });
    expect(store.state.playback_progress[0]).toMatchObject({
      user_id: "user-1",
      source: "alpha",
      resource_id: "100",
      search_index: "2026:unknown:alphamovie",
      play_episodes: 2,
      play_time: 1061,
      total_time: 1247,
    });
  });

  it("creates zero progress when a record is missing", async () => {
    const store = createFakePgDb();

    const progress = await getOrCreateInitialPlaybackProgress(
      { detail: createDetail(), id: "100", source: "alpha" },
      { now: () => 1768535315661, store, userId: "user-1" },
    );

    expect(progress.play_episodes).toBe(1);
    expect(progress.play_time).toBe(0);
    expect(progress.total_time).toBe(0);
    expect(store.state.playback_progress[0]).toMatchObject({
      play_episodes: 1,
      play_time: 0,
      total_time: 0,
    });
  });

  it("returns existing initial progress without overwriting it", async () => {
    const store = createFakePgDb();
    await getOrCreateInitialPlaybackProgress(
      { detail: createDetail(), id: "100", source: "alpha" },
      { now: () => 1768535315661, store, userId: "user-1" },
    );

    const progress = await getOrCreateInitialPlaybackProgress(
      { detail: createDetail(), id: "100", source: "alpha" },
      { now: () => 1768535319999, store, userId: "user-1" },
    );

    expect(progress.save_time).toBe(1768535315661);
  });

  it("rejects invalid progress input", async () => {
    await expect(
      savePlaybackProgress(
        { id: "100", play_episodes: 1, play_time: -1, source: "alpha", total_time: 1247 },
        { store: createFakePgDb(), userId: "user-1", videoSourceStore: createVideoSourceStore() },
      ),
    ).rejects.toThrow(PlaybackProgressValidationError);
  });

  it("migrates playback progress to a new source and removes the old record", async () => {
    const store = createFakePgDb({
      playback_progress: [
        {
          user_id: "user-1",
          source: "alpha",
          resource_id: "80474",
          cover: "https://image.test/alpha.jpg",
          douban_id: 0,
          search_index: "2026:unknown:alphamovie",
          original_episodes: 2,
          play_time: 125,
          play_episodes: 2,
          remarks: "更新至2集",
          save_time: 1768535315661,
          search_title: "",
          source_name: "Alpha Source",
          title: "Alpha Movie",
          total_time: 1247,
          year: "2026",
        },
      ],
    });

    const progress = await migratePlaybackProgressRecord(
      { id: "90001", play_episodes: 2, play_time: 125, source: "beta", total_time: 1247 },
      {
        detail: createDetail({
          episodes: ["https://beta.test/1.m3u8", "https://beta.test/2.m3u8"],
          id: "90001",
          posterUrl: "https://image.test/beta.jpg",
          sourceKey: "beta",
          sourceName: "Beta Source",
          title: "Alpha Movie",
        }),
        now: () => 1768535319999,
        previousProgress: { id: "80474", source: "alpha" },
        store,
        userId: "user-1",
        videoSourceStore: createVideoSourceStore(["alpha", "beta"]),
      },
    );

    expect(progress.source).toBe("beta");
    expect(progress.id).toBe("90001");
    expect(store.state.playback_progress).toHaveLength(1);
    expect(store.state.playback_progress[0]).toMatchObject({
      source: "beta",
      resource_id: "90001",
      play_episodes: 2,
      play_time: 125,
      source_name: "Beta Source",
    });
  });
});
