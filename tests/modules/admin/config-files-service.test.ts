import { describe, expect, it, vi } from "vitest";
import {
  getConfigFiles,
  getConfigFilesContent,
  getConfigFilesSubscription,
  saveConfigFilesContent,
  saveConfigFilesSubscriptionPull,
  saveConfigFilesSubscription,
} from "@/modules/admin/server/config-files-service";
import { getVideoSources } from "@/modules/admin/server/video-source-service";
import { createFakePgDb } from "../../helpers/fake-pg-db";

describe("config files service", () => {
  it("reads subscription config from app_configs", async () => {
    const store = createFakePgDb({
      app_configs: [
        {
          key: "config_subscription",
          value: {
            autoUpdate: true,
            updatedAt: "2026-05-14T00:00:00.000Z",
            url: "https://example.test/sub",
          },
          updated_at: "2026-05-14T00:00:00.000Z",
        },
      ],
    });

    await expect(getConfigFilesSubscription(store)).resolves.toEqual({
      autoUpdate: true,
      updatedAt: "2026-05-14T00:00:00.000Z",
      url: "https://example.test/sub",
    });
  });

  it("saves subscription config with the store", async () => {
    const store = createFakePgDb();

    const saved = await saveConfigFilesSubscription(
      {
        autoUpdate: true,
        url: " https://example.test/sub ",
      },
      store,
    );

    expect(saved.url).toBe("https://example.test/sub");
    expect(saved.autoUpdate).toBe(true);
    expect(saved.updatedAt).toEqual(expect.any(String));
    await expect(getConfigFilesSubscription(store)).resolves.toEqual(saved);
  });

  it("reads and saves config content and syncs video sources", async () => {
    const store = createFakePgDb({
      app_configs: [
        {
          key: "config_content",
          value: { content: "source=local", updatedAt: "2026-05-14T00:00:00.000Z" },
          updated_at: "2026-05-14T00:00:00.000Z",
        },
      ],
    });

    await expect(getConfigFilesContent(store)).resolves.toEqual({
      content: "source=local",
      updatedAt: "2026-05-14T00:00:00.000Z",
    });

    const videoSourceStore = createFakePgDb();
    const content = JSON.stringify({ api_site: { local: { api: "https://source.test/api", name: "Local" } } });
    const saved = await saveConfigFilesContent(content, store, videoSourceStore);

    expect(saved.content).toBe(content);
    await expect(getConfigFilesContent(store)).resolves.toEqual(saved);
    const sources = await getVideoSources(videoSourceStore);
    expect(sources.sources).toHaveLength(1);
    expect(sources.sources[0]).toMatchObject({ key: "local", apiUrl: "https://source.test/api" });
  });

  it("reads aggregated config file data", async () => {
    const store = createFakePgDb({
      app_configs: [
        {
          key: "config_content",
          value: { content: "source=local", updatedAt: "2026-05-14T01:00:00.000Z" },
          updated_at: "2026-05-14T01:00:00.000Z",
        },
        {
          key: "config_subscription",
          value: {
            autoUpdate: false,
            updatedAt: "2026-05-14T00:00:00.000Z",
            url: "https://example.test/sub",
          },
          updated_at: "2026-05-14T00:00:00.000Z",
        },
      ],
    });

    await expect(getConfigFiles(store)).resolves.toEqual({
      content: {
        content: "source=local",
        updatedAt: "2026-05-14T01:00:00.000Z",
      },
      subscription: {
        autoUpdate: false,
        updatedAt: "2026-05-14T00:00:00.000Z",
        url: "https://example.test/sub",
      },
    });
  });

  it("pulls remote subscription and stores decoded config content", async () => {
    const store = createFakePgDb({
      app_configs: [
        {
          key: "config_subscription",
          value: {
            autoUpdate: false,
            updatedAt: "2026-05-14T00:00:00.000Z",
            url: "https://example.test/old",
          },
          updated_at: "2026-05-14T00:00:00.000Z",
        },
      ],
    });
    const fetchMock = vi.fn(async () => new Response("StV1DL6CwTryKyV", { status: 200 }));
    const videoSourceStore = createFakePgDb();

    const saved = await saveConfigFilesSubscriptionPull(
      "https://example.test/new",
      store,
      fetchMock,
      videoSourceStore,
    );

    expect(saved.url).toBe("https://example.test/new");
    expect(saved.autoUpdate).toBe(false);
    expect(fetchMock).toHaveBeenCalledWith("https://example.test/new", {
      headers: { Accept: "application/json, text/plain;q=0.9, */*;q=0.8" },
    });
    await expect(getConfigFilesContent(store)).resolves.toMatchObject({
      content: "hello world",
    });
  });
});
