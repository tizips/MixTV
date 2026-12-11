import { describe, expect, it, vi } from "vitest";
import type { VideoSourceResource } from "@/integrations/video-sources";
import { getPlaybackSources } from "@/modules/playback/server/playback-source-service";
import { createPlaybackSourcesCacheKey } from "@/modules/playback/server/playback-cache";
import { createFakePgDb } from "../../helpers/fake-pg-db";

function createSourceStore(
  sources: Array<{
    apiUrl: string;
    key: string;
    name: string;
    no: number;
  }> = [
    {
      apiUrl: "https://alpha.test/api.php/provide/vod",
      key: "alpha",
      name: "Alpha Source",
      no: 1,
    },
  ],
) {
  return createFakePgDb({
    video_sources: sources.map((source) => ({
      adult: false,
      api_url: source.apiUrl,
      key: source.key,
      name: source.name,
      no: source.no,
      status: "enabled",
      type: "normal",
      updated_at: null,
      validity: "valid",
      weight: 10,
    })),
  });
}

function createSiteConfigStore(showAdultContent = false) {
  return createFakePgDb({
    app_configs: [
      {
        key: "site",
        value: {
          enableKeywordFilter: true,
          enableStreamingSearch: true,
          showAdultContent,
        },
        updated_at: null,
      },
    ],
  });
}

function createDetail(overrides: Partial<VideoSourceResource> = {}): VideoSourceResource {
  return {
    description: "detail",
    episodeTitles: ["第1集", "第2集"],
    episodes: ["https://media.test/1.m3u8", "https://media.test/2.m3u8"],
    id: "80474",
    posterUrl: "https://image.test/poster.jpg",
    remarks: "更新至2集",
    sourceKey: "alpha",
    sourceName: "Alpha Source",
    title: "深空彼岸",
    typeName: "动漫",
    year: "2026",
    ...overrides,
  };
}

async function waitForMockCallCount(mock: ReturnType<typeof vi.fn>, count: number) {
  for (let attempts = 0; attempts < 20; attempts += 1) {
    if (mock.mock.calls.length >= count) {
      return;
    }

    await Promise.resolve();
  }
}

describe("playback source service", () => {
  it("uses cached playback sources by index before loading live data", async () => {
    const siteConfigStore = createSiteConfigStore(false);
    const videoSourceStore = createSourceStore();
    const cacheStore = createFakePgDb({
      playback_sources_cache: [
        {
          cache_key: createPlaybackSourcesCacheKey("2026:anime:深空彼岸"),
          source_key: "alpha",
          sort_order: 0,
          payload: {
            id: "80474",
            key: "alpha",
            name: "Alpha Source",
            order: 0,
            ping: 123,
            probe_url: "https://alpha.test/api.php/provide/vod",
            quality: "1080P",
            source_name: "Alpha Source",
            total_episodes: 2,
          },
          expires_at: new Date(Date.now() + 3600_000).toISOString(),
        },
      ],
    });
    const onStart = vi.fn();
    const onResult = vi.fn();
    const searcher = vi.fn();
    const detailFetcher = vi.fn();

    const summary = await getPlaybackSources(
      { index: "2026:anime:深空彼岸", keyword: "深空彼岸" },
      {
        cacheStore,
        detailFetcher,
        onResult,
        onStart,
        searcher,
        siteConfigStore,
        videoSourceStore,
      },
    );

    expect(cacheStore.queryMock).toHaveBeenCalledWith(
      expect.stringContaining("FROM playback_sources_cache"),
      [createPlaybackSourcesCacheKey("2026:anime:深空彼岸")],
    );
    expect(siteConfigStore.queryMock).not.toHaveBeenCalled();
    expect(videoSourceStore.queryMock).not.toHaveBeenCalled();
    expect(searcher).not.toHaveBeenCalled();
    expect(detailFetcher).not.toHaveBeenCalled();
    expect(onStart).toHaveBeenCalledWith({ total: 1 });
    expect(onResult).toHaveBeenCalledWith({
      id: "80474",
      key: "alpha",
      name: "Alpha Source",
      probe_url: "https://alpha.test/api.php/provide/vod",
      quality: "1080P",
      source_name: "Alpha Source",
      total_episodes: 2,
    });
    expect(summary).toEqual({ completed: 1, total: 1 });
  });

  it("uses cached detail first and skips live source lookup", async () => {
    const futureExpiresAt = new Date(Date.now() + 3600_000).toISOString();
    const indexStore = createFakePgDb({
      media_search_cache: [
        {
          search_index: "2026:anime:深空彼岸",
          resource_key: "alpha",
          resource_id: "80474",
          name: "Alpha Source",
          quality: "1080P",
          total_episodes: 0,
          expires_at: futureExpiresAt,
        },
      ],
    });
    const cacheStore = createFakePgDb({
      playback_detail_cache: [
        {
          source_key: "alpha",
          resource_id: "80474",
          payload: {
            total_episodes: 2,
            id: "80474",
            idx: "",
            key: "alpha",
            cover: "https://image.test/poster.jpg",
            source: "Alpha Source",
            title: "深空彼岸",
            year: "2026",
            remarks: "更新至2集",
            tag: "动漫",
            episodes: ["https://media.test/1.m3u8", "https://media.test/2.m3u8"],
            description: "detail",
          },
          expires_at: futureExpiresAt,
        },
      ],
    });
    const searcher = vi.fn();
    const detailFetcher = vi.fn();
    const onResult = vi.fn();

    const summary = await getPlaybackSources(
      { index: "2026:anime:深空彼岸", keyword: "深空彼岸" },
      {
        cacheStore,
        detailFetcher,
        indexCacheStore: indexStore,
        onResult,
        qualityProber: vi.fn(async () => undefined),
        searcher,
        siteConfigStore: createSiteConfigStore(false),
        videoSourceStore: createSourceStore(),
      },
    );

    expect(searcher).not.toHaveBeenCalled();
    expect(detailFetcher).not.toHaveBeenCalled();
    expect(onResult).toHaveBeenCalledWith({
      id: "80474",
      key: "alpha",
      name: "Alpha Source",
      probe_url: "https://alpha.test/api.php/provide/vod",
      quality: "1080P",
      source_name: "Alpha Source",
      total_episodes: 2,
    });
    expect(summary).toEqual({ completed: 1, total: 1 });
  });

  it("uses cached source search entries with episode counts before loading live details", async () => {
    const indexStore = createFakePgDb({
      media_search_cache: [
        {
          search_index: "2026:anime:深空彼岸",
          resource_key: "alpha",
          resource_id: "80474",
          name: "Alpha Source",
          quality: "1080P",
          total_episodes: 2,
          expires_at: new Date(Date.now() + 3600_000).toISOString(),
        },
      ],
    });
    const cacheStore = createFakePgDb();
    const searcher = vi.fn();
    const detailFetcher = vi.fn();
    const onResult = vi.fn();

    const summary = await getPlaybackSources(
      { index: "2026:anime:深空彼岸", keyword: "深空彼岸" },
      {
        cacheStore,
        detailFetcher,
        indexCacheStore: indexStore,
        onResult,
        qualityProber: vi.fn(async () => undefined),
        searcher,
        siteConfigStore: createSiteConfigStore(false),
        videoSourceStore: createSourceStore(),
      },
    );

    expect(searcher).not.toHaveBeenCalled();
    expect(detailFetcher).not.toHaveBeenCalled();
    expect(onResult).toHaveBeenCalledWith({
      id: "80474",
      key: "alpha",
      name: "Alpha Source",
      probe_url: "https://alpha.test/api.php/provide/vod",
      quality: "1080P",
      source_name: "Alpha Source",
      total_episodes: 2,
    });
    expect(summary).toEqual({ completed: 1, total: 1 });
  });

  it("removes a source from both caches when third-party lookup misses", async () => {
    const futureExpiresAt = new Date(Date.now() + 3600_000).toISOString();
    const indexStore = createFakePgDb({
      media_search_cache: [
        {
          search_index: "2026:anime:深空彼岸",
          resource_key: "alpha",
          resource_id: "80474",
          name: "Alpha Source",
          quality: "1080P",
          total_episodes: 0,
          expires_at: futureExpiresAt,
        },
      ],
    });
    const cacheStore = createFakePgDb({
      playback_detail_cache: [
        {
          source_key: "alpha",
          resource_id: "80474",
          payload: { invalid: true },
          expires_at: futureExpiresAt,
        },
      ],
    });
    const detailFetcher = vi.fn(async () => {
      throw new Error("Video source detail response is empty.");
    });

    const summary = await getPlaybackSources(
      { index: "2026:anime:深空彼岸", keyword: "深空彼岸" },
      {
        cacheStore,
        detailFetcher,
        indexCacheStore: indexStore,
        siteConfigStore: createSiteConfigStore(false),
        videoSourceStore: createSourceStore(),
      },
    );

    expect(summary).toEqual({ completed: 0, total: 1 });
    expect(indexStore.state.media_search_cache).toEqual([]);
    expect(cacheStore.state.playback_detail_cache).toEqual([]);
  });

  it("does not expose server-side ping when cached source entries still need live detail lookup", async () => {
    const indexStore = createFakePgDb({
      media_search_cache: [
        {
          search_index: "2026:anime:深空彼岸",
          resource_key: "alpha",
          resource_id: "80474",
          name: "Alpha Source",
          quality: "1080P",
          total_episodes: 0,
          expires_at: new Date(Date.now() + 3600_000).toISOString(),
        },
      ],
    });
    const cacheStore = createFakePgDb();
    const detailFetcher = vi.fn(async () => createDetail());
    const onResult = vi.fn();

    const summary = await getPlaybackSources(
      { index: "2026:anime:深空彼岸", keyword: "深空彼岸" },
      {
        cacheStore,
        detailFetcher,
        indexCacheStore: indexStore,
        onResult,
        qualityProber: vi.fn(async () => undefined),
        siteConfigStore: createSiteConfigStore(false),
        videoSourceStore: createSourceStore(),
      },
    );

    expect(detailFetcher).toHaveBeenCalledOnce();
    expect(onResult.mock.calls[0]?.[0]).not.toHaveProperty("ping");
    expect(onResult.mock.calls[0]?.[0]).toHaveProperty("probe_url", "https://alpha.test/api.php/provide/vod");
    expect(summary).toEqual({ completed: 1, total: 1 });
  });

  it("falls back to live source search when the index cache is missing", async () => {
    const indexStore = createFakePgDb();
    const cacheStore = createFakePgDb();
    const searcher = vi.fn(async () => [
      createDetail({
        id: "wrong-80474",
        title: "错误标题",
      }),
      createDetail(),
    ]);
    const detailFetcher = vi.fn(async (_source, id: string) => createDetail({ id }));
    const onResult = vi.fn();

    const summary = await getPlaybackSources(
      { index: "2026:anime:深空彼岸", keyword: "深空彼岸" },
      {
        cacheStore,
        detailFetcher,
        indexCacheStore: indexStore,
        onResult,
        qualityProber: vi.fn(async () => undefined),
        searcher,
        siteConfigStore: createSiteConfigStore(false),
        videoSourceStore: createSourceStore(),
      },
    );

    expect(searcher).toHaveBeenCalledOnce();
    expect(searcher).toHaveBeenCalledWith(
      expect.objectContaining({ key: "alpha" }),
      "深空彼岸",
      {},
    );
    expect(detailFetcher).toHaveBeenCalledWith(
      expect.objectContaining({ key: "alpha" }),
      "80474",
      {},
    );
    expect(onResult.mock.calls[0]?.[0]).not.toHaveProperty("ping");
    expect(onResult.mock.calls[0]?.[0]).toHaveProperty("probe_url", "https://alpha.test/api.php/provide/vod");
    expect(cacheStore.state.playback_detail_cache[0]).toMatchObject({
      source_key: "alpha",
      resource_id: "80474",
    });
    expect(indexStore.state.media_search_cache[0]).toMatchObject({
      search_index: "2026:anime:深空彼岸",
      resource_key: "alpha",
      resource_id: "80474",
    });
    expect(summary).toEqual({ completed: 1, total: 1 });
  });

  it("loads live playback sources three at a time", async () => {
    const indexStore = createFakePgDb();
    const cacheStore = createFakePgDb();
    const sources = [
      { apiUrl: "https://alpha.test/api.php/provide/vod", key: "alpha", name: "Alpha Source", no: 1 },
      { apiUrl: "https://beta.test/api.php/provide/vod", key: "beta", name: "Beta Source", no: 2 },
      { apiUrl: "https://gamma.test/api.php/provide/vod", key: "gamma", name: "Gamma Source", no: 3 },
      { apiUrl: "https://delta.test/api.php/provide/vod", key: "delta", name: "Delta Source", no: 4 },
    ];
    const resolvers: Array<() => void> = [];
    let activeLookups = 0;
    let maxActiveLookups = 0;
    const searcher = vi.fn(async (source: { key: string; name: string }) => {
      activeLookups += 1;
      maxActiveLookups = Math.max(maxActiveLookups, activeLookups);

      await new Promise<void>((resolve) => {
        resolvers.push(() => {
          activeLookups -= 1;
          resolve();
        });
      });

      return [createDetail({
        id: `${source.key}-80474`,
        sourceKey: source.key,
        sourceName: source.name,
      })];
    });
    const detailFetcher = vi.fn(async (source: { key: string; name: string }, id: string) => createDetail({
      id,
      sourceKey: source.key,
      sourceName: source.name,
    }));

    const summaryPromise = getPlaybackSources(
      { index: "2026:anime:深空彼岸", keyword: "深空彼岸" },
      {
        cacheStore,
        detailFetcher,
        indexCacheStore: indexStore,
        qualityProber: vi.fn(async () => undefined),
        searcher,
        siteConfigStore: createSiteConfigStore(false),
        videoSourceStore: createSourceStore(sources),
      },
    );

    await waitForMockCallCount(searcher, 3);

    expect(searcher).toHaveBeenCalledTimes(3);
    expect(maxActiveLookups).toBe(3);

    resolvers.shift()?.();
    await waitForMockCallCount(searcher, 4);

    expect(searcher).toHaveBeenCalledTimes(4);
    expect(maxActiveLookups).toBe(3);

    for (const resolve of resolvers.splice(0)) {
      resolve();
    }

    await expect(summaryPromise).resolves.toEqual({ completed: 4, total: 4 });
  });

  it("probes episode m3u8 quality when metadata only has vague or missing quality", async () => {
    const indexStore = createFakePgDb();
    const cacheStore = createFakePgDb();
    const searcher = vi.fn(async () => [
      createDetail({ quality: "HD" }),
    ]);
    const detailFetcher = vi.fn(async () =>
      createDetail({ quality: "HD" }),
    );
    const qualityProber = vi.fn(async () => "1080P");
    const onResult = vi.fn();

    const summary = await getPlaybackSources(
      { index: "2026:anime:深空彼岸", keyword: "深空彼岸" },
      {
        cacheStore,
        detailFetcher,
        indexCacheStore: indexStore,
        onResult,
        qualityProber,
        searcher,
        siteConfigStore: createSiteConfigStore(false),
        videoSourceStore: createSourceStore(),
      },
    );

    expect(qualityProber).toHaveBeenCalledWith("https://media.test/1.m3u8");
    expect(onResult).toHaveBeenCalledWith(
      expect.objectContaining({
        key: "alpha",
        quality: "1080P",
      }),
    );
    expect(indexStore.state.media_search_cache[0]).toMatchObject({
      resource_key: "alpha",
      quality: "1080P",
    });
    expect(summary).toEqual({ completed: 1, total: 1 });
  });

  it("emits live results and caches sources in video_sources no order even when lower-priority sources resolve first", async () => {
    const indexStore = createFakePgDb();
    const cacheStore = createFakePgDb();
    const sources = [
      { apiUrl: "https://beta.test/api.php/provide/vod", key: "beta", name: "Beta Source", no: 2 },
      { apiUrl: "https://alpha.test/api.php/provide/vod", key: "alpha", name: "Alpha Source", no: 1 },
    ];
    let resolveAlpha!: () => void;
    const alphaPending = new Promise<void>((resolve) => {
      resolveAlpha = resolve;
    });
    const searcher = vi.fn(async (source: { key: string; name: string }) => {
      if (source.key === "alpha") {
        await alphaPending;
      }

      return [createDetail({
        id: `${source.key}-80474`,
        sourceKey: source.key,
        sourceName: source.name,
      })];
    });
    const detailFetcher = vi.fn(async (source: { key: string; name: string }, id: string) => createDetail({
      id,
      sourceKey: source.key,
      sourceName: source.name,
    }));
    const onResult = vi.fn();

    const summaryPromise = getPlaybackSources(
      { index: "2026:anime:深空彼岸", keyword: "深空彼岸" },
      {
        cacheStore,
        detailFetcher,
        indexCacheStore: indexStore,
        onResult,
        qualityProber: vi.fn(async () => undefined),
        searcher,
        siteConfigStore: createSiteConfigStore(false),
        videoSourceStore: createSourceStore(sources),
      },
    );

    await waitForMockCallCount(detailFetcher, 1);
    expect(onResult).not.toHaveBeenCalled();

    resolveAlpha();

    await expect(summaryPromise).resolves.toEqual({ completed: 2, total: 2 });
    expect(onResult.mock.calls.map(([item]) => item.key)).toEqual(["alpha", "beta"]);
    expect(
      cacheStore.state.playback_sources_cache
        .slice()
        .sort((a, b) => Number(a.sort_order) - Number(b.sort_order))
        .map((row) => ({ key: row.source_key, sort_order: row.sort_order })),
    ).toEqual([
      { key: "alpha", sort_order: 0 },
      { key: "beta", sort_order: 1 },
    ]);
  });

  it("bypasses all caches and force-probes quality when refresh is true", async () => {
    const futureExpiresAt = new Date(Date.now() + 3600_000).toISOString();
    const indexStore = createFakePgDb({
      media_search_cache: [
        {
          search_index: "2026:anime:深空彼岸",
          resource_key: "alpha",
          resource_id: "80474",
          name: "Alpha Source",
          quality: "720P",
          total_episodes: 2,
          expires_at: futureExpiresAt,
        },
      ],
    });
    const cacheStore = createFakePgDb({
      playback_sources_cache: [
        {
          cache_key: createPlaybackSourcesCacheKey("2026:anime:深空彼岸"),
          source_key: "alpha",
          sort_order: 0,
          payload: {
            id: "80474",
            key: "alpha",
            name: "Alpha Source",
            order: 0,
            probe_url: "https://alpha.test/api.php/provide/vod",
            quality: "720P",
            source_name: "Alpha Source",
            total_episodes: 2,
          },
          expires_at: futureExpiresAt,
        },
      ],
      playback_detail_cache: [
        {
          source_key: "alpha",
          resource_id: "80474",
          payload: {
            total_episodes: 2,
            id: "80474",
            idx: "",
            key: "alpha",
            cover: "https://image.test/poster.jpg",
            source: "Alpha Source",
            title: "深空彼岸",
            year: "2026",
            remarks: "更新至2集",
            tag: "动漫",
            episodes: ["https://media.test/1.m3u8", "https://media.test/2.m3u8"],
            description: "detail",
          },
          expires_at: futureExpiresAt,
        },
      ],
    });
    const searcher = vi.fn(async () => [createDetail({ quality: "720P" })]);
    const detailFetcher = vi.fn(async (_source, id: string) =>
      createDetail({ id, quality: "720P" }),
    );
    const qualityProber = vi.fn(async () => "1080P");
    const onResult = vi.fn();

    const summary = await getPlaybackSources(
      { index: "2026:anime:深空彼岸", keyword: "深空彼岸" },
      {
        cacheStore,
        detailFetcher,
        indexCacheStore: indexStore,
        onResult,
        qualityProber,
        refresh: true,
        searcher,
        siteConfigStore: createSiteConfigStore(false),
        videoSourceStore: createSourceStore(),
      },
    );

    expect(searcher).toHaveBeenCalledOnce();
    expect(detailFetcher).toHaveBeenCalledOnce();
    expect(qualityProber).toHaveBeenCalledWith("https://media.test/1.m3u8");
    expect(onResult).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "80474",
        key: "alpha",
        quality: "1080P",
      }),
    );
    expect(indexStore.state.media_search_cache[0]).toMatchObject({
      resource_key: "alpha",
      quality: "1080P",
    });
    expect(cacheStore.state.playback_sources_cache[0]).toMatchObject({
      source_key: "alpha",
      payload: expect.objectContaining({ quality: "1080P" }),
    });
    expect(summary).toEqual({ completed: 1, total: 1 });
  });

  it("deletes stale playback_sources_cache when refresh finds no matching sources", async () => {
    const futureExpiresAt = new Date(Date.now() + 3600_000).toISOString();
    const indexStore = createFakePgDb();
    const cacheStore = createFakePgDb({
      playback_sources_cache: [
        {
          cache_key: createPlaybackSourcesCacheKey("2026:anime:深空彼岸"),
          source_key: "alpha",
          sort_order: 0,
          payload: {
            id: "80474",
            key: "alpha",
            name: "Alpha Source",
            order: 0,
            probe_url: "https://alpha.test/api.php/provide/vod",
            quality: "720P",
            source_name: "Alpha Source",
            total_episodes: 2,
          },
          expires_at: futureExpiresAt,
        },
      ],
    });
    const searcher = vi.fn(async () => []);

    const summary = await getPlaybackSources(
      { index: "2026:anime:深空彼岸", keyword: "深空彼岸" },
      {
        cacheStore,
        indexCacheStore: indexStore,
        refresh: true,
        searcher,
        siteConfigStore: createSiteConfigStore(false),
        videoSourceStore: createSourceStore(),
      },
    );

    expect(searcher).toHaveBeenCalledOnce();
    expect(cacheStore.state.playback_sources_cache).toEqual([]);
    expect(summary).toEqual({ completed: 0, total: 1 });
  });
});
