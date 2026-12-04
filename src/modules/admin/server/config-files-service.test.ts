import { describe, expect, it, vi } from "vitest";
import { getConfigFilesContent, runConfigFilesSubscriptionAutoUpdate } from "./config-files-service";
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
});
