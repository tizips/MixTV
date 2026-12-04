import { describe, expect, it } from "vitest";
import {
  defaultCloudSearchConfig,
  getCloudSearchConfig,
  saveCloudSearchConfig,
  testCloudSearchConnection,
} from "@/modules/admin/server/cloud-search-service";
import { createFakePgDb } from "../../helpers/fake-pg-db";

describe("cloud search service", () => {
  it("reads and saves cloud search config", async () => {
    const store = createFakePgDb();
    await expect(getCloudSearchConfig(store)).resolves.toEqual({
      ...defaultCloudSearchConfig,
      requestTimeoutSeconds: 30,
      supportedDriveTypes: [],
    });

    const saved = await saveCloudSearchConfig(
      {
        enabled: false,
        panSouUrl: " http://so.252035.xyz ",
        requestTimeoutSeconds: 999,
        supportedDriveTypes: ["baidu", "bad", "guangya", "others"],
      },
      store,
    );

    expect(saved).toEqual({
      enabled: false,
      panSouUrl: "http://so.252035.xyz",
      requestTimeoutSeconds: 120,
      supportedDriveTypes: ["baidu", "guangya", "other"],
      updatedAt: saved.updatedAt,
    });
    await expect(getCloudSearchConfig(store)).resolves.toEqual(saved);
    await expect(testCloudSearchConnection({ panSouUrl: "http://so.252035.xyz" })).resolves.toMatchObject({ ok: true });
  });

  it("reads cloud search config from app_configs and defaults blank PanSou urls", async () => {
    const store = createFakePgDb({
      app_configs: [
        {
          key: "cloud_search",
          value: {
            enabled: false,
            panSouUrl: "",
            requestTimeoutSeconds: 8,
            supportedDriveTypes: ["baidu", "ali"],
            updatedAt: "2026-05-15T00:00:00.000Z",
          },
          updated_at: "2026-05-15T00:00:00.000Z",
        },
      ],
    });

    await expect(getCloudSearchConfig(store)).resolves.toEqual({
      enabled: false,
      panSouUrl: defaultCloudSearchConfig.panSouUrl,
      requestTimeoutSeconds: 8,
      supportedDriveTypes: ["baidu", "aliyun"],
      updatedAt: "2026-05-15T00:00:00.000Z",
    });

    await expect(testCloudSearchConnection({ panSouUrl: " " })).resolves.toMatchObject({
      message: `PanSou endpoint accepted: ${defaultCloudSearchConfig.panSouUrl}`,
      ok: true,
    });
  });
});
