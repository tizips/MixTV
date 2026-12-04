import { describe, expect, it, vi } from "vitest";
import type { CloudSearchStore } from "@/modules/search/server/cloud-search-service";
import {
  CloudSearchDisabledError,
  CloudSearchUpstreamError,
  CloudSearchValidationError,
  searchCloudResources,
} from "@/modules/search/server/cloud-search-service";
import { createFakePgDb } from "../../helpers/fake-pg-db";

function createCloudSearchStore(config: {
  enabled: boolean;
  panSouUrl?: string;
  requestTimeoutSeconds?: number;
  supportedDriveTypes?: string[];
}): CloudSearchStore {
  return createFakePgDb({
    app_configs: [
      {
        key: "cloud_search",
        value: {
          enabled: config.enabled,
          panSouUrl: config.panSouUrl ?? "https://so.252035.xyz",
          requestTimeoutSeconds: config.requestTimeoutSeconds ?? 30,
          supportedDriveTypes: config.supportedDriveTypes ?? [],
        },
        updated_at: null,
      },
    ],
  });
}

describe("search cloud resources service", () => {
  it("throws validation error when query is blank", async () => {
    await expect(
      searchCloudResources({ query: "   " }),
    ).rejects.toBeInstanceOf(CloudSearchValidationError);
  });

  it("throws disabled error when cloud search is disabled in admin config", async () => {
    const searcher = vi.fn();

    await expect(
      searchCloudResources(
        { query: "庆余年" },
        {
          cloudSearchStore: createCloudSearchStore({ enabled: false }),
          searcher,
        },
      ),
    ).rejects.toBeInstanceOf(CloudSearchDisabledError);

    expect(searcher).not.toHaveBeenCalled();
  });

  it("passes config to PanSou searcher, filters unsupported drive types, and builds groups", async () => {
    const searcher = vi.fn(async () => ({
      total: 3,
      items: [
        {
          id: "quark:0:u1",
          driveType: "quark",
          url: "https://pan.quark.cn/s/1",
          password: "abcd",
          note: "庆余年第一季 4K",
          datetime: "2026-06-01T00:00:00Z",
          source: "tg:a",
          images: [],
        },
        {
          id: "baidu:1:u2",
          driveType: "baidu",
          url: "https://pan.baidu.com/s/2",
          password: "",
          note: "",
          datetime: "2026-06-02T00:00:00Z",
          source: "tg:b",
          images: [],
        },
        {
          id: "quark:2:u3",
          driveType: "quark",
          url: "https://pan.quark.cn/s/3",
          password: "9999",
          note: "庆余年第二季 4K",
          datetime: "2026-06-03T00:00:00Z",
          source: "tg:c",
          images: [],
        },
      ],
      groupedByType: {},
    }));

    const result = await searchCloudResources(
      { query: " 庆余年 " },
      {
        cloudSearchStore: createCloudSearchStore({
          enabled: true,
          panSouUrl: "https://custom.pansou.test",
          requestTimeoutSeconds: 15,
          supportedDriveTypes: ["quark"],
        }),
        fetcher: vi.fn(),
        searcher,
      },
    );

    expect(searcher).toHaveBeenCalledWith(
      expect.objectContaining({
        panSouUrl: "https://custom.pansou.test",
        query: "庆余年",
        cloudTypes: ["quark"],
        timeoutMs: 15_000,
      }),
    );

    expect(result).toEqual({
      query: "庆余年",
      total: 2,
      items: [
        {
          id: "quark:0:u1",
          driveType: "quark",
          driveLabel: "夸克网盘",
          title: "庆余年第一季 4K",
          url: "https://pan.quark.cn/s/1",
          password: "abcd",
          datetime: "2026-06-01T00:00:00Z",
          source: "tg:a",
          images: [],
        },
        {
          id: "quark:2:u3",
          driveType: "quark",
          driveLabel: "夸克网盘",
          title: "庆余年第二季 4K",
          url: "https://pan.quark.cn/s/3",
          password: "9999",
          datetime: "2026-06-03T00:00:00Z",
          source: "tg:c",
          images: [],
        },
      ],
      driveTypes: [{ key: "quark", label: "夸克网盘", count: 2 }],
    });
  });

  it("allows all drive types when supportedDriveTypes is empty and falls back title to url", async () => {
    const searcher = vi.fn(async () => ({
      total: 2,
      items: [
        {
          id: "baidu:0:u1",
          driveType: "baidu",
          url: "https://pan.baidu.com/s/1",
          password: "",
          note: "",
          datetime: "",
          source: "",
          images: [],
        },
        {
          id: "unknown:1:u2",
          driveType: "unknown_pan",
          url: "https://unknown.test/2",
          password: "",
          note: "Unknown Item",
          datetime: "",
          source: "",
          images: [],
        },
      ],
      groupedByType: {},
    }));

    const result = await searchCloudResources(
      { query: "沙丘" },
      {
        cloudSearchStore: createCloudSearchStore({
          enabled: true,
          supportedDriveTypes: [],
        }),
        fetcher: vi.fn(),
        searcher,
      },
    );

    expect(searcher).toHaveBeenCalledWith(
      expect.objectContaining({
        cloudTypes: undefined,
      }),
    );
    expect(result.items[0]?.title).toBe("https://pan.baidu.com/s/1");
    expect(result.items[1]?.driveType).toBe("other");
    expect(result.items[1]?.driveLabel).toBe("其他");
  });

  it("wraps upstream failures in CloudSearchUpstreamError", async () => {
    const searcher = vi.fn(async () => {
      throw new Error("Connection refused");
    });

    await expect(
      searchCloudResources(
        { query: "沙丘" },
        {
          cloudSearchStore: createCloudSearchStore({ enabled: true }),
          fetcher: vi.fn(),
          searcher,
        },
      ),
    ).rejects.toBeInstanceOf(CloudSearchUpstreamError);
  });

  it("fans out per configured drive type and emits onResult in completion order", async () => {
    const completionOrder: string[] = [];
    const onStart = vi.fn();
    const onResult = vi.fn((event) => {
      if (event.driveType) {
        completionOrder.push(event.driveType);
      }
    });

    const searcher = vi.fn(async ({ cloudTypes }: { cloudTypes?: string[] }) => {
      const driveType = cloudTypes?.[0] ?? "other";

      if (driveType === "baidu") {
        await new Promise((resolve) => setTimeout(resolve, 25));
        return {
          total: 1,
          items: [
            {
              id: "baidu:0:u1",
              driveType: "baidu",
              url: "https://pan.baidu.com/s/1",
              password: "",
              note: "百度较慢结果",
              datetime: "",
              source: "",
              images: [],
            },
          ],
          groupedByType: {},
        };
      }

      return {
        total: 1,
        items: [
          {
            id: "quark:0:u2",
            driveType: "quark",
            url: "https://pan.quark.cn/s/2",
            password: "6666",
            note: "夸克快速结果",
            datetime: "",
            source: "",
            images: [],
          },
        ],
        groupedByType: {},
      };
    });

    const result = await searchCloudResources(
      { query: "三体" },
      {
        cloudSearchStore: createCloudSearchStore({
          enabled: true,
          supportedDriveTypes: ["baidu", "quark"],
        }),
        fetcher: vi.fn(),
        searcher,
        onStart,
        onResult,
      },
    );

    expect(searcher).toHaveBeenCalledTimes(2);
    expect(onStart).toHaveBeenCalledWith({
      total: 2,
      driveTypes: [
        { key: "baidu", label: "百度网盘" },
        { key: "quark", label: "夸克网盘" },
      ],
    });
    expect(completionOrder).toEqual(["quark", "baidu"]);
    expect(onResult).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        driveType: "quark",
        completed: 1,
        total: 2,
      }),
    );
    expect(onResult).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        driveType: "baidu",
        completed: 2,
        total: 2,
      }),
    );
    expect(result.total).toBe(2);
    expect(result.items.map((item) => item.driveType)).toEqual(["quark", "baidu"]);
  });

  it("tolerates partial drive failures and throws only if all drives fail", async () => {
    const onResult = vi.fn();
    const searcher = vi.fn(async ({ cloudTypes }: { cloudTypes?: string[] }) => {
      if (cloudTypes?.[0] === "baidu") {
        throw new Error("Baidu upstream timeout");
      }

      return {
        total: 1,
        items: [
          {
            id: "quark:0:u1",
            driveType: "quark",
            url: "https://pan.quark.cn/s/1",
            password: "",
            note: "夸克可用结果",
            datetime: "",
            source: "",
            images: [],
          },
        ],
        groupedByType: {},
      };
    });

    const partialResult = await searchCloudResources(
      { query: "三体" },
      {
        cloudSearchStore: createCloudSearchStore({
          enabled: true,
          supportedDriveTypes: ["baidu", "quark"],
        }),
        fetcher: vi.fn(),
        searcher,
        onResult,
      },
    );

    expect(partialResult.total).toBe(1);
    expect(onResult).toHaveBeenCalledWith(
      expect.objectContaining({
        driveType: "baidu",
        items: [],
        error: "Baidu upstream timeout",
      }),
    );

    const alwaysFailSearcher = vi.fn(async () => {
      throw new Error("All drives down");
    });

    await expect(
      searchCloudResources(
        { query: "三体" },
        {
          cloudSearchStore: createCloudSearchStore({
            enabled: true,
            supportedDriveTypes: ["baidu", "quark"],
          }),
          fetcher: vi.fn(),
          searcher: alwaysFailSearcher,
        },
      ),
    ).rejects.toBeInstanceOf(CloudSearchUpstreamError);
  });
});
