import { beforeEach, describe, expect, it, vi } from "vitest";
import * as cloudSearchRoute from "@/app/api/search/cloud/route";
import * as searchHistoriesRoute from "@/app/api/search/histories/route";
import {
  clearSearchHistory,
  resetSearchHistoryStoreForTest,
} from "@/modules/search/server/search-history-service";
import { createScriptSearchHistoryStore } from "./search-history-test-store";

const createDbAdapterMock = vi.hoisted(() => vi.fn());
const searchCloudResourcesMock = vi.hoisted(() => vi.fn());
const authMock = vi.hoisted(() => vi.fn());

vi.mock("@/infrastructure/db/db-adapter", () => ({
  createDbAdapter: createDbAdapterMock,
}));

vi.mock("@/auth", () => ({
  auth: authMock,
}));

vi.mock("@/modules/search/server/cloud-search-service", () => ({
  CloudSearchValidationError: class CloudSearchValidationError extends Error {},
  CloudSearchDisabledError: class CloudSearchDisabledError extends Error {},
  CloudSearchUpstreamError: class CloudSearchUpstreamError extends Error {},
  searchCloudResources: searchCloudResourcesMock,
}));

import {
  CloudSearchDisabledError,
  CloudSearchUpstreamError,
} from "@/modules/search/server/cloud-search-service";

describe("cloud search API route", () => {
  beforeEach(async () => {
    authMock.mockReset();
    authMock.mockResolvedValue({ user: { id: "user-1" } });
    searchCloudResourcesMock.mockReset();
    createDbAdapterMock.mockReset();
    createDbAdapterMock.mockReturnValue(createScriptSearchHistoryStore());
    resetSearchHistoryStoreForTest();
    await clearSearchHistory("user-1");
    await clearSearchHistory("user-2");
  });

  it("requires authentication", async () => {
    authMock.mockResolvedValue(null);

    const response = await cloudSearchRoute.GET(
      new Request("http://localhost/api/search/cloud?q=movie"),
    );

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ message: "Unauthorized." });
    expect(searchCloudResourcesMock).not.toHaveBeenCalled();
  });

  it("requires q and validates type", async () => {
    const missingQ = await cloudSearchRoute.GET(
      new Request("http://localhost/api/search/cloud"),
    );

    expect(missingQ.status).toBe(400);
    await expect(missingQ.json()).resolves.toEqual({ message: "q is required." });

    const invalidType = await cloudSearchRoute.GET(
      new Request("http://localhost/api/search/cloud?q=movie&type=invalid_pan"),
    );

    expect(invalidType.status).toBe(400);
    await expect(invalidType.json()).resolves.toEqual({
      message: "type is invalid.",
    });
  });

  it("returns 503 when cloud search is disabled and 502 on upstream failure", async () => {
    searchCloudResourcesMock.mockRejectedValueOnce(
      new CloudSearchDisabledError("网盘搜索功能未启用。"),
    );

    const disabledResponse = await cloudSearchRoute.GET(
      new Request("http://localhost/api/search/cloud?q=movie"),
    );

    expect(disabledResponse.status).toBe(503);
    await expect(disabledResponse.json()).resolves.toEqual({
      message: "网盘搜索功能未启用。",
    });

    searchCloudResourcesMock.mockRejectedValueOnce(
      new CloudSearchUpstreamError("PanSou request failed with status 502."),
    );

    const upstreamResponse = await cloudSearchRoute.GET(
      new Request("http://localhost/api/search/cloud?q=movie"),
    );

    expect(upstreamResponse.status).toBe(502);
    await expect(upstreamResponse.json()).resolves.toEqual({
      message: "PanSou request failed with status 502.",
    });
  });

  it("returns JSON cloud results and stores search history under the current user only", async () => {
    const payload = {
      query: "庆余年",
      total: 1,
      items: [
        {
          id: "quark:0:u1",
          driveType: "quark",
          driveLabel: "夸克网盘",
          title: "庆余年 4K",
          url: "https://pan.quark.cn/s/u1",
          password: "1234",
          datetime: "2026-06-01T00:00:00Z",
          source: "tg:test",
          images: [],
        },
      ],
      driveTypes: [{ key: "quark", label: "夸克网盘", count: 1 }],
    };
    searchCloudResourcesMock.mockResolvedValue(payload);

    const response = await cloudSearchRoute.GET(
      new Request("http://localhost/api/search/cloud?q=%E5%BA%86%E4%BD%99%E5%B9%B4&type=quark"),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(payload);
    expect(searchCloudResourcesMock).toHaveBeenCalledWith({
      query: "庆余年",
      driveTypes: ["quark"],
    });

    const historyResponse = await searchHistoriesRoute.GET();
    await expect(historyResponse.json()).resolves.toEqual({
      history: ["庆余年"],
    });

    authMock.mockResolvedValue({ user: { id: "user-2" } });
    const otherHistoryResponse = await searchHistoriesRoute.GET();
    await expect(otherHistoryResponse.json()).resolves.toEqual({ history: [] });
  });

  it("streams SSE events when Accept includes text/event-stream", async () => {
    searchCloudResourcesMock.mockImplementation(async (_input, options) => {
      options?.onStart?.({
        total: 2,
        driveTypes: [
          { key: "quark", label: "夸克网盘" },
          { key: "baidu", label: "百度网盘" },
        ],
      });
      options?.onResult?.({
        driveType: "quark",
        driveLabel: "夸克网盘",
        items: [
          {
            id: "quark:0:u1",
            driveType: "quark",
            driveLabel: "夸克网盘",
            title: "庆余年 4K",
            url: "https://pan.quark.cn/s/u1",
            password: "1234",
            datetime: "",
            source: "",
            images: [],
          },
        ],
        completed: 1,
        total: 2,
      });

      return {
        query: "庆余年",
        total: 1,
        items: [],
        driveTypes: [{ key: "quark", label: "夸克网盘", count: 1 }],
      };
    });

    const response = await cloudSearchRoute.GET(
      new Request("http://localhost/api/search/cloud?q=%E5%BA%86%E4%BD%99%E5%B9%B4", {
        headers: { Accept: "text/event-stream" },
      }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    const body = await response.text();
    expect(body).toContain("event: start\n");
    expect(body).toContain("event: result\n");
    expect(body).toContain("event: complete\n");
    expect(body).toContain("庆余年 4K");
  });

  it("emits an SSE error event when streaming cloud search fails", async () => {
    searchCloudResourcesMock.mockRejectedValueOnce(
      new CloudSearchDisabledError("网盘搜索功能未启用。"),
    );

    const response = await cloudSearchRoute.GET(
      new Request("http://localhost/api/search/cloud?q=movie", {
        headers: { Accept: "text/event-stream" },
      }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    const body = await response.text();
    expect(body).toContain("event: error\n");
    expect(body).toContain("网盘搜索功能未启用。");
  });
});
