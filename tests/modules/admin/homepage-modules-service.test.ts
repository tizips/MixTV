import { describe, expect, it } from "vitest";
import {
  defaultHomepageConfig,
  getHomepageConfig,
  saveHomepageConfig,
  saveHomepageConfigSwitch,
} from "@/modules/admin/server/homepage-modules-service";
import { createFakePgDb } from "../../helpers/fake-pg-db";

describe("homepage modules service", () => {
  it("reads and saves homepage config", async () => {
    const store = createFakePgDb();
    expect(defaultHomepageConfig.modules).toHaveProperty("welcome-announcement", true);
    await expect(getHomepageConfig(store)).resolves.toEqual(defaultHomepageConfig);

    const saved = await saveHomepageConfig(
      {
        modules: {
          ...defaultHomepageConfig.modules,
          carousel: false,
          "welcome-announcement": true,
        },
      },
      store,
    );

    expect(saved.modules.carousel).toBe(false);
    expect(saved.updatedAt).toEqual(expect.any(String));
    await expect(getHomepageConfig(store)).resolves.toEqual(saved);
  });

  it("saves a single homepage module switch", async () => {
    const store = createFakePgDb({
      app_configs: [
        {
          key: "homepage_modules",
          value: {
            modules: {
              ...defaultHomepageConfig.modules,
              carousel: false,
              "welcome-announcement": true,
              "continue-watching": false,
            },
            updatedAt: "2026-05-13T00:00:00.000Z",
          },
          updated_at: "2026-05-13T00:00:00.000Z",
        },
      ],
    });

    const saved = await saveHomepageConfigSwitch("carousel", true, store);

    expect(saved.modules.carousel).toBe(true);
    expect(saved.modules["welcome-announcement"]).toBe(true);
    expect(saved.modules["continue-watching"]).toBe(false);
    expect(saved.updatedAt).toEqual(expect.any(String));
  });
});
