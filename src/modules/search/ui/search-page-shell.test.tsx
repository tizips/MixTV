// @vitest-environment happy-dom

import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SearchPageShell } from "./search-page-shell";

vi.mock("next/image", () => ({
  default: ({
    alt,
    src,
  }: {
    alt?: string;
    src?: string | { src?: string };
  }) => (
    <span
      data-alt={alt}
      data-src={typeof src === "string" ? src : (src?.src ?? "")}
    />
  ),
}));

vi.mock("next/link", () => ({
  default: ({
    children,
    href,
    prefetch,
    rel,
    target,
  }: {
    children: ReactNode;
    href: string;
    prefetch?: boolean;
    rel?: string;
    target?: string;
  }) => (
    <a
      data-prefetch={String(prefetch ?? true)}
      href={href}
      rel={rel}
      target={target}
    >
      {children}
    </a>
  ),
}));

vi.mock("@tanstack/react-virtual", () => ({
  useWindowVirtualizer: () => ({
    getTotalSize: () => 480,
    getVirtualItems: () => [{ index: 0, key: 0, start: 0 }],
    measure: vi.fn(),
    measureElement: vi.fn(),
    options: { scrollMargin: 0 },
  }),
}));

function renderSearchPageShell() {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);

  act(() => {
    root.render(<SearchPageShell />);
  });

  return { host, root };
}

function renderSearchPageShellInStrictMode() {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);

  act(() => {
    root.render(
      <StrictMode>
        <SearchPageShell />
      </StrictMode>,
    );
  });

  return { host, root };
}

function mediaSearchResponse() {
  return new Response(
    [
      'event: start\ndata: {"total":1}\n\n',
      'event: result\ndata: [{"total_episodes":2,"idx":"2026:tv:庆余年第二季","id":"movie-1","key":"alpha","cover":"https://image.test/poster.jpg","source_name":"Alpha","title":"庆余年 第二季","year":"2026"}]\n\n',
      'event: complete\ndata: {"completed":1,"total":1}\n\n',
    ].join(""),
    { headers: { "Content-Type": "text/event-stream" } },
  );
}

function aggregatedMediaSearchResponse() {
  return new Response(
    [
      'event: start\ndata: {"total":2}\n\n',
      'event: result\ndata: [{"total_episodes":1,"idx":"2026:movie:samemovie","id":"a","key":"alpha","cover":"https://image.test/a.jpg","source_name":"Alpha","title":"Same Movie","year":"2026"}]\n\n',
      'event: result\ndata: [{"total_episodes":1,"idx":"2026:movie:samemovie","id":"a","key":"alpha","cover":"https://image.test/a.jpg","source_name":"Alpha","title":"Same Movie","year":"2026"}]\n\n',
      'event: complete\ndata: {"completed":2,"total":2}\n\n',
    ].join(""),
    { headers: { "Content-Type": "text/event-stream" } },
  );
}

function searchHistoryResponse(history = ["庆余年", "沙丘"]) {
  return new Response(JSON.stringify({ history }), {
    headers: { "Content-Type": "application/json" },
  });
}

function cloudSearchResponse() {
  return new Response(
    [
      'event: start\ndata: {"total":2,"driveTypes":[{"key":"quark","label":"夸克网盘"},{"key":"baidu","label":"百度网盘"}]}\n\n',
      'event: result\ndata: {"driveType":"quark","driveLabel":"夸克网盘","completed":1,"total":2,"items":[{"id":"quark:0:u1","driveType":"quark","driveLabel":"夸克网盘","title":"庆余年 4K 夸克合集","url":"https://pan.quark.cn/s/abc","password":"8888","datetime":"2026-06-01T10:00:00Z","source":"tg:channel","images":[]}]}\n\n',
      'event: result\ndata: {"driveType":"baidu","driveLabel":"百度网盘","completed":2,"total":2,"items":[{"id":"baidu:1:u2","driveType":"baidu","driveLabel":"百度网盘","title":"庆余年 百度合集","url":"https://pan.baidu.com/s/def","password":"","datetime":"2026-06-02T10:00:00Z","source":"tg:backup","images":[]}]}\n\n',
      'event: complete\ndata: {"query":"庆余年","total":2,"items":[],"driveTypes":[{"key":"quark","label":"夸克网盘","count":1},{"key":"baidu","label":"百度网盘","count":1}]}\n\n',
    ].join(""),
    { headers: { "Content-Type": "text/event-stream" } },
  );
}

async function flushPromises() {
  await Promise.resolve();
  await Promise.resolve();
}

let originalUrl = "";
let replaceStateSpy: ReturnType<typeof vi.spyOn>;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  originalUrl =
    window.location.pathname + window.location.search + window.location.hash;
  window.history.pushState(null, "", "/search");
  replaceStateSpy = vi.spyOn(window.history, "replaceState");
  vi.useFakeTimers();
  (
    globalThis as typeof globalThis & {
      matchMedia?: typeof window.matchMedia;
    }
  ).matchMedia = vi.fn((query: string) => {
    const listeners = new Set<(event: MediaQueryListEvent) => void>();

    return {
      addEventListener: vi.fn(
        (_type: string, listener: (event: MediaQueryListEvent) => void) => {
          listeners.add(listener);
        },
      ),
      addListener: vi.fn((listener: (event: MediaQueryListEvent) => void) => {
        listeners.add(listener);
      }),
      dispatchEvent: vi.fn((event: Event) => {
        listeners.forEach((listener) => listener(event as MediaQueryListEvent));
        return true;
      }),
      matches: false,
      media: query,
      onchange: null,
      removeEventListener: vi.fn(
        (_type: string, listener: (event: MediaQueryListEvent) => void) => {
          listeners.delete(listener);
        },
      ),
      removeListener: vi.fn(
        (listener: (event: MediaQueryListEvent) => void) => {
          listeners.delete(listener);
        },
      ),
    } as MediaQueryList;
  });
  fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;

    if (url === "/api/search/histories") {
      return searchHistoryResponse();
    }

    if (url.startsWith("/api/search/cloud")) {
      return cloudSearchResponse();
    }

    return mediaSearchResponse();
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  replaceStateSpy.mockRestore();
  Reflect.deleteProperty(globalThis, "matchMedia");
  window.history.pushState(null, "", originalUrl);
  document.body.innerHTML = "";
});

describe("SearchPageShell", () => {
  it("loads search history only once when mounted in Strict Mode", async () => {
    const { host, root } = renderSearchPageShellInStrictMode();

    await act(async () => {
      await flushPromises();
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith("/api/search/histories", {
      headers: { Accept: "application/json" },
    });
    expect(host.textContent).toContain("庆余年");

    act(() => {
      root.unmount();
    });
  });

  it("streams media results from the search API", async () => {
    const { host, root } = renderSearchPageShell();

    await act(async () => {
      await flushPromises();
    });

    const historySearchButton = host.querySelector(
      'button[aria-label="搜索 庆余年"]',
    ) as HTMLButtonElement | null;

    if (!historySearchButton) {
      throw new Error("Search form elements were not rendered");
    }

    await act(async () => {
      historySearchButton.click();
    });

    await act(async () => {
      await Promise.resolve();
    });

    expect(fetchMock).toHaveBeenCalledWith("/api/search/histories", {
      headers: { Accept: "application/json" },
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/search/media?q=%E5%BA%86%E4%BD%99%E5%B9%B4",
      {
        headers: { Accept: "text/event-stream" },
        signal: expect.any(AbortSignal),
      },
    );
    expect(host.textContent).toContain("庆余年 第二季");
    expect(host.textContent).toContain("已完成 1/1");
    expect(host.textContent).not.toContain("正在连接搜索源");
    expect(replaceStateSpy).not.toHaveBeenCalled();
    expect(window.location.pathname + window.location.search).toBe("/search");
    expect(
      host.querySelector(
        'a[data-prefetch="false"][href="/play?source=alpha&id=movie-1"]',
      ),
    ).not.toBeNull();

    act(() => {
      root.unmount();
    });
  });

  it("creates and deletes favorites from the first returned source on a search result", async () => {
    const { host, root } = renderSearchPageShell();

    await act(async () => {
      await flushPromises();
    });

    const historySearchButton = host.querySelector(
      'button[aria-label="搜索 庆余年"]',
    ) as HTMLButtonElement | null;

    if (!historySearchButton) {
      throw new Error("Search form elements were not rendered");
    }

    await act(async () => {
      historySearchButton.click();
    });

    await act(async () => {
      await Promise.resolve();
    });

    const favoriteButton = host.querySelector(
      'button[aria-label="收藏 庆余年 第二季"]',
    ) as HTMLButtonElement | null;

    if (!favoriteButton) {
      throw new Error("Favorite button was not rendered");
    }

    expect(favoriteButton.className).toContain("hover:text-red-500");
    expect(favoriteButton.className).toContain("focus-visible:text-red-500");

    await act(async () => {
      favoriteButton.click();
    });

    expect(fetchMock).toHaveBeenCalledWith("/api/favorites/alpha/movie-1", {
      headers: {
        Accept: "application/json",
      },
      method: "POST",
    });

    const unfavoriteButton = host.querySelector(
      'button[aria-label="取消收藏 庆余年 第二季"]',
    ) as HTMLButtonElement | null;

    if (!unfavoriteButton) {
      throw new Error("Unfavorite button was not rendered");
    }

    await act(async () => {
      unfavoriteButton.click();
    });

    expect(fetchMock).toHaveBeenCalledWith("/api/favorites/alpha/movie-1", {
      headers: { Accept: "application/json" },
      method: "DELETE",
    });

    act(() => {
      root.unmount();
    });
  });

  it("updates one result card when additional sources are aggregated", async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;

      if (url === "/api/search/histories") {
        return searchHistoryResponse();
      }

      return aggregatedMediaSearchResponse();
    });
    const { host, root } = renderSearchPageShell();

    await act(async () => {
      await flushPromises();
    });

    const historySearchButton = host.querySelector(
      'button[aria-label="搜索 庆余年"]',
    ) as HTMLButtonElement | null;

    if (!historySearchButton) {
      throw new Error("Search form elements were not rendered");
    }

    await act(async () => {
      historySearchButton.click();
    });

    await act(async () => {
      await Promise.resolve();
    });

    expect(host.querySelectorAll('[role="listitem"]')).toHaveLength(1);
    expect(host.textContent).toContain("Same Movie");
    expect(host.textContent).toContain("1源");
    expect(host.textContent).toContain("已完成 2/2");

    const playLink = Array.from(host.querySelectorAll("a")).find(
      (element) => element.getAttribute("href") === "/play?source=alpha&id=a",
    ) as HTMLAnchorElement | undefined;

    if (!playLink) {
      throw new Error("Play link was not rendered");
    }

    expect(playLink.getAttribute("target")).toBe("_blank");

    act(() => {
      root.unmount();
    });
  });

  it("switches between media and cloud tabs without redundantly refetching completed searches", async () => {
    const { host, root } = renderSearchPageShell();

    await act(async () => {
      await flushPromises();
    });

    const historySearchButton = host.querySelector(
      'button[aria-label="搜索 庆余年"]',
    ) as HTMLButtonElement | null;

    if (!historySearchButton) {
      throw new Error("Search form elements were not rendered");
    }

    await act(async () => {
      historySearchButton.click();
    });

    await act(async () => {
      await flushPromises();
    });

    expect(host.querySelectorAll('[role="listitem"]').length).toBeGreaterThan(0);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const cloudTypeButton = Array.from(host.querySelectorAll("button")).find(
      (button) => button.textContent?.includes("网盘资源"),
    ) as HTMLButtonElement | undefined;
    const mediaTypeButton = Array.from(host.querySelectorAll("button")).find(
      (button) => button.textContent?.includes("影视资源"),
    ) as HTMLButtonElement | undefined;

    if (!cloudTypeButton || !mediaTypeButton) {
      throw new Error("Search type switch button was not rendered");
    }

    await act(async () => {
      cloudTypeButton.click();
    });

    await act(async () => {
      await flushPromises();
    });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/search/cloud?q=%E5%BA%86%E4%BD%99%E5%B9%B4",
      {
        headers: { Accept: "text/event-stream" },
        signal: expect.any(AbortSignal),
      },
    );
    expect(host.textContent).toContain("庆余年 4K 夸克合集");

    await act(async () => {
      mediaTypeButton.click();
    });

    await act(async () => {
      await flushPromises();
    });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(host.textContent).toContain("庆余年 第二季");
    expect(replaceStateSpy).not.toHaveBeenCalled();
    expect(window.location.pathname + window.location.search).toBe("/search");

    act(() => {
      root.unmount();
    });
  });

  it("searches cloud resources, copies links and passwords, and filters by drive type", async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    const { host, root } = renderSearchPageShell();

    await act(async () => {
      await flushPromises();
    });

    const cloudTypeButton = Array.from(host.querySelectorAll("button")).find(
      (button) => button.textContent?.includes("网盘资源"),
    ) as HTMLButtonElement | undefined;

    if (!cloudTypeButton) {
      throw new Error("Cloud search tab button was not rendered");
    }

    await act(async () => {
      cloudTypeButton.click();
    });

    const historySearchButton = host.querySelector(
      'button[aria-label="搜索 庆余年"]',
    ) as HTMLButtonElement | null;

    if (!historySearchButton) {
      throw new Error("History search button was not rendered");
    }

    await act(async () => {
      historySearchButton.click();
    });

    await act(async () => {
      await flushPromises();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/search/cloud?q=%E5%BA%86%E4%BD%99%E5%B9%B4",
      {
        headers: { Accept: "text/event-stream" },
        signal: expect.any(AbortSignal),
      },
    );
    expect(host.textContent).toContain("共找到 2 条");
    expect(host.textContent).toContain("夸克网盘");
    expect(host.textContent).toContain("百度网盘");
    expect(host.textContent).toContain("提取码: 8888");
    expect(
      host.querySelector(
        'a[href="https://pan.quark.cn/s/abc"][target="_blank"][rel="noopener noreferrer"]',
      ),
    ).not.toBeNull();

    const copyLinkButton = host.querySelector(
      'button[aria-label="复制链接 庆余年 4K 夸克合集"]',
    ) as HTMLButtonElement | null;
    const copyPwdButton = host.querySelector(
      'button[aria-label="复制提取码 8888"]',
    ) as HTMLButtonElement | null;

    if (!copyLinkButton || !copyPwdButton) {
      throw new Error("Copy buttons were not rendered");
    }

    await act(async () => {
      copyLinkButton.click();
      await flushPromises();
    });

    expect(writeText).toHaveBeenCalledWith("https://pan.quark.cn/s/abc");
    expect(copyLinkButton.textContent).toContain("已复制");

    await act(async () => {
      copyPwdButton.click();
      await flushPromises();
    });

    expect(writeText).toHaveBeenCalledWith("8888");
    expect(copyPwdButton.textContent).toContain("已复制");

    const quarkFilterButton = Array.from(host.querySelectorAll("button")).find(
      (button) => button.textContent?.includes("夸克网盘 (1)"),
    ) as HTMLButtonElement | undefined;

    if (!quarkFilterButton) {
      throw new Error("Quark filter button was not rendered");
    }

    await act(async () => {
      quarkFilterButton.click();
    });

    expect(host.textContent).toContain("当前筛选 1 / 2 条");
    expect(host.textContent).toContain("庆余年 4K 夸克合集");
    expect(host.textContent).not.toContain("庆余年 百度合集");

    act(() => {
      root.unmount();
    });
  });

  it("displays cloud search error messages and supports retrying", async () => {
    let cloudCalls = 0;
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;

      if (url === "/api/search/histories") {
        return searchHistoryResponse();
      }

      if (url.startsWith("/api/search/cloud")) {
        cloudCalls += 1;
        if (cloudCalls === 1) {
          return new Response(
            JSON.stringify({ message: "网盘搜索功能未启用。" }),
            { status: 503, headers: { "Content-Type": "application/json" } },
          );
        }

        return cloudSearchResponse();
      }

      return mediaSearchResponse();
    });

    const { host, root } = renderSearchPageShell();

    await act(async () => {
      await flushPromises();
    });

    const cloudTypeButton = Array.from(host.querySelectorAll("button")).find(
      (button) => button.textContent?.includes("网盘资源"),
    ) as HTMLButtonElement | undefined;

    if (!cloudTypeButton) {
      throw new Error("Cloud search tab button was not rendered");
    }

    await act(async () => {
      cloudTypeButton.click();
    });

    const historySearchButton = host.querySelector(
      'button[aria-label="搜索 庆余年"]',
    ) as HTMLButtonElement | null;

    if (!historySearchButton) {
      throw new Error("History search button was not rendered");
    }

    await act(async () => {
      historySearchButton.click();
    });

    await act(async () => {
      await flushPromises();
    });

    const alert = host.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain("网盘搜索功能未启用。");

    const retryButton = Array.from(host.querySelectorAll("button")).find(
      (button) => button.textContent?.includes("重试"),
    ) as HTMLButtonElement | undefined;

    if (!retryButton) {
      throw new Error("Retry button was not rendered");
    }

    await act(async () => {
      retryButton.click();
    });

    await act(async () => {
      await flushPromises();
    });

    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(host.textContent).toContain("庆余年 4K 夸克合集");

    act(() => {
      root.unmount();
    });
  });

  it("renders progressive cloud SSE results as each drive source returns", async () => {
    const encoder = new TextEncoder();
    let streamController: ReadableStreamDefaultController<Uint8Array> | null =
      null;

    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;

      if (url === "/api/search/histories") {
        return searchHistoryResponse();
      }

      if (url.startsWith("/api/search/cloud")) {
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            streamController = controller;
            controller.enqueue(
              encoder.encode(
                'event: start\ndata: {"total":2,"driveTypes":[{"key":"quark","label":"夸克网盘"},{"key":"baidu","label":"百度网盘"}]}\n\n',
              ),
            );
            controller.enqueue(
              encoder.encode(
                'event: result\ndata: {"driveType":"quark","driveLabel":"夸克网盘","completed":1,"total":2,"items":[{"id":"quark:0:u1","driveType":"quark","driveLabel":"夸克网盘","title":"三体 夸克首屏结果","url":"https://pan.quark.cn/s/first","password":"","datetime":"","source":"","images":[]}]}\n\n',
              ),
            );
          },
        });

        return new Response(body, {
          headers: { "Content-Type": "text/event-stream" },
        });
      }

      return mediaSearchResponse();
    });

    const { host, root } = renderSearchPageShell();

    await act(async () => {
      await flushPromises();
    });

    const cloudTypeButton = Array.from(host.querySelectorAll("button")).find(
      (button) => button.textContent?.includes("网盘资源"),
    ) as HTMLButtonElement | undefined;

    if (!cloudTypeButton) {
      throw new Error("Cloud search tab button was not rendered");
    }

    await act(async () => {
      cloudTypeButton.click();
    });

    const historySearchButton = host.querySelector(
      'button[aria-label="搜索 庆余年"]',
    ) as HTMLButtonElement | null;

    if (!historySearchButton) {
      throw new Error("History search button was not rendered");
    }

    await act(async () => {
      historySearchButton.click();
    });

    await act(async () => {
      await flushPromises();
    });

    expect(host.textContent).toContain("正在搜索 1/2 · 已找到 1 条");
    expect(host.textContent).toContain("三体 夸克首屏结果");
    expect(host.textContent).toContain("正在搜索更多网盘资源…");

    await act(async () => {
      streamController?.enqueue(
        encoder.encode(
          'event: result\ndata: {"driveType":"baidu","driveLabel":"百度网盘","completed":2,"total":2,"items":[{"id":"baidu:1:u2","driveType":"baidu","driveLabel":"百度网盘","title":"三体 百度后续结果","url":"https://pan.baidu.com/s/second","password":"","datetime":"","source":"","images":[]}]}\n\n',
        ),
      );
      streamController?.enqueue(
        encoder.encode(
          'event: complete\ndata: {"query":"庆余年","total":2,"items":[],"driveTypes":[]}\n\n',
        ),
      );
      streamController?.close();
      await flushPromises();
    });

    expect(host.textContent).toContain("三体 夸克首屏结果");
    expect(host.textContent).toContain("三体 百度后续结果");
    expect(host.textContent).toContain("共找到 2 条");
    expect(host.textContent).not.toContain("正在搜索更多网盘资源…");

    act(() => {
      root.unmount();
    });
  });

  it("loads and deletes search history through the history API", async () => {
    fetchMock.mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url;

        if (
          url === "/api/search/histories/%E5%BA%86%E4%BD%99%E5%B9%B4" &&
          init?.method === "DELETE"
        ) {
          return searchHistoryResponse(["沙丘"]);
        }

        if (url === "/api/search/histories") {
          return searchHistoryResponse(["庆余年", "沙丘"]);
        }

        return mediaSearchResponse();
      },
    );

    const { host, root } = renderSearchPageShell();

    await act(async () => {
      await flushPromises();
    });

    expect(host.textContent).toContain("庆余年");
    expect(host.textContent).toContain("沙丘");

    const deleteButton = host.querySelector(
      'button[aria-label="删除搜索历史 庆余年"]',
    ) as HTMLButtonElement | null;

    if (!deleteButton) {
      throw new Error("Search history delete button was not rendered");
    }

    await act(async () => {
      deleteButton.click();
    });

    await act(async () => {
      await flushPromises();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/search/histories/%E5%BA%86%E4%BD%99%E5%B9%B4",
      {
        headers: {
          Accept: "application/json",
        },
        method: "DELETE",
      },
    );
    expect(host.textContent).not.toContain("庆余年");
    expect(host.textContent).toContain("沙丘");

    act(() => {
      root.unmount();
    });
  });
});
