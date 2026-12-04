// @vitest-environment happy-dom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAntdMock } from "@/test/antd-mock";
import { CacheManagementPanel } from "./cache-management-panel";

const toastState = vi.hoisted(() => ({
  error: vi.fn(),
  success: vi.fn(),
}));

vi.mock("antd", () => createAntdMock({ message: toastState }));

async function flushPromises() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

const sampleCategories = [
  {
    key: "douban",
    icon: "star-half",
    title: "豆瓣数据",
    description: "缓存豆瓣评分信息。",
    items: 120,
    sizeKb: 10240,
  },
  {
    key: "danmaku",
    icon: "chat-square-text",
    title: "弹幕数据",
    description: "缓存弹幕索引。",
    items: 40,
    sizeKb: 2048,
  },
];

describe("CacheManagementPanel", () => {
  beforeEach(() => {
    toastState.error.mockReset();
    toastState.success.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
  });

  it("loads cache stats on mount, refreshes stats, and clears a single category", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);

      if (url === "/api/admin/cache") {
        return new Response(
          JSON.stringify({
            categories: sampleCategories,
            updatedAt: "2026-12-04T12:00:00.000Z",
          }),
          { status: 200 },
        );
      }

      if (url === "/api/admin/cache/refresh" && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            categories: sampleCategories,
            updatedAt: "2026-12-04T12:05:00.000Z",
          }),
          { status: 200 },
        );
      }

      if (url === "/api/admin/cache/clear" && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            categories: [
              { ...sampleCategories[0], items: 0, sizeKb: 0 },
              sampleCategories[1],
            ],
            updatedAt: "2026-12-04T12:06:00.000Z",
          }),
          { status: 200 },
        );
      }

      return new Response(null, { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);

    act(() => {
      root.render(<CacheManagementPanel />);
    });
    await flushPromises();

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/admin/cache",
      expect.objectContaining({ headers: { Accept: "application/json" } }),
    );
    expect(host.textContent).toContain("豆瓣数据");
    expect(host.textContent).toContain("120");
    expect(host.textContent).toContain("10 MB");

    const refreshButton = Array.from(host.querySelectorAll("button")).find(
      (btn) => btn.textContent?.includes("刷新"),
    );

    act(() => {
      refreshButton?.click();
    });
    await flushPromises();

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/admin/cache/refresh",
      expect.objectContaining({ method: "POST" }),
    );
    expect(toastState.success).toHaveBeenCalledWith("缓存统计已刷新");

    const clearCategoryButtons = Array.from(
      host.querySelectorAll("button"),
    ).filter((btn) => btn.textContent?.includes("清理缓存"));

    act(() => {
      clearCategoryButtons[0]?.click();
    });
    await flushPromises();

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/admin/cache/clear",
      expect.objectContaining({
        body: JSON.stringify({ key: "douban" }),
        method: "POST",
      }),
    );
    expect(toastState.success).toHaveBeenCalledWith("已清空 豆瓣数据");

    act(() => {
      root.unmount();
    });
  });

  it("opens confirmation modal before clearing all caches", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);

      if (url === "/api/admin/cache") {
        return new Response(
          JSON.stringify({
            categories: sampleCategories,
            updatedAt: "2026-12-04T12:00:00.000Z",
          }),
          { status: 200 },
        );
      }

      if (url === "/api/admin/cache/clear" && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            categories: sampleCategories.map((c) => ({ ...c, items: 0, sizeKb: 0 })),
            updatedAt: "2026-12-04T12:10:00.000Z",
          }),
          { status: 200 },
        );
      }

      return new Response(null, { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);

    act(() => {
      root.render(<CacheManagementPanel />);
    });
    await flushPromises();

    const clearAllButton = Array.from(host.querySelectorAll("button")).find(
      (btn) => btn.textContent?.includes("清理所有缓存"),
    );

    act(() => {
      clearAllButton?.click();
    });

    expect(host.textContent).toContain("确认清理所有缓存");

    const confirmButton = Array.from(host.querySelectorAll("button")).find(
      (btn) => btn.textContent?.includes("确认清理"),
    );

    act(() => {
      confirmButton?.click();
    });
    await flushPromises();

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/admin/cache/clear",
      expect.objectContaining({
        body: JSON.stringify({}),
        method: "POST",
      }),
    );
    expect(toastState.success).toHaveBeenCalledWith("已清空全部缓存");

    act(() => {
      root.unmount();
    });
  });
});
