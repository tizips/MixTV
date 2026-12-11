import { describe, expect, it, vi } from "vitest";
import {
  getConfigFilesContent,
  runConfigFilesSubscriptionAutoUpdate,
  saveConfigFilesSubscriptionPull,
} from "./config-files-service";
import { createFakePgDb } from "../../../../tests/helpers/fake-pg-db";

describe("runConfigFilesSubscriptionAutoUpdate", () => {
  it("skips the update when auto update is disabled", async () => {
    const store = createFakePgDb({
      app_configs: [
        {
          key: "config_subscription",
          value: {
            autoUpdate: false,
            updatedAt: "2026-05-15T10:20:30.000Z",
            url: "https://example.com/sub.json",
          },
          updated_at: "2026-05-15T10:20:30.000Z",
        },
      ],
    });
    const fetchMock = vi.fn();
    const videoSourceStore = createFakePgDb();

    const result = await runConfigFilesSubscriptionAutoUpdate(store, fetchMock as never, videoSourceStore);

    expect(result).toEqual({
      subscription: {
        autoUpdate: false,
        updatedAt: "2026-05-15T10:20:30.000Z",
        url: "https://example.com/sub.json",
      },
      updated: false,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("pulls the subscription when auto update is enabled", async () => {
    const store = createFakePgDb({
      app_configs: [
        {
          key: "config_subscription",
          value: {
            autoUpdate: true,
            updatedAt: "2026-05-15T10:20:30.000Z",
            url: "https://example.com/sub.json",
          },
          updated_at: "2026-05-15T10:20:30.000Z",
        },
      ],
    });
    const fetchMock = vi.fn(async () => ({
      ok: true,
      text: async () => JSON.stringify({ api_site: {} }),
    }));
    const videoSourceStore = createFakePgDb();

    const result = await runConfigFilesSubscriptionAutoUpdate(store, fetchMock as never, videoSourceStore);

    expect(fetchMock).toHaveBeenCalledWith("https://example.com/sub.json", {
      headers: { Accept: "application/json, text/plain;q=0.9, */*;q=0.8" },
    });
    await expect(getConfigFilesContent(store)).resolves.toEqual({
      content: JSON.stringify({ api_site: {} }),
      updatedAt: expect.any(String),
    });
    expect(result.updated).toBe(true);
    expect(result.subscription.autoUpdate).toBe(true);
    expect(result.subscription.url).toBe("https://example.com/sub.json");
    expect(result.subscription.updatedAt).toEqual(expect.any(String));
  });

  it("preserves existing video source weights when pulling a subscription update", async () => {
    const store = createFakePgDb();
    const videoSourceStore = createFakePgDb({
      video_sources: [
        {
          adult: false,
          api_url: "https://old-dytt.test/api",
          key: "dyttzyapi.com",
          name: "Old Name",
          no: 10,
          status: "enabled",
          type: "normal",
          updated_at: "2026-05-15T00:00:00.000Z",
          validity: "valid",
          weight: 99,
        },
      ],
    });
    const fetchMock = vi.fn(async () => ({
      ok: true,
      text: async () =>
        JSON.stringify({
          api_site: {
            "dyttzyapi.com": {
              api: "https://new-dytt.test/api",
              name: "🎬电影天堂",
              weight: 10,
            },
            "brand-new.com": {
              api: "https://brand-new.test/api",
              name: "Brand New",
            },
          },
        }),
    }));

    await saveConfigFilesSubscriptionPull(
      "https://example.com/sub.json",
      store,
      fetchMock as never,
      videoSourceStore,
    );

    expect(videoSourceStore.state.video_sources).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: "dyttzyapi.com",
          name: "🎬电影天堂",
          api_url: "https://new-dytt.test/api",
          no: 1,
          weight: 99,
        }),
        expect.objectContaining({
          key: "brand-new.com",
          name: "Brand New",
          api_url: "https://brand-new.test/api",
          no: 2,
          weight: 50,
        }),
      ]),
    );
  });
});
