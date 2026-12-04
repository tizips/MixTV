import { afterEach, describe, expect, it, vi } from "vitest";
import { searchPanSou } from "@/integrations/pansou";

describe("pansou adapter", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("normalizes PanSou endpoint URLs and maps outbound cloud_types", async () => {
    const fetcher = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          code: 0,
          message: "success",
          data: {
            total: 2,
            merged_by_type: {
              quark: [
                {
                  url: "https://pan.quark.cn/s/abc123",
                  password: " 8888 ",
                  note: " 庆余年 4K 合集 ",
                  datetime: "2026-06-01T10:00:00Z",
                  source: "tg:channel",
                  images: ["https://img.test/1.jpg", "javascript:alert(1)"],
                },
                {
                  url: "https://pan.quark.cn/s/abc123",
                  password: "dup",
                  note: "duplicate should be ignored",
                },
              ],
              ali: [
                {
                  url: "https://www.alipan.com/s/xyz",
                  password: "",
                  note: "阿里云盘资源",
                },
              ],
              others: [
                {
                  url: "https://other.pan.test/1",
                  note: "其他网盘",
                },
                {
                  url: "",
                  note: "empty url skipped",
                },
              ],
            },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const result = await searchPanSou({
      panSouUrl: "https://so.252035.xyz///",
      query: " 庆余年 ",
      cloudTypes: ["quark", "other", "quark"],
      fetcher,
    });

    expect(fetcher).toHaveBeenCalledWith(
      "https://so.252035.xyz/api/search",
      expect.objectContaining({
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          kw: "庆余年",
          res: "merge",
          cloud_types: ["quark", "others"],
        }),
        signal: expect.any(AbortSignal),
      }),
    );

    expect(result.total).toBe(3);
    expect(result.items).toEqual([
      {
        id: "quark:0:https://pan.quark.cn/s/abc123",
        driveType: "quark",
        url: "https://pan.quark.cn/s/abc123",
        password: "8888",
        note: "庆余年 4K 合集",
        datetime: "2026-06-01T10:00:00Z",
        source: "tg:channel",
        images: ["https://img.test/1.jpg"],
      },
      {
        id: "aliyun:1:https://www.alipan.com/s/xyz",
        driveType: "aliyun",
        url: "https://www.alipan.com/s/xyz",
        password: "",
        note: "阿里云盘资源",
        datetime: "",
        source: "",
        images: [],
      },
      {
        id: "other:2:https://other.pan.test/1",
        driveType: "other",
        url: "https://other.pan.test/1",
        password: "",
        note: "其他网盘",
        datetime: "",
        source: "",
        images: [],
      },
    ]);
    expect(Object.keys(result.groupedByType)).toEqual([
      "quark",
      "aliyun",
      "other",
    ]);
  });

  it("keeps /api/search suffix when already present and omits cloud_types when empty", async () => {
    const fetcher = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          code: 200,
          data: { merged_by_type: {} },
        }),
        { status: 200 },
      );
    });

    const result = await searchPanSou({
      panSouUrl: "https://pansou.example/api/search/",
      query: "沙丘",
      cloudTypes: [],
      fetcher,
    });

    expect(fetcher).toHaveBeenCalledWith(
      "https://pansou.example/api/search",
      expect.objectContaining({
        body: JSON.stringify({
          kw: "沙丘",
          res: "merge",
        }),
      }),
    );
    expect(result).toEqual({
      total: 0,
      items: [],
      groupedByType: {},
    });
  });

  it("throws on non-2xx HTTP status or non-zero PanSou error code", async () => {
    const httpErrorFetcher = vi.fn(async () => new Response("Bad Gateway", { status: 502 }));

    await expect(
      searchPanSou({
        panSouUrl: "https://so.252035.xyz",
        query: "沙丘",
        fetcher: httpErrorFetcher,
      }),
    ).rejects.toThrow("502");

    const apiErrorFetcher = vi.fn(async () =>
      new Response(JSON.stringify({ code: 500, message: "Upstream busy" }), {
        status: 200,
      }),
    );

    await expect(
      searchPanSou({
        panSouUrl: "https://so.252035.xyz",
        query: "沙丘",
        fetcher: apiErrorFetcher,
      }),
    ).rejects.toThrow("Upstream busy");
  });

  it("aborts the request when timeoutMs expires", async () => {
    vi.useFakeTimers();

    const slowFetcher = vi.fn(
      (_input: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("The operation was aborted.", "AbortError"));
          });
        }),
    );

    const searchPromise = searchPanSou({
      panSouUrl: "https://so.252035.xyz",
      query: "沙丘",
      timeoutMs: 1500,
      fetcher: slowFetcher,
    });

    const expectation = expect(searchPromise).rejects.toThrow("aborted");
    await vi.advanceTimersByTimeAsync(1500);
    await expectation;
  });
});
