import { describe, expect, it, vi } from "vitest";
import {
  batchUpdateVideoSources,
  checkVideoSourceValidities,
  createVideoSource,
  deleteVideoSource,
  getVideoSources,
  syncVideoSourcesFromConfigContent,
  updateVideoSource,
} from "@/modules/admin/server/video-source-service";
import { createFakePgDb } from "../../helpers/fake-pg-db";

describe("video source service", () => {
  it("returns no default video sources before any sources are saved", async () => {
    const store = createFakePgDb();

    await expect(getVideoSources(store)).resolves.toEqual({ sources: [], updatedAt: null });
  });

  it("reads stored video sources without id property", async () => {
    const store = createFakePgDb({
      video_sources: [
        {
          adult: false,
          api_url: "https://legacy.test/api",
          key: "legacy",
          name: "Legacy Source",
          no: 1,
          status: "enabled",
          type: "normal",
          updated_at: null,
          validity: "valid",
          weight: 10,
        },
      ],
    });

    const data = await getVideoSources(store);

    expect(data.sources[0]).not.toHaveProperty("id");
    expect(data.sources[0]).toMatchObject({ key: "legacy", name: "Legacy Source" });
  });

  it("sorts video sources by subscription number first and moves zero numbers last", async () => {
    const store = createFakePgDb({
      video_sources: [
        {
          adult: false,
          api_url: "https://disabled.test/api",
          key: "disabled",
          name: "Disabled",
          no: 0,
          status: "enabled",
          type: "normal",
          updated_at: null,
          validity: "valid",
          weight: 1,
        },
        {
          adult: false,
          api_url: "https://first.test/api",
          key: "first",
          name: "First",
          no: 1,
          status: "enabled",
          type: "normal",
          updated_at: null,
          validity: "valid",
          weight: 99,
        },
        {
          adult: false,
          api_url: "https://second.test/api",
          key: "second",
          name: "Second",
          no: 2,
          status: "enabled",
          type: "normal",
          updated_at: null,
          validity: "valid",
          weight: 2,
        },
        {
          adult: false,
          api_url: "https://unnumbered.test/api",
          key: "unnumbered",
          name: "Unnumbered",
          no: 0,
          status: "enabled",
          type: "normal",
          updated_at: null,
          validity: "valid",
          weight: 1,
        },
      ],
    });

    const data = await getVideoSources(store);

    expect(data.sources.map((source) => source.key)).toEqual(["first", "second", "disabled", "unnumbered"]);
  });

  it("creates, updates, batch updates, and deletes video sources", async () => {
    const store = createFakePgDb();
    const created = await createVideoSource(
      {
        adult: false,
        apiUrl: " https://source.test/api ",
        key: "new-source",
        name: " New Source ",
        status: "enabled",
        type: "normal",
        weight: 150,
      },
      store,
    );

    expect(created).not.toHaveProperty("id");
    expect(created.key).toBe("new-source");
    expect(created.weight).toBe(99);
    expect(created.validity).toBe("warning");

    const updated = await updateVideoSource(created.key, { status: "disabled", weight: 10 }, store);
    expect(updated.sources.find((source) => source.key === created.key)?.status).toBe("disabled");

    const batched = await batchUpdateVideoSources(
      {
        action: "enable",
        keys: [created.key],
      },
      store,
    );
    expect(batched.sources.find((source) => source.key === created.key)?.status).toBe("enabled");

    await expect(updateVideoSource(created.key, { key: "renamed-source" }, store)).rejects.toThrow(
      "source key cannot be changed.",
    );

    const deleted = await deleteVideoSource(created.key, store);
    expect(deleted.sources.some((source) => source.key === created.key)).toBe(false);
    await expect(getVideoSources(store)).resolves.toEqual(deleted);
  });

  it("checks every stored video source with one keyword and persists each validity result", async () => {
    const store = createFakePgDb({
      video_sources: [
        {
          adult: false,
          api_url: "https://alpha.test/api",
          key: "alpha",
          name: "Alpha",
          no: 1,
          status: "enabled",
          type: "normal",
          updated_at: null,
          validity: "warning",
          weight: 10,
        },
        {
          adult: false,
          api_url: "https://beta.test/api",
          key: "beta",
          name: "Beta",
          no: 2,
          status: "enabled",
          type: "normal",
          updated_at: null,
          validity: "warning",
          weight: 10,
        },
      ],
    });
    const events: Array<{ key: string; validity: "valid" | "invalid" }> = [];
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ list: [{ vod_name: "Alpha Movie" }] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ list: [] }), { status: 200 }));

    const checked = await checkVideoSourceValidities(
      { keyword: "movie" },
      {
        fetcher,
        onResult: (result) => events.push({ key: result.key, validity: result.validity }),
        store,
      },
    );

    expect(fetcher).toHaveBeenNthCalledWith(1, "https://alpha.test/api?wd=movie", expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect(fetcher).toHaveBeenNthCalledWith(2, "https://beta.test/api?wd=movie", expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect(events).toEqual([
      { key: "alpha", validity: "valid" },
      { key: "beta", validity: "invalid" },
    ]);
    expect(checked.sources.find((source) => source.key === "alpha")?.validity).toBe("valid");
    expect(checked.sources.find((source) => source.key === "beta")?.validity).toBe("invalid");
  });

  it("deletes invalid video sources when configured to remove failed checks", async () => {
    const store = createFakePgDb({
      video_sources: [
        {
          adult: false,
          api_url: "https://alpha.test/api",
          key: "alpha",
          name: "Alpha",
          no: 1,
          status: "enabled",
          type: "normal",
          updated_at: null,
          validity: "warning",
          weight: 10,
        },
        {
          adult: false,
          api_url: "https://beta.test/api",
          key: "beta",
          name: "Beta",
          no: 2,
          status: "enabled",
          type: "normal",
          updated_at: null,
          validity: "warning",
          weight: 10,
        },
      ],
    });
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ list: [{ vod_name: "Alpha Movie" }] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ list: [] }), { status: 200 }));

    const checked = await checkVideoSourceValidities(
      { keyword: "movie" },
      {
        fetcher,
        removeInvalidSources: true,
        store,
      },
    );

    expect(checked.sources.map((source) => source.key)).toEqual(["alpha"]);
    expect(store.state.video_sources.map((source) => source.key)).toEqual(["alpha"]);
  });

  it("syncs config api_site entries into video sources without changing existing source flags", async () => {
    const store = createFakePgDb({
      video_sources: [
        {
          adult: true,
          api_url: "https://old.test/api",
          key: "alpha",
          name: "Old Alpha",
          no: 8,
          status: "disabled",
          type: "short-drama",
          updated_at: "2026-05-14T00:00:00.000Z",
          validity: "valid",
          weight: 88,
        },
        {
          adult: false,
          api_url: "https://removed.test/api",
          key: "removed",
          name: "Removed",
          no: 9,
          status: "enabled",
          type: "normal",
          updated_at: "2026-05-14T00:00:00.000Z",
          validity: "valid",
          weight: 1,
        },
      ],
    });

    const synced = await syncVideoSourcesFromConfigContent(
      JSON.stringify({
        api_site: {
          alpha: {
            api: " https://new.test/api ",
            name: " New Alpha ",
          },
          beta: {
            api: "https://beta.test/api",
            name: "🔞 Beta",
          },
        },
      }),
      store,
    );

    expect(synced.sources.find((source) => source.key === "alpha")).toMatchObject({
      adult: true,
      apiUrl: "https://new.test/api",
      key: "alpha",
      name: "New Alpha",
      no: 1,
      status: "disabled",
      type: "short-drama",
      updatedAt: "2026-05-14T00:00:00.000Z",
      validity: "valid",
      weight: 88,
    });
    expect(synced.sources.find((source) => source.key === "beta")).toMatchObject({
      adult: true,
      apiUrl: "https://beta.test/api",
      key: "beta",
      name: "🔞 Beta",
      no: 2,
      status: "enabled",
      type: "normal",
      validity: "warning",
      weight: 50,
    });
    expect(synced.sources.find((source) => source.key === "removed")).toMatchObject({
      key: "removed",
      no: 0,
    });
  });

  it("never overwrites existing source weight during config sync even if api_site includes weight", async () => {
    const store = createFakePgDb({
      video_sources: [
        {
          adult: false,
          api_url: "https://old.test/api",
          key: "dyttzyapi.com",
          name: "Old Name",
          no: 5,
          status: "enabled",
          type: "normal",
          updated_at: "2026-05-14T00:00:00.000Z",
          validity: "valid",
          weight: 99,
        },
      ],
    });

    const synced = await syncVideoSourcesFromConfigContent(
      JSON.stringify({
        api_site: {
          "dyttzyapi.com": {
            api: "https://new.test/api",
            name: "🎬电影天堂",
            weight: 10,
          },
        },
      }),
      store,
    );

    expect(synced.sources.find((source) => source.key === "dyttzyapi.com")).toMatchObject({
      apiUrl: "https://new.test/api",
      name: "🎬电影天堂",
      no: 1,
      weight: 99,
    });
    expect(store.state.video_sources[0]).toMatchObject({
      key: "dyttzyapi.com",
      weight: 99,
    });

    const insertSqlCalls = store.queryMock.mock.calls
      .map(([sql]) => String(sql))
      .filter((sql) => sql.startsWith("INSERT INTO video_sources"));
    expect(insertSqlCalls.length).toBeGreaterThan(0);
    for (const sql of insertSqlCalls) {
      expect(sql).not.toContain("weight = EXCLUDED.weight");
    }
  });
});
