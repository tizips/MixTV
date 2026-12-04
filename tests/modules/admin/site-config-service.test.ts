import { describe, expect, it } from "vitest";
import {
  defaultSiteConfig,
  getSiteConfig,
  saveSiteConfigLeft,
  saveSiteConfigSwitch,
} from "@/modules/admin/server/site-config-service";
import { createFakePgDb } from "../../helpers/fake-pg-db";

describe("site config service", () => {
  it("returns defaults when no config has been saved", async () => {
    const store = createFakePgDb();

    await expect(getSiteConfig(store)).resolves.toEqual(defaultSiteConfig);
  });

  it("merges stored config over defaults", async () => {
    const store = createFakePgDb({
      app_configs: [
        {
          key: "site",
          value: {
            siteName: "Custom TV",
            enableStreamingSearch: false,
            updatedAt: "2026-05-14T00:00:00.000Z",
          },
          updated_at: "2026-05-14T00:00:00.000Z",
        },
      ],
    });

    await expect(getSiteConfig(store)).resolves.toEqual({
      ...defaultSiteConfig,
      siteName: "Custom TV",
      enableStreamingSearch: false,
      updatedAt: "2026-05-14T00:00:00.000Z",
    });
  });

  it("saves left panel fields without changing switches", async () => {
    const store = createFakePgDb({
      app_configs: [
        {
          key: "site",
          value: {
            enableKeywordFilter: false,
            showAdultContent: true,
          },
          updated_at: null,
        },
      ],
    });

    const saved = await saveSiteConfigLeft(
      {
        siteName: " MixTV Pro ",
        siteAnnouncement: " 公告 ",
        doubanDataProxyMode: "custom",
        doubanDataProxyUrl: " https://proxy.example.test/data ",
        doubanImageProxyMode: "zwei",
        doubanImageProxyUrl: "",
        doubanAuth: " token ",
      },
      store,
    );

    expect(saved).toEqual({
      ...defaultSiteConfig,
      siteName: "MixTV Pro",
      siteAnnouncement: "公告",
      doubanDataProxyMode: "custom",
      doubanDataProxyUrl: "https://proxy.example.test/data",
      doubanImageProxyMode: "zwei",
      doubanImageProxyUrl: "",
      doubanAuth: "token",
      enableKeywordFilter: false,
      showAdultContent: true,
      updatedAt: saved.updatedAt,
    });
    expect(saved.updatedAt).toEqual(expect.any(String));
    await expect(getSiteConfig(store)).resolves.toEqual(saved);
  });

  it("rejects invalid proxy modes", async () => {
    const store = createFakePgDb();

    await expect(
      saveSiteConfigLeft(
        {
          siteName: "MixTV",
          siteAnnouncement: "",
          doubanDataProxyMode: "bad",
          doubanDataProxyUrl: "",
          doubanImageProxyMode: "direct",
          doubanImageProxyUrl: "",
          doubanAuth: "",
        },
        store,
      ),
    ).rejects.toThrow("doubanDataProxyMode is invalid.");
    expect(store.queryMock).not.toHaveBeenCalledWith(
      expect.stringContaining("INSERT INTO app_configs"),
      expect.anything(),
    );
  });

  it("preserves disabled site text fields when saving main config", async () => {
    const store = createFakePgDb({
      app_configs: [
        {
          key: "site",
          value: {
            siteName: "Current MixTV",
            siteAnnouncement: "Current announcement",
          },
          updated_at: null,
        },
      ],
    });

    const saved = await saveSiteConfigLeft(
      {
        doubanDataProxyMode: "zwei",
        doubanDataProxyUrl: "",
        doubanImageProxyMode: "custom",
        doubanImageProxyUrl: " https://images.example.test ",
        doubanAuth: " token ",
      },
      store,
    );

    expect(saved.siteName).toBe("Current MixTV");
    expect(saved.siteAnnouncement).toBe("Current announcement");
    expect(saved.doubanDataProxyMode).toBe("zwei");
    expect(saved.doubanImageProxyMode).toBe("custom");
    expect(saved.doubanImageProxyUrl).toBe("https://images.example.test");
    expect(saved.doubanAuth).toBe("token");
  });

  it("updates a single switch by key", async () => {
    const store = createFakePgDb({
      app_configs: [
        {
          key: "site",
          value: {
            showAdultContent: false,
          },
          updated_at: null,
        },
      ],
    });

    const saved = await saveSiteConfigSwitch("showAdultContent", true, store);

    expect(saved.showAdultContent).toBe(true);
    expect(saved.enableKeywordFilter).toBe(true);
    expect(saved.enableStreamingSearch).toBe(true);
    await expect(getSiteConfig(store)).resolves.toEqual(saved);
  });
});
