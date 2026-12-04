import { describe, expect, it } from "vitest";
import {
  defaultTimingManagementConfig,
  getTimingManagementConfig,
  saveTimingManagementConfig,
} from "@/modules/admin/server/timing-management-service";
import { createFakePgDb } from "../../helpers/fake-pg-db";

describe("timing management service", () => {
  it("reads and saves timing management config", async () => {
    const store = createFakePgDb();
    await expect(getTimingManagementConfig(store)).resolves.toEqual(defaultTimingManagementConfig);

    const saved = await saveTimingManagementConfig(
      {
        autoRefreshEnabled: false,
        maxRecordsPerRun: 2000,
        recentActiveDays: 0,
        onlyRefreshOngoingSeries: false,
        maxSearchPages: 25,
        siteCacheSeconds: -1,
      },
      store,
    );

    expect(saved).toMatchObject({
      autoRefreshEnabled: false,
      maxRecordsPerRun: 1000,
      recentActiveDays: 1,
      onlyRefreshOngoingSeries: false,
      maxSearchPages: 20,
      siteCacheSeconds: 0,
    });
    await expect(getTimingManagementConfig(store)).resolves.toEqual(saved);
  });

  it("reads timing management config from app_configs", async () => {
    const store = createFakePgDb({
      app_configs: [
        {
          key: "timing_management",
          value: {
            autoRefreshEnabled: false,
            maxRecordsPerRun: 250,
            recentActiveDays: 45,
            onlyRefreshOngoingSeries: false,
            maxSearchPages: 5,
            siteCacheSeconds: 7200,
            updatedAt: "2026-05-15T00:00:00.000Z",
          },
          updated_at: "2026-05-15T00:00:00.000Z",
        },
      ],
    });

    await expect(getTimingManagementConfig(store)).resolves.toEqual({
      autoRefreshEnabled: false,
      maxRecordsPerRun: 250,
      recentActiveDays: 45,
      onlyRefreshOngoingSeries: false,
      maxSearchPages: 5,
      siteCacheSeconds: 7200,
      updatedAt: "2026-05-15T00:00:00.000Z",
    });
  });
});
