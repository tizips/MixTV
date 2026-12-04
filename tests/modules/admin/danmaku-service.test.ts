import { describe, expect, it } from "vitest";
import {
  defaultDanmakuConfig,
  getDanmakuConfig,
  saveDanmakuConfig,
  testDanmakuConnection,
} from "@/modules/admin/server/danmaku-service";
import { createFakePgDb } from "../../helpers/fake-pg-db";

describe("danmaku service", () => {
  it("reads and saves danmaku config", async () => {
    const store = createFakePgDb();
    await expect(getDanmakuConfig(store)).resolves.toEqual(defaultDanmakuConfig);

    const saved = await saveDanmakuConfig(
      {
        enabled: true,
        apiUrl: " https://danmaku.test ",
        apiToken: " token ",
        requestTimeoutSeconds: 0,
        loadMode: "full",
      },
      store,
    );

    expect(saved.apiUrl).toBe("https://danmaku.test");
    expect(saved.apiToken).toBe("token");
    expect(saved.requestTimeoutSeconds).toBe(1);
    expect(saved.loadMode).toBe("full");
    await expect(getDanmakuConfig(store)).resolves.toEqual(saved);
    await expect(testDanmakuConnection({ apiUrl: "https://danmaku.test" })).resolves.toMatchObject({ ok: true });
  });

  it("reads danmaku config from app_configs", async () => {
    const storedConfig = {
      enabled: false,
      apiUrl: "https://hash.danmaku.test",
      apiToken: "hash-token",
      requestTimeoutSeconds: 8,
      loadMode: "segment" as const,
      updatedAt: "2026-05-15T00:00:00.000Z",
    };

    const store = createFakePgDb({
      app_configs: [
        {
          key: "danmaku",
          value: storedConfig,
          updated_at: storedConfig.updatedAt,
        },
      ],
    });
    await expect(getDanmakuConfig(store)).resolves.toEqual(storedConfig);
  });
});
