// @vitest-environment happy-dom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAntdMock } from "@/test/antd-mock";
import { createPlaceholderImageUrl } from "@/shared/media/placeholder-image";
import { PlayPageShell } from "./play-page-shell";
import type { PlayPageData } from "../domain/playback-page-data";

type ArtplayerEventName =
  | `video:${string}`
  | "artplayerPluginDanmuku:config"
  | "destroy"
  | "error"
  | "fullscreen"
  | "fullscreenWeb";
type ArtplayerHandler = (...args: unknown[]) => void;
type ArtplayerInitOptions = {
  container?: HTMLElement;
  customType?: {
    m3u8?: (video: HTMLVideoElement, url: string, art: FakeArtplayer) => void;
  };
  moreVideoAttr?: Record<string, unknown>;
  playbackRate?: boolean;
  plugins?: Array<{ name?: string }>;
  poster?: string;
  settings?: Array<{
    html?: string;
    name?: string;
    onSwitch?: (item: { switch?: boolean }) => boolean | Promise<boolean>;
    selector?: Array<{ default?: boolean; html?: string; value?: number }>;
    switch?: boolean;
  }>;
  url: string;
};

const artplayerState = vi.hoisted(() => ({
  instances: [] as FakeArtplayer[],
  controls: [] as Array<{
    click?: () => void;
    html?: string;
    name?: string;
    position?: string;
    tooltip?: string;
    index?: number;
  }>,
  danmakuLoads: [] as unknown[][],
  danmakuOptions: [] as Array<Record<string, unknown>>,
  onConstruct: null as ((art: FakeArtplayer) => void) | null,
  options: [] as ArtplayerInitOptions[],
  settings: [] as Array<{ name?: string; html?: string }>,
}));
const hlsState = vi.hoisted(() => ({
  instances: [] as Array<Record<string, unknown>>,
  isSupported: false,
  players: [] as Array<{ emit: (event: string, data?: unknown) => void }>,
}));
const toastState = vi.hoisted(() => ({
  error: vi.fn(),
}));

class FakeArtplayer {
  currentTime = 0;
  duration = 2708;
  hls: unknown;
  muted = false;
  notice = { show: "" };
  playbackRate = 1;
  playing = false;
  poster = "";
  url: string;
  video = {
    readyState: 2,
    seeking: false,
    videoHeight: 720,
    videoWidth: 1280,
  } as HTMLVideoElement;
  volume = 0;
  plugins: Record<string, unknown> = {};
  template: { $player: HTMLElement };
  controls = {
    add: (option: {
      click?: () => void;
      html?: string;
      name?: string;
      position?: string;
      tooltip?: string;
      index?: number;
    }) => {
      artplayerState.controls.push(option);
      return document.createElement("div");
    },
  };
  setting = {
    add: (option: { name?: string; html?: string }) => {
      artplayerState.settings.push(option);
      return this;
    },
  };
  private handlers = new Map<ArtplayerEventName, ArtplayerHandler[]>();

  constructor(options: ArtplayerInitOptions) {
    this.url = options.url;
    this.poster = options.poster ?? "";
    const playerElement = document.createElement("div");
    playerElement.className = "art-video-player";
    if (options.container instanceof HTMLElement) {
      options.container.append(playerElement);
    }
    this.template = { $player: playerElement };
    this.plugins = Object.fromEntries((options.plugins ?? []).map((plugin) => [plugin.name, plugin]));
    artplayerState.onConstruct?.(this);
    artplayerState.options.push(options);
    artplayerState.instances.push(this);
  }

  on(name: ArtplayerEventName, handler: ArtplayerHandler) {
    this.handlers.set(name, [...(this.handlers.get(name) ?? []), handler]);
  }

  emit(name: ArtplayerEventName, ...args: unknown[]) {
    for (const handler of this.handlers.get(name) ?? []) {
      handler(...args);
    }
  }

  destroy() {}

  pause() {
    this.playing = false;
  }

  async play() {
    this.playing = true;
  }

  async switchUrl(url: string) {
    this.url = url;
    this.emit("video:loadedmetadata", new Event("loadedmetadata"));
    this.currentTime = 0;
  }
}

vi.mock("artplayer", () => ({
  default: FakeArtplayer,
}));

vi.mock("artplayer-plugin-danmuku", () => ({
  default: (options: Record<string, unknown>) => {
    artplayerState.danmakuOptions.push(options);

    const plugin = {
      color: "#FFFFFF",
      emitter: false,
      fontSize: 20,
      load: vi.fn(async (danmuku?: unknown[]) => {
        artplayerState.danmakuLoads.push(danmuku ?? []);
        return plugin;
      }),
      margin: [10, "75%"],
      mode: 0,
      modes: [0, 1, 2],
      opacity: 0.85,
      option: {
        ...options,
        speed: Math.min(10, Number(options.speed ?? 5)),
      },
      speed: 7.5,
      name: "artplayerPluginDanmuku",
      antiOverlap: true,
      isStop: false,
      start: vi.fn(() => {
        plugin.isStop = false;
      }),
      stop: vi.fn(() => {
        plugin.isStop = true;
      }),
      synchronousPlayback: true,
      visible: true,
    };

    return plugin;
  },
}));

vi.mock("hls.js", () => ({
  default: class FakeHls {
    static Events = { ERROR: "error", LEVEL_LOADED: "hlsLevelLoaded" };
    static ErrorTypes = {
      MEDIA_ERROR: "mediaError",
      NETWORK_ERROR: "networkError",
    };

    static isSupported() {
      return hlsState.isSupported;
    }

    private handlers = new Map<string, Array<(...args: unknown[]) => void>>();

    constructor(options: Record<string, unknown>) {
      hlsState.instances.push(options);
      hlsState.players.push(this);
    }

    attachMedia() {}

    destroy() {}

    loadSource() {}

    on(event: string, handler: (...args: unknown[]) => void) {
      this.handlers.set(event, [...(this.handlers.get(event) ?? []), handler]);
    }

    emit(event: string, data?: unknown) {
      for (const handler of this.handlers.get(event) ?? []) {
        handler(event, data);
      }
    }
  },
}));

vi.mock("antd", () => createAntdMock({ message: toastState }));

vi.mock("next/image", () => ({
  default: ({ alt, src }: { alt?: string; src?: string | { src?: string } }) => (
    <span data-alt={alt} data-src={typeof src === "string" ? src : src?.src ?? ""} />
  ),
}));

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ favorites: [] }))));
});

afterEach(() => {
  document.body.innerHTML = "";
  artplayerState.instances = [];
  artplayerState.controls = [];
  artplayerState.danmakuLoads = [];
  artplayerState.danmakuOptions = [];
  artplayerState.onConstruct = null;
  artplayerState.options = [];
  artplayerState.settings = [];
  hlsState.instances = [];
  hlsState.isSupported = false;
  hlsState.players = [];
  toastState.error.mockReset();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

function createInitialData(): PlayPageData {
    return {
      area: "电影天堂资源",
      category: "剧集",
      index: "2026:tv:资源站标题",
      play_episodes: 1,
      description: "播放详情简介",
      episodes: [{ duration: "未知", number: 1, title: "第1集" }],
      original_title: "剧集",
      cover_default: "https://image.test/poster.jpg",
      cover: "https://image.test/poster.jpg",
      progress_id: "80474",
      progress_source: "dyttzyapi.com",
      rating: "暂无",
      source_name: "电影天堂资源",
      sources: [
      {
        id: "episode-1",
        latency: "在线播放",
        name: "第1集",
        quality: "HLS",
        status: "流畅",
        url: "https://media.test/1.m3u8",
      },
    ],
    tags: ["更新至1集"],
    title: "资源站标题",
    year: "2026",
  };
}

describe("PlayPageShell client playback cover", () => {
  it("uses the server favorite state and toggles the playback detail favorite button through the item API", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

      if (url === "/api/favorites/dyttzyapi.com/80474" && init?.method === "DELETE") {
        return new Response(JSON.stringify({ favorites: [] }));
      }

      if (url === "/api/favorites/dyttzyapi.com/80474" && init?.method === "POST") {
        return new Response(JSON.stringify({ favorite: {} }), { status: 201 });
      }

      return new Response(null, { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const initialData = createInitialData();
    initialData.is_favorite = true;

    await act(async () => {
      root.render(<PlayPageShell initialData={initialData} />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(fetchMock).not.toHaveBeenCalledWith("/api/favorites", expect.anything());

    const unfavoriteButton = [...host.querySelectorAll("button")]
      .find((button) => button.textContent?.includes("已收藏")) as HTMLButtonElement | undefined;

    if (!unfavoriteButton) {
      throw new Error("Loaded favorite button was not rendered");
    }

    await act(async () => {
      unfavoriteButton.click();
    });

    expect(fetchMock).toHaveBeenCalledWith("/api/favorites/dyttzyapi.com/80474", {
      headers: { Accept: "application/json" },
      method: "DELETE",
    });

    const favoriteButton = [...host.querySelectorAll("button")]
      .find((button) => button.textContent?.includes("收藏") && !button.textContent?.includes("已收藏")) as HTMLButtonElement | undefined;

    if (!favoriteButton) {
      throw new Error("Favorite button was not rendered after delete");
    }

    await act(async () => {
      favoriteButton.click();
    });

    expect(fetchMock).toHaveBeenCalledWith("/api/favorites/dyttzyapi.com/80474", {
      headers: { Accept: "application/json" },
      method: "POST",
    });

    act(() => {
      root.unmount();
    });
  });

  it("shows the current source name before the tags and omits the original title line", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(<PlayPageShell initialData={createInitialData()} />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const infoSection = host.querySelectorAll("section")[1] as HTMLElement | undefined;

    if (!infoSection) {
      throw new Error("Playback info section was not rendered");
    }

    const text = infoSection.textContent ?? "";

    expect(text).not.toContain("剧集");
    expect(text.indexOf("电影天堂资源")).toBeGreaterThanOrEqual(0);
    expect(text.indexOf("更新至1集")).toBeGreaterThan(text.indexOf("电影天堂资源"));

    act(() => {
      root.unmount();
    });
  });

  it("opens the episode group containing the current playback episode", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const initialData = createInitialData();
    initialData.play_episodes = 60;
    initialData.episodes = Array.from({ length: 60 }, (_, index) => ({
      duration: "未知",
      number: index + 1,
      title: `第${index + 1}集`,
    }));

    await act(async () => {
      root.render(<PlayPageShell initialData={initialData} />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(host.querySelector('button[aria-label="第60集 未知"]')).not.toBeNull();

    act(() => {
      root.unmount();
    });
  });

  it("starts playback on the saved episode when progress has been restored", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const initialData = createInitialData();
    initialData.play_episodes = 2;
    initialData.sources = [
      {
        id: "episode-1",
        latency: "在线播放",
        name: "第1集",
        quality: "HLS",
        status: "流畅",
        url: "https://media.test/1.m3u8",
      },
      {
        id: "episode-2",
        latency: "在线播放",
        name: "第2集",
        quality: "HLS",
        status: "流畅",
        url: "https://media.test/2.m3u8",
      },
    ];
    initialData.episodes = [
      { duration: "未知", number: 1, title: "第1集" },
      { duration: "未知", number: 2, title: "第2集" },
    ];

    await act(async () => {
      root.render(<PlayPageShell initialData={initialData} />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const art = artplayerState.instances[0];

    if (!art) {
      throw new Error("Artplayer was not initialized");
    }

    expect(art.url).toBe("https://media.test/2.m3u8");
    expect(host.textContent).toContain("第 2 集");

    act(() => {
      root.unmount();
    });
  });

  it("registers Artplayer controls and leaves the built-in playback speed setting available", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(<PlayPageShell initialData={createInitialData()} />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(artplayerState.controls.map((control) => control.name)).toEqual([
      "mixtv-skip-backward",
      "mixtv-skip-forward",
      "mixtv-next-episode",
    ]);
    expect(artplayerState.controls.find((control) => control.name === "mixtv-next-episode")?.html).toContain(
      'data-icon="forward"',
    );
    expect(artplayerState.controls.map((control) => control.position)).toEqual(["left", "left", "left"]);
    expect(artplayerState.controls.map((control) => control.index)).toEqual([11, 12, 13]);
    expect(artplayerState.settings).toEqual([]);

    act(() => {
      root.unmount();
    });
  });

  it("loads danmaku items from the playback danmaku API into the plugin", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

      if (url === `/api/play/danmaku?${new URLSearchParams({ title: "资源站标题 S01E01", play_episodes: "1" })}`) {
        return new Response(
          JSON.stringify({
            loadMode: "full",
            items: [
              {
                text: "这女的戏份真多",
                time: 0,
                mode: 0,
              },
            ],
            segments: [],
            episodeId: "episode-1",
          }),
        );
      }

      return new Response(JSON.stringify({ favorites: [] }));
    });
    vi.stubGlobal("fetch", fetchMock);

    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(<PlayPageShell initialData={createInitialData()} />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      `/api/play/danmaku?${new URLSearchParams({ title: "资源站标题 S01E01", play_episodes: "1" })}`,
      expect.objectContaining({ headers: { Accept: "application/json" } }),
    );
    expect(artplayerState.danmakuLoads).toEqual([
      [],
      [
        {
          text: "这女的戏份真多",
          time: 0,
          mode: 0,
        },
      ],
    ]);

    act(() => {
      root.unmount();
    });
  });

  it("reloads segment danmaku for the next episode and drops in-flight segments from the previous episode", async () => {
    const ep1DanmakuUrl = `/api/play/danmaku?${new URLSearchParams({ title: "资源站标题 S01E01", play_episodes: "1" })}`;
    const ep2DanmakuUrl = `/api/play/danmaku?${new URLSearchParams({ title: "资源站标题 S01E02", play_episodes: "2" })}`;
    // ep1 segment 0 is held back so it resolves only after the episode switch,
    // simulating an in-flight request from the previous episode.
    let resolveEp1Segment0: ((items: unknown[]) => void) | undefined;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

      if (url === ep1DanmakuUrl) {
        return new Response(
          JSON.stringify({
            loadMode: "segment",
            items: [],
            segments: [
              { start: 0, end: 60, url: "https://upstream.test/ep1/seg0", type: "xml", data: "ep1-seg0-data" },
              { start: 60, end: 120, url: "https://upstream.test/ep1/seg1", type: "xml" },
            ],
            episodeId: "episode-1",
          }),
        );
      }

      if (url === ep2DanmakuUrl) {
        return new Response(
          JSON.stringify({
            loadMode: "segment",
            items: [],
            segments: [
              { start: 0, end: 60, url: "https://upstream.test/ep2/seg0", type: "xml" },
              { start: 60, end: 120, url: "https://upstream.test/ep2/seg1", type: "xml" },
            ],
            episodeId: "episode-2",
          }),
        );
      }

      if (url === "/api/play/danmaku" && init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as { segment: { url: string } };

        if (body.segment.url === "https://upstream.test/ep1/seg0") {
          return new Promise<Response>((resolve) => {
            resolveEp1Segment0 = (items: unknown[]) =>
              resolve(new Response(JSON.stringify({ items })));
          });
        }

        if (body.segment.url === "https://upstream.test/ep1/seg1") {
          return new Response(
            JSON.stringify({ items: [{ text: "ep1-seg1", time: 61, mode: 0 }] }),
          );
        }

        if (body.segment.url === "https://upstream.test/ep2/seg0") {
          return new Response(
            JSON.stringify({ items: [{ text: "ep2-seg0", time: 2, mode: 0 }] }),
          );
        }

        if (body.segment.url === "https://upstream.test/ep2/seg1") {
          return new Response(
            JSON.stringify({ items: [{ text: "ep2-seg1", time: 62, mode: 0 }] }),
          );
        }
      }

      return new Response(JSON.stringify({ favorites: [] }));
    });
    vi.stubGlobal("fetch", fetchMock);

    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const initialData = createInitialData();
    initialData.sources = [
      {
        id: "episode-1",
        latency: "在线播放",
        name: "第1集",
        quality: "HLS",
        status: "流畅",
        url: "https://media.test/1.m3u8",
      },
      {
        id: "episode-2",
        latency: "在线播放",
        name: "第2集",
        quality: "HLS",
        status: "流畅",
        url: "https://media.test/2.m3u8",
      },
    ];
    initialData.episodes = [
      { duration: "未知", number: 1, title: "第1集" },
      { duration: "未知", number: 2, title: "第2集" },
    ];

    await act(async () => {
      root.render(<PlayPageShell initialData={initialData} />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    // ep1 segment 0 is still in-flight; only the CLEAR and segment 1 land in the plugin.
    expect(artplayerState.danmakuLoads).toEqual([
      [],
      [{ text: "ep1-seg1", time: 61, mode: 0 }],
    ]);

    const nextEpisodeButton = [...host.querySelectorAll("button")].find(
      (button) => button.textContent?.trim() === "2",
    ) as HTMLButtonElement | undefined;

    if (!nextEpisodeButton) {
      throw new Error("Episode button was not rendered");
    }

    await act(async () => {
      nextEpisodeButton.click();
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    // After switching to episode 2: a fresh CLEAR, then episode 2 segments 0 and 1.
    expect(fetchMock).toHaveBeenCalledWith(
      ep2DanmakuUrl,
      expect.objectContaining({ headers: { Accept: "application/json" } }),
    );
    expect(artplayerState.danmakuLoads).toEqual([
      [],
      [{ text: "ep1-seg1", time: 61, mode: 0 }],
      [],
      [{ text: "ep2-seg0", time: 2, mode: 0 }],
      [{ text: "ep2-seg1", time: 62, mode: 0 }],
    ]);

    // The in-flight episode 1 segment 0 finally resolves; it must NOT pollute episode 2.
    await act(async () => {
      resolveEp1Segment0?.([{ text: "ep1-seg0-late", time: 5, mode: 0 }]);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(artplayerState.danmakuLoads).toEqual([
      [],
      [{ text: "ep1-seg1", time: 61, mode: 0 }],
      [],
      [{ text: "ep2-seg0", time: 2, mode: 0 }],
      [{ text: "ep2-seg1", time: 62, mode: 0 }],
    ]);

    act(() => {
      root.unmount();
    });
  });

  it("restores the saved playback volume before rendering the player", async () => {
    localStorage.setItem("mixtv.playback.volume", "83");

    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(<PlayPageShell initialData={createInitialData()} />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(artplayerState.instances[0]?.volume).toBeCloseTo(0.83, 2);

    act(() => {
      root.unmount();
    });
  });

  it("puts strong buffering in the player settings before playback speed and applies expanded HLS buffer settings", async () => {
    hlsState.isSupported = true;
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(<PlayPageShell initialData={createInitialData()} />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    const art = artplayerState.instances.at(-1);
    const options = artplayerState.options.at(-1);

    if (!art || !options) {
      throw new Error("Artplayer was not initialized");
    }

    expect(options.playbackRate).toBe(false);
    expect(options.settings?.map((setting) => setting.name)).toEqual([
      "mixtv-strong-buffering",
      "mixtv-playback-rate",
    ]);
    expect(options.settings?.[0]).toMatchObject({
      html: "强力缓冲",
      switch: false,
    });
    expect(options.settings?.[1]).toMatchObject({
      html: "播放速度",
    });
    expect(localStorage.getItem("mixtv.playback.strong-buffering")).toBeNull();

    const strongBufferingSetting = options.settings?.[0];

    if (!strongBufferingSetting?.onSwitch) {
      throw new Error("Strong buffering setting was not initialized");
    }

    await act(async () => {
      await strongBufferingSetting.onSwitch({ switch: false });
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(localStorage.getItem("mixtv.playback.strong-buffering")).toBe("true");

    const updatedArt = artplayerState.instances.at(-1);
    const updatedOptions = artplayerState.options.at(-1);

    if (!updatedArt || !updatedOptions?.customType?.m3u8) {
      throw new Error("Artplayer HLS custom type was not initialized");
    }

    expect(updatedOptions.settings?.[0]).toMatchObject({
      html: "强力缓冲",
      switch: true,
    });

    updatedOptions.customType.m3u8(
      { canPlayType: () => "" } as unknown as HTMLVideoElement,
      "https://media.test/1.m3u8",
      updatedArt,
    );

    expect(hlsState.instances.at(-1)).toMatchObject({
      backBufferLength: 300,
      maxBufferLength: 240,
      maxMaxBufferLength: 600,
    });

    act(() => {
      root.unmount();
    });
  });

  it("restores and persists saved playback danmaku settings", async () => {
    localStorage.setItem(
      "mixtv.playback.danmaku",
      JSON.stringify({
        antiOverlap: false,
        emitter: true,
        fontSize: 28,
        margin: [10, "50%"],
        mode: 2,
        modes: [0, 2],
        opacity: 0.66,
        speed: 8,
        synchronousPlayback: false,
        visible: false,
      }),
    );

    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(<PlayPageShell initialData={createInitialData()} />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(artplayerState.danmakuOptions.at(-1)).toEqual(
      expect.objectContaining({
        antiOverlap: false,
        emitter: true,
        fontSize: 28,
        margin: [10, "50%"],
        mode: 2,
        modes: [0, 2],
        opacity: 0.66,
        speed: 8,
        synchronousPlayback: false,
        visible: false,
      }),
    );

    const art = artplayerState.instances[0];

    if (!art) {
      throw new Error("Artplayer was not initialized");
    }

    art.volume = 0.61;
    art.emit("video:volumechange", new Event("volumechange"));

    expect(localStorage.getItem("mixtv.playback.volume")).toBe("61");

    art.emit("artplayerPluginDanmuku:config", {
      antiOverlap: true,
      emitter: false,
      fontSize: 24,
      margin: [10, 10],
      mode: 1,
      modes: [0, 1, 2],
      opacity: 0.7,
      speed: 7.5,
      synchronousPlayback: true,
      visible: true,
    });

    expect(localStorage.getItem("mixtv.playback.danmaku")).toBe(
      JSON.stringify({
        antiOverlap: true,
        color: "#FFFFFF",
        emitter: false,
        fontSize: 24,
        margin: [10, 10],
        mode: 1,
        modes: [0, 1, 2],
        opacity: 0.7,
        speed: 7.5,
        synchronousPlayback: true,
        visible: true,
      }),
    );

    act(() => {
      root.unmount();
    });
  });

  it("uses extended danmaku speed steps and restores uncapped speeds past the plugin 10s limit", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(<PlayPageShell initialData={createInitialData()} />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(artplayerState.danmakuOptions.at(-1)).toEqual(
      expect.objectContaining({
        speed: 15,
        SPEED: {
          min: 0,
          max: 4,
          steps: [
            { name: "极慢", value: 24 },
            { name: "较慢", value: 19, hide: true },
            { name: "适中", value: 15 },
            { name: "较快", value: 11, hide: true },
            { name: "极快", value: 8 },
          ],
        },
      }),
    );

    const defaultArt = artplayerState.instances.at(-1);
    const defaultPlugin = defaultArt?.plugins.artplayerPluginDanmuku as
      | { option?: { speed?: number } }
      | undefined;
    expect(defaultPlugin?.option?.speed).toBe(15);

    act(() => {
      root.unmount();
    });

    localStorage.setItem(
      "mixtv.playback.danmaku",
      JSON.stringify({
        speed: 24,
      }),
    );
    artplayerState.onConstruct = (art) => {
      art.template.$player.innerHTML = `
        <div class="apd-config-speed">
          <div class="apd-slider">
            <div class="apd-slider-dot" style="left: 50%"></div>
          </div>
          <div class="apd-value">适中</div>
        </div>
      `;
    };

    const secondHost = document.createElement("div");
    document.body.append(secondHost);
    const secondRoot = createRoot(secondHost);

    await act(async () => {
      secondRoot.render(<PlayPageShell initialData={createInitialData()} />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    const art = artplayerState.instances.at(-1);

    if (!art) {
      throw new Error("Artplayer was not initialized");
    }

    const plugin = art.plugins.artplayerPluginDanmuku as
      | { option?: { speed?: number } }
      | undefined;
    expect(plugin?.option?.speed).toBe(24);
    expect(
      art.template.$player.querySelector(".apd-config-speed .apd-value")?.textContent,
    ).toBe("极慢");
    expect(
      art.template.$player.querySelector<HTMLElement>(".apd-config-speed .apd-slider-dot")
        ?.style.left,
    ).toBe("0%");

    const emittedOption: Record<string, unknown> = {
      antiOverlap: true,
      color: "#FFFFFF",
      emitter: false,
      fontSize: 20,
      margin: [10, "75%"],
      mode: 0,
      modes: [0, 1, 2],
      opacity: 0.85,
      speed: 10,
      synchronousPlayback: true,
      visible: true,
    };

    art.emit("artplayerPluginDanmuku:config", emittedOption);

    expect(emittedOption.speed).toBe(24);
    expect(JSON.parse(localStorage.getItem("mixtv.playback.danmaku") ?? "{}")).toMatchObject({
      speed: 24,
    });

    act(() => {
      secondRoot.unmount();
    });
  });

  it("auto-skips detected m3u8 ads by default and waits until video metadata is seekable", async () => {
    hlsState.isSupported = true;
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(<PlayPageShell initialData={createInitialData()} />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    const art = artplayerState.instances.at(-1);
    const options = artplayerState.options.at(-1);
    if (!art || !options?.customType?.m3u8) {
      throw new Error("Artplayer HLS custom type was not initialized");
    }

    options.customType.m3u8(
      { canPlayType: () => "" } as unknown as HTMLVideoElement,
      "https://media.test/1.m3u8",
      art,
    );

    const hls = hlsState.players.at(-1);
    if (!hls) {
      throw new Error("FakeHls was not initialized");
    }

    const fragments = [
      { cc: 0, start: 0, duration: 15, url: "https://ad.test/ad/0.ts" },
      { cc: 1, start: 15, duration: 60, url: "https://cdn.test/main/0.ts" },
      { cc: 2, start: 75, duration: 15, url: "https://ad.test/ad/1.ts" },
      { cc: 3, start: 90, duration: 60, url: "https://cdn.test/main/1.ts" },
    ];

    // Pre-roll ad detected before metadata is ready: must not jump or burn skip key yet.
    art.duration = 0;
    (art.video as { readyState: number }).readyState = 0;
    art.currentTime = 2;

    await act(async () => {
      hls.emit("hlsLevelLoaded", { details: { fragments } });
      art.emit("video:timeupdate", new Event("timeupdate"));
    });

    expect(art.currentTime).toBe(2);

    // Once metadata loads, loadedmetadata re-evaluates and skips pre-roll ad (0-15s -> 15.2s).
    art.duration = 150;
    (art.video as { readyState: number }).readyState = 2;

    await act(async () => {
      art.emit("video:loadedmetadata", new Event("loadedmetadata"));
    });

    expect(art.currentTime).toBeCloseTo(15.2, 2);

    // Mid-roll ad (75-90s -> 90.2s) auto-skips on timeupdate under default settings.
    art.currentTime = 78;
    await act(async () => {
      art.emit("video:timeupdate", new Event("timeupdate"));
    });

    expect(art.currentTime).toBeCloseTo(90.2, 2);
    expect(art.notice.show).toContain("已自动跳过");

    act(() => {
      root.unmount();
    });
  });

  it("evaluates source ad skip mode and series intro/outro skip mode independently", async () => {
    hlsState.isSupported = true;
    localStorage.setItem(
      "mixtv.playback.ad-skip-rules.v1",
      JSON.stringify({
        "dyttzyapi.com": {
          enableAutoDetect: true,
          skipMode: "auto",
          customRanges: [],
        },
      }),
    );
    localStorage.setItem(
      "mixtv.playback.ad-skip-series.v1",
      JSON.stringify({
        "dyttzyapi.com:80474": {
          introOutroSkipMode: "manual",
          introSeconds: 45,
          customRanges: [],
        },
      }),
    );

    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(<PlayPageShell initialData={createInitialData()} />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    const art = artplayerState.instances.at(-1);
    const options = artplayerState.options.at(-1);
    if (!art || !options?.customType?.m3u8) {
      throw new Error("Artplayer HLS custom type was not initialized");
    }

    options.customType.m3u8(
      { canPlayType: () => "" } as unknown as HTMLVideoElement,
      "https://media.test/1.m3u8",
      art,
    );

    const hls = hlsState.players.at(-1);
    if (!hls) {
      throw new Error("FakeHls was not initialized");
    }

    const fragments = [
      { cc: 0, start: 0, duration: 75, url: "https://cdn.test/main/0.ts" },
      { cc: 1, start: 75, duration: 15, url: "https://ad.test/ad/1.ts" },
      { cc: 2, start: 90, duration: 60, url: "https://cdn.test/main/1.ts" },
    ];

    art.duration = 150;
    (art.video as { readyState: number }).readyState = 2;

    await act(async () => {
      hls.emit("hlsLevelLoaded", { details: { fragments } });
      art.currentTime = 10;
      art.emit("video:timeupdate", new Event("timeupdate"));
    });

    // Intro is manual on series+source, so it stays at 10s and exposes manual button.
    expect(art.currentTime).toBe(10);
    expect(host.textContent).toContain("跳过片头");

    // Mid-roll ad is auto on source, so entering 75-90s jumps to 90.2s.
    art.currentTime = 78;
    await act(async () => {
      art.emit("video:timeupdate", new Event("timeupdate"));
    });

    expect(art.currentTime).toBeCloseTo(90.2, 2);

    act(() => {
      root.unmount();
    });
  });

  it("renders a placeholder when playback data is missing", () => {
    const html = renderToStaticMarkup(<PlayPageShell />);

    expect(html).toContain("播放信息不可用");
    expect(html).not.toContain("星河漫游");
    expect(html).not.toContain("aria-label=\"播放进度\"");
  });

  it("marks the playback host for floating glass controls styling", () => {
    const html = renderToStaticMarkup(<PlayPageShell initialData={createInitialData()} />);

    expect(html).toContain('data-mixtv-artplayer="floating-glass-controls"');
  });

  it("shows playable source links when playback lookup fails but the index is available", async () => {
    let now = 0;
    const probeResolvers = new Map<string, () => void>();
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

      if (url === `/api/play/sources?index=${encodeURIComponent("2026:tv:资源站标题")}&keyword=${encodeURIComponent("资源站标题")}`) {
        return new Response(
          'event: start\ndata: {"total":2}\n\nevent: result\ndata: {"id":"80474","key":"alpha","name":"Alpha Source","probe_url":"https://alpha.test/api.php/provide/vod","quality":"1080P","source_name":"Alpha API","total_episodes":2}\n\nevent: result\ndata: {"id":"90475","key":"beta","name":"Beta Source","probe_url":"https://beta.test/api.php/provide/vod","quality":"720P","source_name":"Beta CDN","total_episodes":24}\n\nevent: complete\ndata: {"completed":2,"total":2}\n\n',
          { headers: { "Content-Type": "text/event-stream" } },
        );
      }

      if (url.startsWith("https://alpha.test/api.php/provide/vod")) {
        return new Promise<Response>((resolve) => {
          probeResolvers.set("alpha", () => resolve(new Response(null, { status: 204 })));
        });
      }

      if (url.startsWith("https://beta.test/api.php/provide/vod")) {
        return new Promise<Response>((resolve) => {
          probeResolvers.set("beta", () => resolve(new Response(null, { status: 204 })));
        });
      }

      return new Response(JSON.stringify({ favorites: [] }));
    });
    vi.stubGlobal("fetch", fetchMock);

    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(
        <PlayPageShell
          playbackIndex="2026:tv:资源站标题"
          playbackKeyword="资源站标题"
          playbackPlaceholderError="查询失效，请重新选择片源。"
        />,
      );
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      `/api/play/sources?index=${encodeURIComponent("2026:tv:资源站标题")}&keyword=${encodeURIComponent("资源站标题")}`,
      expect.objectContaining({ headers: { Accept: "text/event-stream" } }),
    );
    const sourceGrid = host.querySelector('[aria-label="可用片源列表"]');
    expect(sourceGrid?.className).toContain("sm:grid-cols-2");
    expect(sourceGrid?.className).toContain("2xl:grid-cols-4");
    expect(host.querySelector('a[href*="source=alpha"][href*="id=80474"]')).not.toBeNull();
    expect(host.querySelector('a[href*="index="]')).toBeNull();
    expect(host.textContent).toContain("Alpha Source");
    expect(host.textContent).toContain("Alpha API");
    expect(host.textContent).toContain("源 alpha");
    expect(host.textContent).toContain("ID 80474");
    expect(host.textContent).toContain("1080P");
    expect(fetchMock.mock.calls.some(([input]) => String(input).startsWith("https://alpha.test/api.php/provide/vod"))).toBe(true);
    expect(fetchMock.mock.calls.some(([input]) => String(input).startsWith("https://beta.test/api.php/provide/vod"))).toBe(true);

    await act(async () => {
      now = 72;
      probeResolvers.get("alpha")?.();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(host.textContent).toContain("72 ms");
    expect(host.textContent).toContain("2 集");
    expect(host.textContent).toContain("Beta Source");
    await act(async () => {
      now = 1450;
      probeResolvers.get("beta")?.();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(host.textContent).toContain("1.4 s");
    expect(host.textContent).toContain("24 集");

    act(() => {
      root.unmount();
    });
  });

  it("uses a generated placeholder image when playback poster data is empty", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const initialData = createInitialData();
    initialData.cover = "";
    initialData.cover_default = "";

    await act(async () => {
      root.render(<PlayPageShell initialData={initialData} />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const placeholderUrl = createPlaceholderImageUrl({
      variant: "poster",
      fileStem: "资源站标题",
      seed: "dyttzyapi.com-80474",
    });

    expect(host.innerHTML).toContain(placeholderUrl);

    act(() => {
      root.unmount();
    });
  });

  it("captures the initial frame before playback starts and clears it when playback begins", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(<PlayPageShell initialData={createInitialData()} />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const art = artplayerState.instances[0];

    if (!art) {
      throw new Error("Artplayer was not initialized");
    }

    const originalCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tagName: string) => {
      if (tagName === "canvas") {
        return {
          getContext: () => ({ drawImage: vi.fn() }),
          height: 0,
          toDataURL: () => "data:image/jpeg;base64,zero-frame",
          width: 0,
        } as unknown as HTMLCanvasElement;
      }

      return originalCreateElement(tagName);
    });

    await act(async () => {
      art.emit("video:canplay", new Event("canplay"));
    });

    expect(art.poster).toBe("data:image/jpeg;base64,zero-frame");

    await act(async () => {
      art.emit("video:play", new Event("play"));
    });

    expect(art.poster).toBe("");

    act(() => {
      root.unmount();
    });
  });

  it("uploads playback progress when playback pauses without restoring the captured cover", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ progress: {} })));
    vi.stubGlobal("fetch", fetchMock);
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(<PlayPageShell initialData={createInitialData()} />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const art = artplayerState.instances[0];

    if (!art) {
      throw new Error("Artplayer was not initialized");
    }

    await act(async () => {
      art.emit("video:canplay", new Event("canplay"));
    });
    await act(async () => {
      art.emit("video:play", new Event("play"));
    });

    art.currentTime = 1061;
    art.duration = 1247;

    await act(async () => {
      art.emit("video:pause");
    });

    expect(art.poster).toBe("");
    expect(fetchMock).toHaveBeenCalledWith("/api/play/progress", {
      body: JSON.stringify({
        id: "80474",
        source: "dyttzyapi.com",
        play_episodes: 1,
        play_time: 1061,
        total_time: 1247,
      }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });

    act(() => {
      root.unmount();
    });
  });

  it("restarts temporary cover capture when switching episodes", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const initialData = createInitialData();
    initialData.play_episodes = 2;
    initialData.sources = [
      {
        id: "episode-1",
        latency: "在线播放",
        name: "第1集",
        quality: "HLS",
        status: "流畅",
        url: "https://media.test/1.m3u8",
      },
      {
        id: "episode-2",
        latency: "在线播放",
        name: "第2集",
        quality: "HLS",
        status: "流畅",
        url: "https://media.test/2.m3u8",
      },
    ];
    initialData.episodes = [
      { duration: "未知", number: 1, title: "第1集" },
      { duration: "未知", number: 2, title: "第2集" },
    ];

    await act(async () => {
      root.render(<PlayPageShell initialData={initialData} />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const art = artplayerState.instances[0];

    if (!art) {
      throw new Error("Artplayer was not initialized");
    }

    const originalCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tagName: string) => {
      if (tagName === "canvas") {
        return {
          getContext: () => ({ drawImage: vi.fn() }),
          height: 0,
          toDataURL: () => "data:image/jpeg;base64,next-frame",
          width: 0,
        } as unknown as HTMLCanvasElement;
      }

      return originalCreateElement(tagName);
    });

    await act(async () => {
      art.emit("video:canplay", new Event("canplay"));
    });
    await act(async () => {
      art.emit("video:play", new Event("play"));
    });

    expect(art.poster).toBe("");

    const episodeButton = [...host.querySelectorAll("button")]
      .find((button) => button.textContent?.trim() === "1") as HTMLButtonElement | undefined;

    if (!episodeButton) {
      throw new Error("Episode button was not rendered");
    }

    await act(async () => {
      episodeButton.click();
    });

    expect(art.poster).toBe("https://image.test/poster.jpg");

    await act(async () => {
      art.emit("video:canplay", new Event("canplay"));
    });

    expect(art.poster).toBe("data:image/jpeg;base64,next-frame");

    act(() => {
      root.unmount();
    });
  });

  it("uploads playback progress periodically while playing", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ progress: {} })));
    vi.stubGlobal("fetch", fetchMock);
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(<PlayPageShell initialData={createInitialData()} />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const art = artplayerState.instances[0];

    if (!art) {
      throw new Error("Artplayer was not initialized");
    }

    art.currentTime = 25;
    art.duration = 1247;

    await act(async () => {
      art.emit("video:play");
    });
    await act(async () => {
      vi.advanceTimersByTime(20000);
    });

    expect(fetchMock).toHaveBeenCalledWith("/api/play/progress", {
      body: JSON.stringify({
        id: "80474",
        source: "dyttzyapi.com",
        play_episodes: 1,
        play_time: 25,
        total_time: 1247,
      }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });

    act(() => {
      root.unmount();
    });
  });

  it("switches to the selected episode source in place and keeps playing when an episode is changed during playback", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const initialData = createInitialData();
    initialData.sources = [
      {
        id: "episode-1",
        latency: "在线播放",
        name: "第1集",
        quality: "HLS",
        status: "流畅",
        url: "https://media.test/1.m3u8",
      },
      {
        id: "episode-2",
        latency: "在线播放",
        name: "第2集",
        quality: "HLS",
        status: "流畅",
        url: "https://media.test/2.m3u8",
      },
    ];
    initialData.episodes = [
      { duration: "未知", number: 1, title: "第1集" },
      { duration: "未知", number: 2, title: "第2集" },
    ];

    await act(async () => {
      root.render(<PlayPageShell initialData={initialData} />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const art = artplayerState.instances[0];

    if (!art) {
      throw new Error("Artplayer was not initialized");
    }

    await act(async () => {
      art.emit("video:play");
    });

    const nextEpisodeButton = [...host.querySelectorAll("button")].find(
      (button) => button.textContent?.trim() === "2",
    ) as HTMLButtonElement | undefined;

    if (!nextEpisodeButton) {
      throw new Error("Episode button was not rendered");
    }

    await act(async () => {
      nextEpisodeButton.click();
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(host.textContent).toContain("第 2 集");
    expect(artplayerState.instances).toHaveLength(1);
    expect(art.url).toBe("https://media.test/2.m3u8");
    expect(art.playing).toBe(true);

    act(() => {
      root.unmount();
    });
  });

  it("starts a newly selected episode from the beginning instead of the previous resume time", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const initialData = createInitialData();
    initialData.play_time = 318;
    initialData.sources = [
      {
        id: "episode-1",
        latency: "在线播放",
        name: "第1集",
        quality: "HLS",
        status: "流畅",
        url: "https://media.test/1.m3u8",
      },
      {
        id: "episode-2",
        latency: "在线播放",
        name: "第2集",
        quality: "HLS",
        status: "流畅",
        url: "https://media.test/2.m3u8",
      },
    ];
    initialData.episodes = [
      { duration: "未知", number: 1, title: "第1集" },
      { duration: "未知", number: 2, title: "第2集" },
    ];

    await act(async () => {
      root.render(<PlayPageShell initialData={initialData} />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const nextEpisodeButton = [...host.querySelectorAll("button")].find(
      (button) => button.textContent?.trim() === "2",
    ) as HTMLButtonElement | undefined;

    if (!nextEpisodeButton) {
      throw new Error("Episode button was not rendered");
    }

    await act(async () => {
      nextEpisodeButton.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    const currentArt = artplayerState.instances.at(-1);

    if (!currentArt) {
      throw new Error("Artplayer was not reinitialized");
    }

    await act(async () => {
      currentArt.emit("video:loadedmetadata", new Event("loadedmetadata"));
    });

    expect(currentArt.url).toBe("https://media.test/2.m3u8");
    expect(currentArt.currentTime).toBe(0);

    act(() => {
      root.unmount();
    });
  });

  it("switches playback sources in place and updates the route", async () => {
    let now = 0;
    let resolveAlphaProbe: (() => void) | undefined;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

      if (url === `/api/play/sources?index=${encodeURIComponent("2026:tv:资源站标题")}&keyword=${encodeURIComponent("资源站标题")}`) {
        return new Response(
          'event: start\ndata: {"total":1}\n\nevent: result\ndata: {"id":"80474","key":"alpha","name":"Alpha Source","probe_url":"https://alpha.test/api.php/provide/vod","quality":"1080P","source_name":"Alpha Source","total_episodes":2}\n\nevent: complete\ndata: {"completed":1,"total":1}\n\n',
          { headers: { "Content-Type": "text/event-stream" } },
        );
      }

      if (url.startsWith("https://alpha.test/api.php/provide/vod")) {
        return new Promise<Response>((resolve) => {
          resolveAlphaProbe = () => resolve(new Response(null, { status: 204 }));
        });
      }

      if (url === "/api/play/source-switch" && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            episodes: [
              { duration: "未知", number: 1, title: "第1集" },
              { duration: "未知", number: 2, title: "第2集" },
            ],
            progress: {
              id: "80474",
              play_episodes: 2,
              play_time: 125,
              source: "alpha",
              total_time: 2708,
            },
            source_name: "Alpha Source",
            sources: [
              {
                id: "episode-1",
                latency: "在线播放",
                name: "第1集",
                quality: "HLS",
                status: "流畅",
                url: "https://media.test/1.m3u8",
              },
              {
                id: "episode-2",
                latency: "在线播放",
                name: "第2集",
                quality: "HLS",
                status: "流畅",
                url: "https://media.test/2.m3u8",
              },
            ],
          }),
          { headers: { "Content-Type": "application/json" } },
        );
      }

      return new Response(JSON.stringify({ favorites: [] }));
    });
    vi.stubGlobal("fetch", fetchMock);

    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(<PlayPageShell initialData={createInitialData()} />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const sourcesTab = [...host.querySelectorAll('button[role="tab"]')]
      .find((button) => button.textContent?.includes("换源")) as HTMLButtonElement | undefined;

    if (!sourcesTab) {
      throw new Error("Playback sources tab was not rendered");
    }

    await act(async () => {
      sourcesTab.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    const sourceButton = [...host.querySelectorAll("button")]
      .find((button) => button.textContent?.includes("Alpha Source")) as HTMLButtonElement | undefined;

    if (!sourceButton) {
      throw new Error("Playback source button was not rendered");
    }

    expect(fetchMock.mock.calls.some(([input]) => String(input).startsWith("https://alpha.test/api.php/provide/vod"))).toBe(true);

    await act(async () => {
      now = 125;
      resolveAlphaProbe?.();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(sourceButton.textContent).toContain("延迟 125 ms");

    await act(async () => {
      sourceButton.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    const switchCall = fetchMock.mock.calls.find(([input, init]) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      return url === "/api/play/source-switch" && init?.method === "POST";
    });

    if (!switchCall) {
      throw new Error("Playback source switch request was not sent");
    }

    const [, switchInit] = switchCall;
    const switchBody = JSON.parse(String(switchInit?.body)) as Record<string, unknown>;

    expect(switchBody).toMatchObject({
      currentId: "80474",
      currentSource: "dyttzyapi.com",
    });
    expect(window.location.search).toContain("source=alpha");
    expect(window.location.search).toContain("id=80474");

    const infoSection = host.querySelectorAll("section")[1] as HTMLElement | undefined;

    if (!infoSection) {
      throw new Error("Playback info section was not rendered after source switch");
    }

    expect(infoSection.textContent ?? "").toContain("Alpha Source");

    act(() => {
      root.unmount();
    });
  });

  it("uploads progress to the new playback resource after switching sources", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

      if (url === `/api/play/sources?index=${encodeURIComponent("2026:tv:资源站标题")}&keyword=${encodeURIComponent("资源站标题")}`) {
        return new Response(
          'event: start\ndata: {"total":1}\n\nevent: result\ndata: {"id":"80474","key":"alpha","name":"Alpha Source","quality":"1080P","source_name":"Alpha Source","total_episodes":1}\n\nevent: complete\ndata: {"completed":1,"total":1}\n\n',
          { headers: { "Content-Type": "text/event-stream" } },
        );
      }

      if (url === "/api/play/source-switch" && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            episodes: [{ duration: "未知", number: 1, title: "第1集" }],
            progress: {
              id: "80474",
              play_episodes: 1,
              play_time: 125,
              source: "alpha",
              total_time: 2708,
            },
            source_name: "Alpha Source",
            sources: [
              {
                id: "episode-1",
                latency: "在线播放",
                name: "第1集",
                quality: "HLS",
                status: "流畅",
                url: "https://media.test/alpha-1.m3u8",
              },
            ],
          }),
          { headers: { "Content-Type": "application/json" } },
        );
      }

      return new Response(JSON.stringify({}));
    });
    vi.stubGlobal("fetch", fetchMock);

    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(<PlayPageShell initialData={createInitialData()} />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const initialArt = artplayerState.instances[0];

    if (!initialArt) {
      throw new Error("Artplayer was not initialized");
    }

    const sourcesTab = [...host.querySelectorAll('button[role="tab"]')]
      .find((button) => button.textContent?.includes("换源")) as HTMLButtonElement | undefined;

    if (!sourcesTab) {
      throw new Error("Playback sources tab was not rendered");
    }

    await act(async () => {
      sourcesTab.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    const sourceButton = [...host.querySelectorAll("button")]
      .find((button) => button.textContent?.includes("Alpha Source")) as HTMLButtonElement | undefined;

    if (!sourceButton) {
      throw new Error("Playback source button was not rendered");
    }

    await act(async () => {
      sourceButton.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    initialArt.currentTime = 180;
    initialArt.duration = 2708;

    await act(async () => {
      initialArt.emit("video:pause");
      await Promise.resolve();
    });

    const progressCalls = fetchMock.mock.calls.filter(([input, init]) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      return url === "/api/play/progress" && init?.method === "POST";
    });

    expect(progressCalls.map(([input]) => input)).toEqual([
      "/api/play/progress",
    ]);
    expect(progressCalls.length).toBeGreaterThan(0);
    const progressBody = JSON.parse(String(progressCalls[0]?.[1]?.body)) as Record<string, unknown>;
    expect(progressBody).toMatchObject({ id: "80474", source: "alpha" });

    act(() => {
      root.unmount();
    });
  });

  it("shows source switch failures through message without rendering page error text", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

      if (url === `/api/play/sources?index=${encodeURIComponent("2026:tv:资源站标题")}&keyword=${encodeURIComponent("资源站标题")}`) {
        return new Response(
          'event: start\ndata: {"total":1}\n\nevent: result\ndata: {"id":"80474","key":"alpha","name":"Alpha Source","quality":"1080P","source_name":"Alpha Source","total_episodes":2}\n\nevent: complete\ndata: {"completed":1,"total":1}\n\n',
          { headers: { "Content-Type": "text/event-stream" } },
        );
      }

      if (url === "/api/play/source-switch" && init?.method === "POST") {
        return new Response(JSON.stringify({ message: "换源失败，请稍后重试。" }), {
          headers: { "Content-Type": "application/json" },
          status: 500,
        });
      }

      return new Response(JSON.stringify({ favorites: [] }));
    });
    vi.stubGlobal("fetch", fetchMock);

    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(<PlayPageShell initialData={createInitialData()} />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const sourcesTab = [...host.querySelectorAll("button")]
      .find((button) => button.textContent?.includes("换源")) as HTMLButtonElement | undefined;

    if (!sourcesTab) {
      throw new Error("Playback sources tab was not rendered");
    }

    await act(async () => {
      sourcesTab.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    const sourceButton = [...host.querySelectorAll("button")]
      .find((button) => button.textContent?.includes("Alpha Source")) as HTMLButtonElement | undefined;

    if (!sourceButton) {
      throw new Error("Playback source button was not rendered");
    }

    await act(async () => {
      sourceButton.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(toastState.error).toHaveBeenCalledWith("换源失败，请稍后重试。");
    expect(host.textContent ?? "").not.toContain("换源失败，请稍后重试。");

    act(() => {
      root.unmount();
    });
  });

  it("preserves live playback time across source switch even when switchUrl resets currentTime to 0", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

      if (url === `/api/play/sources?index=${encodeURIComponent("2026:tv:资源站标题")}&keyword=${encodeURIComponent("资源站标题")}`) {
        return new Response(
          'event: start\ndata: {"total":1}\n\nevent: result\ndata: {"id":"80474","key":"alpha","name":"Alpha Source","quality":"1080P","source_name":"Alpha Source","total_episodes":2}\n\nevent: complete\ndata: {"completed":1,"total":1}\n\n',
          { headers: { "Content-Type": "text/event-stream" } },
        );
      }

      if (url === "/api/play/source-switch" && init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as { play_time: number };
        return new Response(
          JSON.stringify({
            episodes: [{ duration: "未知", number: 1, title: "第1集" }],
            progress: {
              id: "80474",
              play_episodes: 1,
              play_time: body.play_time,
              source: "alpha",
              total_time: 2708,
            },
            source_name: "Alpha Source",
            sources: [
              {
                id: "episode-1",
                latency: "在线播放",
                name: "第1集",
                quality: "HLS",
                status: "流畅",
                url: "https://alpha.media.test/1.m3u8",
              },
            ],
          }),
          { headers: { "Content-Type": "application/json" } },
        );
      }

      return new Response(JSON.stringify({ favorites: [] }));
    });
    vi.stubGlobal("fetch", fetchMock);

    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(<PlayPageShell initialData={createInitialData()} />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const art = artplayerState.instances.at(-1);
    if (!art) {
      throw new Error("Artplayer was not initialized");
    }

    // Advance live art.currentTime without firing video:timeupdate yet.
    art.currentTime = 412.6;

    const sourcesTab = [...host.querySelectorAll('button[role="tab"]')]
      .find((button) => button.textContent?.includes("换源")) as HTMLButtonElement | undefined;
    if (!sourcesTab) {
      throw new Error("Playback sources tab was not rendered");
    }

    await act(async () => {
      sourcesTab.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    const sourceButton = [...host.querySelectorAll("button")]
      .find((button) => button.textContent?.includes("Alpha Source")) as HTMLButtonElement | undefined;
    if (!sourceButton) {
      throw new Error("Playback source button was not rendered");
    }

    await act(async () => {
      sourceButton.click();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    const switchCall = fetchMock.mock.calls.find(([input, init]) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      return url === "/api/play/source-switch" && init?.method === "POST";
    });
    expect(switchCall).toBeDefined();
    const sentBody = JSON.parse(String(switchCall?.[1]?.body)) as { play_time: number };
    expect(sentBody.play_time).toBe(412);

    // Even after FakeArtplayer.switchUrl reset currentTime to 0, PlayPageShell restores 412s.
    expect(art.url).toBe("https://alpha.media.test/1.m3u8");
    expect(art.currentTime).toBe(412);

    act(() => {
      root.unmount();
    });
  });

  it("sorts switch-source options by quality descending then latency ascending and stretches sidebar height", async () => {
    let now = 0;
    const probeResolvers = new Map<string, () => void>();
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

      if (url === `/api/play/sources?index=${encodeURIComponent("2026:tv:资源站标题")}&keyword=${encodeURIComponent("资源站标题")}`) {
        return new Response(
          [
            'event: start\ndata: {"total":4}',
            'event: result\ndata: {"id":"s720","key":"s720","name":"Source 720P","probe_url":"https://s720.test/probe","quality":"720P","source_name":"Source 720P","total_episodes":1}',
            'event: result\ndata: {"id":"s1080-slow","key":"s1080-slow","name":"Source 1080P Slow","probe_url":"https://s1080slow.test/probe","quality":"1080P","source_name":"Source 1080P Slow","total_episodes":1}',
            'event: result\ndata: {"id":"s1080-fast","key":"s1080-fast","name":"Source 1080P Fast","probe_url":"https://s1080fast.test/probe","quality":"1080P","source_name":"Source 1080P Fast","total_episodes":1}',
            'event: result\ndata: {"id":"s4k","key":"s4k","name":"Source 4K","quality":"4K","source_name":"Source 4K","total_episodes":1}',
            'event: complete\ndata: {"completed":4,"total":4}',
          ].join("\n\n") + "\n\n",
          { headers: { "Content-Type": "text/event-stream" } },
        );
      }

      if (url.startsWith("https://s720.test/probe")) {
        return new Promise<Response>((resolve) => {
          probeResolvers.set("s720", () => resolve(new Response(null, { status: 204 })));
        });
      }
      if (url.startsWith("https://s1080slow.test/probe")) {
        return new Promise<Response>((resolve) => {
          probeResolvers.set("s1080slow", () => resolve(new Response(null, { status: 204 })));
        });
      }
      if (url.startsWith("https://s1080fast.test/probe")) {
        return new Promise<Response>((resolve) => {
          probeResolvers.set("s1080fast", () => resolve(new Response(null, { status: 204 })));
        });
      }

      return new Response(JSON.stringify({ favorites: [] }));
    });
    vi.stubGlobal("fetch", fetchMock);

    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(<PlayPageShell initialData={createInitialData()} />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    await act(async () => {
      now = 50;
      probeResolvers.get("s720")?.();
      await Promise.resolve();
      await Promise.resolve();
    });
    await act(async () => {
      now = 400;
      probeResolvers.get("s1080slow")?.();
      await Promise.resolve();
      await Promise.resolve();
    });
    await act(async () => {
      now = 90;
      probeResolvers.get("s1080fast")?.();
      await Promise.resolve();
      await Promise.resolve();
    });

    const sourcesTab = [...host.querySelectorAll('button[role="tab"]')]
      .find((button) => button.textContent?.includes("换源")) as HTMLButtonElement | undefined;
    if (!sourcesTab) {
      throw new Error("Playback sources tab was not rendered");
    }

    await act(async () => {
      sourcesTab.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    const sourcesPanel = host.querySelector("#playback-tab-panel-sources");
    expect(sourcesPanel?.parentElement?.className).toContain("xl:inset-0");
    expect(sourcesPanel?.parentElement?.parentElement?.className).toContain("xl:relative");

    const sourceListContainer = sourcesPanel?.firstElementChild;
    expect(sourceListContainer?.className).toContain("xl:max-h-none");

    const orderedNames = [...(sourceListContainer?.querySelectorAll("button[data-playback-source-option]") ?? [])].map(
      (btn) => btn.querySelector(".truncate")?.textContent?.trim(),
    );
    expect(orderedNames).toEqual([
      "Source 4K",
      "Source 1080P Fast",
      "Source 1080P Slow",
      "Source 720P",
    ]);

    act(() => {
      root.unmount();
    });
  });

  it("re-searches playback sources with refresh=1, re-measures latency and quality, and re-sorts options", async () => {
    let now = 0;
    const probeResolvers = new Map<string, () => void>();
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const initialSourcesUrl = `/api/play/sources?index=${encodeURIComponent("2026:tv:资源站标题")}&keyword=${encodeURIComponent("资源站标题")}`;
    const refreshSourcesUrl = `${initialSourcesUrl}&refresh=1`;

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

      if (url === initialSourcesUrl) {
        return new Response(
          [
            'event: start\ndata: {"total":2}',
            'event: result\ndata: {"id":"s720","key":"alpha","name":"Alpha Source","probe_url":"https://alpha.test/probe","quality":"720P","source_name":"Alpha Source","total_episodes":1}',
            'event: result\ndata: {"id":"s1080","key":"beta","name":"Beta Source","probe_url":"https://beta.test/probe","quality":"1080P","source_name":"Beta Source","total_episodes":1}',
            'event: complete\ndata: {"completed":2,"total":2}',
          ].join("\n\n") + "\n\n",
          { headers: { "Content-Type": "text/event-stream" } },
        );
      }

      if (url === refreshSourcesUrl) {
        return new Response(
          [
            'event: start\ndata: {"total":2}',
            'event: result\ndata: {"id":"s720","key":"alpha","name":"Alpha Source","probe_url":"https://alpha.test/probe","quality":"4K","source_name":"Alpha Source","total_episodes":2}',
            'event: result\ndata: {"id":"s1080","key":"beta","name":"Beta Source","probe_url":"https://beta.test/probe","quality":"1080P","source_name":"Beta Source","total_episodes":2}',
            'event: complete\ndata: {"completed":2,"total":2}',
          ].join("\n\n") + "\n\n",
          { headers: { "Content-Type": "text/event-stream" } },
        );
      }

      if (url.startsWith("https://alpha.test/probe")) {
        return new Promise<Response>((resolve) => {
          probeResolvers.set("alpha", () => resolve(new Response(null, { status: 204 })));
        });
      }

      if (url.startsWith("https://beta.test/probe")) {
        return new Promise<Response>((resolve) => {
          probeResolvers.set("beta", () => resolve(new Response(null, { status: 204 })));
        });
      }

      return new Response(JSON.stringify({ favorites: [] }));
    });
    vi.stubGlobal("fetch", fetchMock);

    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(<PlayPageShell initialData={createInitialData()} />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    await act(async () => {
      now = 200;
      probeResolvers.get("alpha")?.();
      now = 100;
      probeResolvers.get("beta")?.();
      await Promise.resolve();
      await Promise.resolve();
    });

    const sourcesTab = [...host.querySelectorAll('button[role="tab"]')]
      .find((button) => button.textContent?.includes("换源")) as HTMLButtonElement | undefined;
    if (!sourcesTab) {
      throw new Error("Playback sources tab was not rendered");
    }

    await act(async () => {
      sourcesTab.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    const sourcesPanel = host.querySelector("#playback-tab-panel-sources");
    const refreshButton = [...(sourcesPanel?.querySelectorAll("button") ?? [])].find((btn) =>
      btn.textContent?.includes("重新搜索测速"),
    ) as HTMLButtonElement | undefined;
    if (!refreshButton) {
      throw new Error("Refresh sources button was not rendered");
    }

    probeResolvers.clear();
    now = 0;

    await act(async () => {
      refreshButton.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(
      fetchMock.mock.calls.some(([input]) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        return url === refreshSourcesUrl;
      }),
    ).toBe(true);

    await act(async () => {
      now = 45;
      probeResolvers.get("alpha")?.();
      await Promise.resolve();
      await Promise.resolve();
    });
    await act(async () => {
      now = 310;
      probeResolvers.get("beta")?.();
      await Promise.resolve();
      await Promise.resolve();
    });

    const optionButtons = [
      ...(sourcesPanel?.querySelectorAll("button[data-playback-source-option]") ?? []),
    ];
    expect(optionButtons.map((btn) => btn.querySelector(".truncate")?.textContent?.trim())).toEqual([
      "Alpha Source",
      "Beta Source",
    ]);
    expect(optionButtons[0]?.textContent).toContain("4K");
    expect(optionButtons[0]?.textContent).toContain("延迟 45 ms");
    expect(optionButtons[1]?.textContent).toContain("1080P");
    expect(optionButtons[1]?.textContent).toContain("延迟 310 ms");

    act(() => {
      root.unmount();
    });
  });

  it("auto-skips configured intro across episode switch even when switchUrl fires loadedmetadata before resetting currentTime", async () => {
    localStorage.setItem(
      "mixtv.playback.ad-skip-series.v1",
      JSON.stringify({
        "dyttzyapi.com:80474": {
          introOutroSkipMode: "auto",
          introSeconds: 45,
          customRanges: [],
        },
      }),
    );

    const initialData = createInitialData();
    initialData.episodes = [
      { duration: "未知", number: 1, title: "第1集" },
      { duration: "未知", number: 2, title: "第2集" },
    ];
    initialData.sources = [
      {
        id: "episode-1",
        latency: "在线播放",
        name: "第1集",
        quality: "HLS",
        status: "流畅",
        url: "https://media.test/1.m3u8",
      },
      {
        id: "episode-2",
        latency: "在线播放",
        name: "第2集",
        quality: "HLS",
        status: "流畅",
        url: "https://media.test/2.m3u8",
      },
    ];

    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(<PlayPageShell initialData={initialData} />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    const art = artplayerState.instances.at(-1);
    if (!art) {
      throw new Error("Artplayer was not initialized");
    }

    art.duration = 2708;
    (art.video as { readyState: number }).readyState = 2;

    // Simulate real Artplayer.switchUrl: loadedmetadata fires before Artplayer's
    // own `once("video:loadedmetadata")` resets currentTime = 0 and clears notice.
    vi.spyOn(art, "switchUrl").mockImplementation(async (nextUrl: string) => {
      art.url = nextUrl;
      art.emit("video:loadedmetadata", new Event("loadedmetadata"));
      art.currentTime = 0;
      art.notice.show = "";
    });

    const episodeTwoButton = [...host.querySelectorAll("button")].find(
      (btn) => btn.textContent?.trim() === "2",
    ) as HTMLButtonElement | undefined;
    if (!episodeTwoButton) {
      throw new Error("Episode 2 button was not rendered");
    }

    await act(async () => {
      episodeTwoButton.click();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(art.url).toBe("https://media.test/2.m3u8");
    expect(art.currentTime).toBeCloseTo(45.2, 2);
    expect(art.notice.show).toContain("已自动跳过片头");

    act(() => {
      root.unmount();
    });
  });

  it("portals the manual skip button inside Artplayer template.$player so it remains visible in fullscreen", async () => {
    localStorage.setItem(
      "mixtv.playback.ad-skip-series.v1",
      JSON.stringify({
        "dyttzyapi.com:80474": {
          introOutroSkipMode: "manual",
          introSeconds: 45,
          customRanges: [],
        },
      }),
    );

    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(<PlayPageShell initialData={createInitialData()} />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    const art = artplayerState.instances.at(-1);
    if (!art) {
      throw new Error("Artplayer was not initialized");
    }

    art.duration = 2708;
    (art.video as { readyState: number }).readyState = 2;
    art.currentTime = 10;

    const originalFullscreenDesc = Object.getOwnPropertyDescriptor(document, "fullscreenElement");
    try {
      Object.defineProperty(document, "fullscreenElement", {
        configurable: true,
        get: () => art.template.$player,
      });

      await act(async () => {
        document.dispatchEvent(new Event("fullscreenchange"));
        art.emit("fullscreen", true);
        art.emit("video:timeupdate", new Event("timeupdate"));
      });

      const skipButton = [...art.template.$player.querySelectorAll("button")].find((btn) =>
        btn.textContent?.includes("跳过片头"),
      ) as HTMLButtonElement | undefined;
      expect(skipButton).toBeDefined();
      expect(skipButton?.style.zIndex).toBe("85");
      expect(skipButton?.style.transform).toBe("translate3d(0, 0, 0)");

      await act(async () => {
        skipButton?.click();
      });

      expect(art.currentTime).toBeCloseTo(45.2, 2);
    } finally {
      if (originalFullscreenDesc) {
        Object.defineProperty(document, "fullscreenElement", originalFullscreenDesc);
      } else {
        delete (document as { fullscreenElement?: unknown }).fullscreenElement;
      }
    }

    act(() => {
      root.unmount();
    });
  });

  it("auto-skips intro when clicking mixtv-next-episode while playing even under HLS blob URLs and premature switchUrl resolution", async () => {
    hlsState.isSupported = true;
    localStorage.setItem(
      "mixtv.playback.ad-skip-series.v1",
      JSON.stringify({
        "dyttzyapi.com:80474": {
          introOutroSkipMode: "auto",
          introSeconds: 45,
          customRanges: [],
        },
      }),
    );

    const initialData = createInitialData();
    initialData.episodes = [
      { duration: "未知", number: 1, title: "第1集" },
      { duration: "未知", number: 2, title: "第2集" },
    ];
    initialData.sources = [
      {
        id: "episode-1",
        latency: "在线播放",
        name: "第1集",
        quality: "HLS",
        status: "流畅",
        url: "https://media.test/1.m3u8",
      },
      {
        id: "episode-2",
        latency: "在线播放",
        name: "第2集",
        quality: "HLS",
        status: "流畅",
        url: "https://media.test/2.m3u8",
      },
    ];

    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(<PlayPageShell initialData={initialData} />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    const art = artplayerState.instances.at(-1);
    const options = artplayerState.options.at(-1);
    if (!art || !options?.customType?.m3u8) {
      throw new Error("Artplayer HLS custom type was not initialized");
    }

    // Simulate HLS.js setting blob URL on $video.src and currently playing Episode 1 at 120s.
    art.url = "blob:https://mixtv.test/ep1";
    art.duration = 2708;
    (art.video as { readyState: number }).readyState = 2;
    art.currentTime = 120;
    await act(async () => {
      art.emit("video:play", new Event("play"));
    });

    let capturedCurrentTimeSetterCount = 0;
    let currentTimeBacking = 120;
    Object.defineProperty(art, "currentTime", {
      configurable: true,
      get: () => currentTimeBacking,
      set: (value: number) => {
        capturedCurrentTimeSetterCount += 1;
        currentTimeBacking = value;
      },
    });

    // Simulate stale video:canplay resolving switchUrl prematurely BEFORE Episode 2's
    // customType.m3u8 + video:loadedmetadata runs.
    vi.spyOn(art, "switchUrl").mockImplementation(async () => {
      // Prematurely resolves on old media before loadedmetadata fires for Episode 2.
    });

    const nextEpisodeControl = artplayerState.controls.find(
      (control) => control.name === "mixtv-next-episode",
    );
    if (!nextEpisodeControl?.click) {
      throw new Error("mixtv-next-episode control was not registered");
    }

    await act(async () => {
      nextEpisodeControl.click?.();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    // resetPlaybackForEpisode must NOT have called `art.currentTime = 0` on the old episode.
    expect(capturedCurrentTimeSetterCount).toBe(0);

    // Now Episode 2's customType.m3u8 loads, Artplayer's deferred l.metadata resets to 0,
    // and canplay fires.
    options.customType.m3u8(
      { canPlayType: () => "" } as unknown as HTMLVideoElement,
      "https://media.test/2.m3u8",
      art,
    );
    art.url = "blob:https://mixtv.test/ep2";
    currentTimeBacking = 0;

    const playSpy = vi.spyOn(art, "play");

    await act(async () => {
      art.emit("video:loadedmetadata", new Event("loadedmetadata"));
      // Simulate Artplayer's pending l.metadata running right after our loadedmetadata listener.
      currentTimeBacking = 0;
      await Promise.resolve();
    });

    expect(currentTimeBacking).toBeCloseTo(45.2, 2);
    expect(art.notice.show).toContain("已自动跳过片头");

    await act(async () => {
      art.emit("video:canplay", new Event("canplay"));
    });

    expect(playSpy).toHaveBeenCalled();

    act(() => {
      root.unmount();
    });
  });

  it("retries and completes intro auto-skip when clicking mixtv-next-episode in fullscreen leaves seeking pending and resets currentTime to 0", async () => {
    hlsState.isSupported = true;
    localStorage.setItem(
      "mixtv.playback.ad-skip-series.v1",
      JSON.stringify({
        "dyttzyapi.com:80474": {
          introOutroSkipMode: "auto",
          introSeconds: 45,
          customRanges: [],
        },
      }),
    );

    const initialData = createInitialData();
    initialData.episodes = [
      { duration: "未知", number: 1, title: "第1集" },
      { duration: "未知", number: 2, title: "第2集" },
    ];
    initialData.sources = [
      {
        id: "episode-1",
        latency: "在线播放",
        name: "第1集",
        quality: "HLS",
        status: "流畅",
        url: "https://media.test/1.m3u8",
      },
      {
        id: "episode-2",
        latency: "在线播放",
        name: "第2集",
        quality: "HLS",
        status: "流畅",
        url: "https://media.test/2.m3u8",
      },
    ];

    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(<PlayPageShell initialData={initialData} />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    const art = artplayerState.instances.at(-1);
    const options = artplayerState.options.at(-1);
    if (!art || !options?.customType?.m3u8) {
      throw new Error("Artplayer HLS custom type was not initialized");
    }

    art.url = "blob:https://mixtv.test/ep1";
    art.duration = 2708;
    (art.video as { readyState: number }).readyState = 2;
    art.currentTime = 120;

    const originalFullscreenDesc = Object.getOwnPropertyDescriptor(document, "fullscreenElement");
    try {
      Object.defineProperty(document, "fullscreenElement", {
        configurable: true,
        get: () => art.template.$player,
      });

      await act(async () => {
        document.dispatchEvent(new Event("fullscreenchange"));
        art.emit("fullscreen", true);
        art.emit("video:play", new Event("play"));
      });

      let currentTimeBacking = 120;
      Object.defineProperty(art, "currentTime", {
        configurable: true,
        get: () => currentTimeBacking,
        set: (value: number) => {
          currentTimeBacking = value;
        },
      });

      vi.spyOn(art, "switchUrl").mockImplementation(async (nextUrl: string) => {
        art.url = nextUrl;
      });

      const nextEpisodeControl = artplayerState.controls.find(
        (control) => control.name === "mixtv-next-episode",
      );
      if (!nextEpisodeControl?.click) {
        throw new Error("mixtv-next-episode control was not registered");
      }

      await act(async () => {
        nextEpisodeControl.click?.();
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
      });

      options.customType.m3u8(
        { canPlayType: () => "" } as unknown as HTMLVideoElement,
        "https://media.test/2.m3u8",
        art,
      );
      art.url = "blob:https://mixtv.test/ep2";
      currentTimeBacking = 0;

      // Simulate first seek attempt leaving video.seeking = true and HLS/Artplayer resetting currentTime to 0.
      (art.video as { seeking: boolean }).seeking = true;
      await act(async () => {
        art.emit("video:loadedmetadata", new Event("loadedmetadata"));
        await Promise.resolve();
      });

      // Reset currentTime back to 0 and finish seeking as if the first seek was lost during buffer init.
      currentTimeBacking = 0;
      (art.video as { seeking: boolean }).seeking = false;

      await act(async () => {
        art.emit("video:seeked", new Event("seeked"));
        art.emit("video:playing", new Event("playing"));
      });

      expect(currentTimeBacking).toBeCloseTo(45.2, 2);
      expect(art.notice.show).toContain("已自动跳过片头");
    } finally {
      if (originalFullscreenDesc) {
        Object.defineProperty(document, "fullscreenElement", originalFullscreenDesc);
      } else {
        delete (document as { fullscreenElement?: unknown }).fullscreenElement;
      }
    }

    act(() => {
      root.unmount();
    });
  });

  it("waits to auto-skip intro until video.seekable covers the configured intro end", async () => {
    localStorage.setItem(
      "mixtv.playback.ad-skip-series.v1",
      JSON.stringify({
        "dyttzyapi.com:80474": {
          introOutroSkipMode: "auto",
          introSeconds: 45,
          customRanges: [],
        },
      }),
    );

    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(<PlayPageShell initialData={createInitialData()} />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    const art = artplayerState.instances.at(-1);
    if (!art) {
      throw new Error("Artplayer was not initialized");
    }

    art.duration = 2708;
    (art.video as { readyState: number }).readyState = 2;
    art.currentTime = 2;

    let seekableEnd = 10;
    Object.defineProperty(art.video, "seekable", {
      configurable: true,
      get: () => ({
        length: 1,
        start: () => 0,
        end: () => seekableEnd,
      }),
    });

    await act(async () => {
      art.emit("video:loadedmetadata", new Event("loadedmetadata"));
      art.emit("video:timeupdate", new Event("timeupdate"));
    });

    // Seekable only reaches 10s (< 45s intro), so auto-skip should wait instead of failing.
    expect(art.currentTime).toBe(2);

    seekableEnd = 120;
    await act(async () => {
      art.emit("video:canplay", new Event("canplay"));
    });

    expect(art.currentTime).toBeCloseTo(45.2, 2);
    expect(art.notice.show).toContain("已自动跳过片头");

    act(() => {
      root.unmount();
    });
  });

  it("keeps the manual skip button inside template.$player [data-mixtv-skip-overlay='true'] across fullscreenElement variants", async () => {
    localStorage.setItem(
      "mixtv.playback.ad-skip-series.v1",
      JSON.stringify({
        "dyttzyapi.com:80474": {
          introOutroSkipMode: "manual",
          introSeconds: 45,
          customRanges: [],
        },
      }),
    );

    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(<PlayPageShell initialData={createInitialData()} />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    const art = artplayerState.instances.at(-1);
    if (!art) {
      throw new Error("Artplayer was not initialized");
    }

    art.duration = 2708;
    (art.video as { readyState: number }).readyState = 2;
    art.currentTime = 10;

    const originalFullscreenDesc = Object.getOwnPropertyDescriptor(document, "fullscreenElement");
    const originalWebkitCurrentDesc = Object.getOwnPropertyDescriptor(
      document,
      "webkitCurrentFullScreenElement",
    );

    try {
      let currentFsEl: Element | null = art.template.$player;
      let currentWebkitFsEl: Element | null = null;
      Object.defineProperty(document, "fullscreenElement", {
        configurable: true,
        get: () => currentFsEl,
      });
      Object.defineProperty(document, "webkitCurrentFullScreenElement", {
        configurable: true,
        get: () => currentWebkitFsEl,
      });

      const assertOverlayButton = () => {
        const overlay = art.template.$player.querySelector(
          "[data-mixtv-skip-overlay='true']",
        ) as HTMLElement | null;
        expect(overlay).not.toBeNull();
        expect(overlay?.style.zIndex).toBe("110");
        const skipButton = [...(overlay?.querySelectorAll("button") ?? [])].find((btn) =>
          btn.textContent?.includes("跳过片头"),
        ) as HTMLButtonElement | undefined;
        expect(skipButton).toBeDefined();
        expect(skipButton?.className).not.toContain("backdrop-blur");
        expect(skipButton?.style.isolation).toBe("isolate");
        return skipButton;
      };

      // Case 1: fullscreenElement === art.template.$player
      await act(async () => {
        document.dispatchEvent(new Event("fullscreenchange"));
        art.emit("fullscreen", true);
        art.emit("video:timeupdate", new Event("timeupdate"));
      });
      assertOverlayButton();

      // Case 2: fullscreenElement === document.documentElement (ancestor of player)
      currentFsEl = document.documentElement;
      await act(async () => {
        document.dispatchEvent(new Event("fullscreenchange"));
      });
      assertOverlayButton();

      // Case 3: webkitCurrentFullScreenElement === art.template.$player
      currentFsEl = null;
      currentWebkitFsEl = art.template.$player;
      await act(async () => {
        document.dispatchEvent(new Event("webkitfullscreenchange"));
      });
      const skipButton = assertOverlayButton();

      await act(async () => {
        skipButton?.click();
      });
      expect(art.currentTime).toBeCloseTo(45.2, 2);
    } finally {
      if (originalFullscreenDesc) {
        Object.defineProperty(document, "fullscreenElement", originalFullscreenDesc);
      } else {
        delete (document as { fullscreenElement?: unknown }).fullscreenElement;
      }
      if (originalWebkitCurrentDesc) {
        Object.defineProperty(
          document,
          "webkitCurrentFullScreenElement",
          originalWebkitCurrentDesc,
        );
      } else {
        delete (document as { webkitCurrentFullScreenElement?: unknown })
          .webkitCurrentFullScreenElement;
      }
    }

    act(() => {
      root.unmount();
    });
  });

  it("restarts danmaku plugin after loading Episode 2 danmaku when clicking mixtv-next-episode in fullscreen leaves isStop true while playing", async () => {
    const ep1DanmakuUrl = `/api/play/danmaku?${new URLSearchParams({
      title: "资源站标题 S01E01",
      play_episodes: "1",
    }).toString()}`;
    const ep2DanmakuUrl = `/api/play/danmaku?${new URLSearchParams({
      title: "资源站标题 S01E02",
      play_episodes: "2",
    }).toString()}`;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url;

        if (url === ep1DanmakuUrl) {
          return new Response(
            JSON.stringify({
              loadMode: "full",
              items: [{ text: "第一集弹幕", time: 5 }],
              segments: [],
            }),
            { status: 200 },
          );
        }

        if (url === ep2DanmakuUrl) {
          return new Response(
            JSON.stringify({
              loadMode: "full",
              items: [{ text: "第二集弹幕", time: 8 }],
              segments: [],
            }),
            { status: 200 },
          );
        }

        return new Response(JSON.stringify({}), { status: 200 });
      }),
    );

    const initialData = createInitialData();
    initialData.episodes = [
      { duration: "未知", number: 1, title: "第1集" },
      { duration: "未知", number: 2, title: "第2集" },
    ];
    initialData.sources = [
      {
        id: "episode-1",
        latency: "在线播放",
        name: "第1集",
        quality: "HLS",
        status: "流畅",
        url: "https://media.test/1.m3u8",
      },
      {
        id: "episode-2",
        latency: "在线播放",
        name: "第2集",
        quality: "HLS",
        status: "流畅",
        url: "https://media.test/2.m3u8",
      },
    ];

    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(<PlayPageShell initialData={initialData} />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    const art = artplayerState.instances.at(-1);
    if (!art) {
      throw new Error("Artplayer was not initialized");
    }

    const plugin = art.plugins.artplayerPluginDanmuku as {
      isStop: boolean;
      start: ReturnType<typeof vi.fn>;
    };

    const originalFullscreenDesc = Object.getOwnPropertyDescriptor(document, "fullscreenElement");
    try {
      Object.defineProperty(document, "fullscreenElement", {
        configurable: true,
        get: () => art.template.$player,
      });

      await act(async () => {
        document.dispatchEvent(new Event("fullscreenchange"));
        art.emit("fullscreen", true);
        art.playing = true;
        art.emit("video:play", new Event("play"));
      });

      const nextEpisodeControl = artplayerState.controls.find(
        (control) => control.name === "mixtv-next-episode",
      );
      if (!nextEpisodeControl?.click) {
        throw new Error("mixtv-next-episode control was not registered");
      }

      // Simulate artplayer-plugin-danmuku pausing on episode transition/waiting so isStop=true
      // even when the next episode starts playing before load(items) resolves.
      plugin.isStop = true;
      plugin.start.mockClear();
      art.playing = true;

      await act(async () => {
        nextEpisodeControl.click?.();
        art.playing = true;
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(artplayerState.danmakuLoads).toContainEqual([
        { text: "第二集弹幕", time: 8 },
      ]);
      expect(plugin.start).toHaveBeenCalled();
      expect(plugin.isStop).toBe(false);
    } finally {
      if (originalFullscreenDesc) {
        Object.defineProperty(document, "fullscreenElement", originalFullscreenDesc);
      } else {
        delete (document as { fullscreenElement?: unknown }).fullscreenElement;
      }
    }

    act(() => {
      root.unmount();
    });
  });

  it("retries loading Episode 2 danmaku on video:playing after a failed danmaku response", async () => {
    const ep1DanmakuUrl = `/api/play/danmaku?${new URLSearchParams({
      title: "资源站标题 S01E01",
      play_episodes: "1",
    }).toString()}`;
    const ep2DanmakuUrl = `/api/play/danmaku?${new URLSearchParams({
      title: "资源站标题 S01E02",
      play_episodes: "2",
    }).toString()}`;

    let ep2Attempts = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url;

        if (url === ep1DanmakuUrl) {
          return new Response(
            JSON.stringify({
              loadMode: "full",
              items: [{ text: "第一集弹幕", time: 5 }],
              segments: [],
            }),
            { status: 200 },
          );
        }

        if (url === ep2DanmakuUrl) {
          ep2Attempts += 1;
          if (ep2Attempts === 1) {
            return new Response(JSON.stringify({ error: "temporary" }), {
              status: 500,
            });
          }

          return new Response(
            JSON.stringify({
              loadMode: "full",
              items: [{ text: "重试成功弹幕", time: 12 }],
              segments: [],
            }),
            { status: 200 },
          );
        }

        return new Response(JSON.stringify({}), { status: 200 });
      }),
    );

    vi.useFakeTimers();

    const initialData = createInitialData();
    initialData.episodes = [
      { duration: "未知", number: 1, title: "第1集" },
      { duration: "未知", number: 2, title: "第2集" },
    ];
    initialData.sources = [
      {
        id: "episode-1",
        latency: "在线播放",
        name: "第1集",
        quality: "HLS",
        status: "流畅",
        url: "https://media.test/1.m3u8",
      },
      {
        id: "episode-2",
        latency: "在线播放",
        name: "第2集",
        quality: "HLS",
        status: "流畅",
        url: "https://media.test/2.m3u8",
      },
    ];

    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(<PlayPageShell initialData={initialData} />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    const art = artplayerState.instances.at(-1);
    if (!art) {
      throw new Error("Artplayer was not initialized");
    }

    const nextEpisodeControl = artplayerState.controls.find(
      (control) => control.name === "mixtv-next-episode",
    );
    if (!nextEpisodeControl?.click) {
      throw new Error("mixtv-next-episode control was not registered");
    }

    await act(async () => {
      nextEpisodeControl.click?.();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(ep2Attempts).toBe(1);

    // Advance past the 5s retry cooldown and trigger video:playing
    vi.advanceTimersByTime(5100);
    await act(async () => {
      art.playing = true;
      art.emit("video:playing", new Event("playing"));
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(ep2Attempts).toBe(2);
    expect(artplayerState.danmakuLoads).toContainEqual([
      { text: "重试成功弹幕", time: 12 },
    ]);

    act(() => {
      root.unmount();
    });
  });

  it("preloads segmented danmaku for the post-intro timestamp immediately after intro auto-skip on Episode 2", async () => {
    localStorage.setItem(
      "mixtv.playback.ad-skip-series.v1",
      JSON.stringify({
        "dyttzyapi.com:80474": {
          introOutroSkipMode: "auto",
          introSeconds: 120,
          customRanges: [],
        },
      }),
    );

    const ep1DanmakuUrl = `/api/play/danmaku?${new URLSearchParams({
      title: "资源站标题 S01E01",
      play_episodes: "1",
    }).toString()}`;
    const ep2DanmakuUrl = `/api/play/danmaku?${new URLSearchParams({
      title: "资源站标题 S01E02",
      play_episodes: "2",
    }).toString()}`;

    const requestedSegmentUrls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url;

        if (url === ep1DanmakuUrl) {
          return new Response(
            JSON.stringify({
              loadMode: "segment",
              items: [],
              segments: [
                { start: 0, end: 100, type: "qq", url: "https://seg.test/ep1-0" },
              ],
            }),
            { status: 200 },
          );
        }

        if (url === ep2DanmakuUrl) {
          return new Response(
            JSON.stringify({
              loadMode: "segment",
              items: [],
              segments: [
                { start: 0, end: 100, type: "qq", url: "https://seg.test/ep2-0" },
                { start: 100, end: 200, type: "qq", url: "https://seg.test/ep2-100" },
                { start: 200, end: 300, type: "qq", url: "https://seg.test/ep2-200" },
              ],
            }),
            { status: 200 },
          );
        }

        if (url === "/api/play/danmaku" && init?.method === "POST") {
          const parsed = JSON.parse(String(init.body ?? "{}")) as {
            segment?: { url?: string };
          };
          if (parsed.segment?.url) {
            requestedSegmentUrls.push(parsed.segment.url);
          }
          return new Response(
            JSON.stringify({
              items: [{ text: "片头后分片弹幕", time: 125 }],
            }),
            { status: 200 },
          );
        }

        return new Response(JSON.stringify({}), { status: 200 });
      }),
    );

    const initialData = createInitialData();
    initialData.episodes = [
      { duration: "未知", number: 1, title: "第1集" },
      { duration: "未知", number: 2, title: "第2集" },
    ];
    initialData.sources = [
      {
        id: "episode-1",
        latency: "在线播放",
        name: "第1集",
        quality: "HLS",
        status: "流畅",
        url: "https://media.test/1.m3u8",
      },
      {
        id: "episode-2",
        latency: "在线播放",
        name: "第2集",
        quality: "HLS",
        status: "流畅",
        url: "https://media.test/2.m3u8",
      },
    ];

    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(<PlayPageShell initialData={initialData} />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    const art = artplayerState.instances.at(-1);
    if (!art) {
      throw new Error("Artplayer was not initialized");
    }

    art.duration = 2708;
    (art.video as { readyState: number }).readyState = 2;

    const nextEpisodeControl = artplayerState.controls.find(
      (control) => control.name === "mixtv-next-episode",
    );
    if (!nextEpisodeControl?.click) {
      throw new Error("mixtv-next-episode control was not registered");
    }

    requestedSegmentUrls.length = 0;

    await act(async () => {
      nextEpisodeControl.click?.();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(art.currentTime).toBeCloseTo(120.2, 2);
    expect(requestedSegmentUrls).toContain("https://seg.test/ep2-100");
    expect(requestedSegmentUrls).toContain("https://seg.test/ep2-200");

    act(() => {
      root.unmount();
    });
  });

  it("hydrates initialAdSkipSettings, persists rule changes via PUT /api/play/ad-skip, and rolls back on failure", async () => {
    const putBodies: unknown[] = [];
    let shouldFailPut = false;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url;

        if (url === "/api/play/ad-skip" && init?.method === "PUT") {
          const parsed = JSON.parse(String(init.body ?? "{}")) as Record<string, unknown>;
          putBodies.push(parsed);
          if (shouldFailPut) {
            return new Response(JSON.stringify({ message: "数据库保存失败" }), {
              status: 500,
            });
          }
          return new Response(
            JSON.stringify({
              setting: parsed,
            }),
            { status: 200 },
          );
        }

        return new Response(JSON.stringify({}), { status: 200 });
      }),
    );

    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(
        <PlayPageShell
          initialData={createInitialData()}
          initialAdSkipSettings={{
            sourceRules: {
              "dyttzyapi.com": {
                enableAutoDetect: true,
                enableAutoIntroOutro: true,
                skipMode: "manual",
                customRanges: [],
              },
            },
            seriesConfigs: {
              "dyttzyapi.com:80474": {
                introOutroSkipMode: "auto",
                introSeconds: 75,
                customRanges: [],
              },
            },
          }}
        />,
      );
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const openModalButton = Array.from(host.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("跳过 · 广告手动 · 片头尾自动"),
    );
    expect(openModalButton).toBeTruthy();
    expect(
      JSON.parse(localStorage.getItem("mixtv.playback.ad-skip-rules.v1") ?? "{}"),
    ).toMatchObject({
      "dyttzyapi.com": { skipMode: "manual" },
    });

    await act(async () => {
      openModalButton?.click();
      await Promise.resolve();
    });

    const offModeButton = Array.from(document.body.querySelectorAll("button")).find(
      (button) => button.textContent?.trim() === "关闭",
    );
    expect(offModeButton).toBeTruthy();

    await act(async () => {
      offModeButton?.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(putBodies).toEqual([
      {
        scope: "source",
        key: "dyttzyapi.com",
        rule: expect.objectContaining({ skipMode: "off" }),
      },
    ]);
    expect(
      Array.from(host.querySelectorAll("button")).some((button) =>
        button.textContent?.includes("跳过 · 广告关 · 片头尾自动"),
      ),
    ).toBe(true);

    // Next update fails and should roll back to "off" and report the error toast.
    shouldFailPut = true;
    const autoModeButton = Array.from(document.body.querySelectorAll("button")).find(
      (button) => button.textContent?.trim() === "自动跳过",
    );
    expect(autoModeButton).toBeTruthy();

    await act(async () => {
      autoModeButton?.click();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(toastState.error).toHaveBeenCalledWith("数据库保存失败");
    expect(
      Array.from(host.querySelectorAll("button")).some((button) =>
        button.textContent?.includes("跳过 · 广告关 · 片头尾自动"),
      ),
    ).toBe(true);
    expect(
      JSON.parse(localStorage.getItem("mixtv.playback.ad-skip-rules.v1") ?? "{}"),
    ).toMatchObject({
      "dyttzyapi.com": { skipMode: "off" },
    });

    act(() => {
      root.unmount();
    });
  });

  it("renders the top-left episode title overlay inside template.$player in native and web fullscreen and updates across episodes", async () => {
    const initialData = createInitialData();
    initialData.episodes = [
      { duration: "未知", number: 1, title: "第1集" },
      { duration: "未知", number: 2, title: "第2集" },
    ];
    initialData.sources = [
      {
        id: "episode-1",
        latency: "在线播放",
        name: "第1集",
        quality: "HLS",
        status: "流畅",
        url: "https://media.test/1.m3u8",
      },
      {
        id: "episode-2",
        latency: "在线播放",
        name: "第2集",
        quality: "HLS",
        status: "流畅",
        url: "https://media.test/2.m3u8",
      },
    ];

    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(<PlayPageShell initialData={initialData} />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    const art = artplayerState.instances.at(-1);
    if (!art) {
      throw new Error("Artplayer was not initialized");
    }

    vi.spyOn(art, "switchUrl").mockImplementation(async (nextUrl: string) => {
      art.url = nextUrl;
    });

    expect(
      art.template.$player.querySelector('[data-mixtv-fullscreen-episode-title="true"]'),
    ).toBeNull();

    await act(async () => {
      art.emit("fullscreen", true);
    });

    const nativeOverlay = art.template.$player.querySelector(
      '[data-mixtv-fullscreen-episode-title="true"]',
    );
    expect(nativeOverlay).not.toBeNull();
    expect(nativeOverlay?.textContent).toContain(initialData.title);
    expect(nativeOverlay?.textContent).toContain("第 1 集");

    const nextEpisodeControl = artplayerState.controls.find(
      (control) => control.name === "mixtv-next-episode",
    );
    if (!nextEpisodeControl?.click) {
      throw new Error("mixtv-next-episode control was not registered");
    }

    await act(async () => {
      nextEpisodeControl.click?.();
      await Promise.resolve();
      await Promise.resolve();
    });

    const updatedOverlay = art.template.$player.querySelector(
      '[data-mixtv-fullscreen-episode-title="true"]',
    );
    expect(updatedOverlay?.textContent).toContain(initialData.title);
    expect(updatedOverlay?.textContent).toContain("第 2 集");

    await act(async () => {
      art.emit("fullscreen", false);
    });

    expect(
      art.template.$player.querySelector('[data-mixtv-fullscreen-episode-title="true"]'),
    ).toBeNull();

    await act(async () => {
      art.emit("fullscreenWeb", true);
    });

    const webOverlay = art.template.$player.querySelector(
      '[data-mixtv-fullscreen-episode-title="true"]',
    );
    expect(webOverlay).not.toBeNull();
    expect(webOverlay?.textContent).toContain(initialData.title);
    expect(webOverlay?.textContent).toContain("第 2 集");

    await act(async () => {
      art.emit("fullscreenWeb", false);
    });

    expect(
      art.template.$player.querySelector('[data-mixtv-fullscreen-episode-title="true"]'),
    ).toBeNull();

    act(() => {
      root.unmount();
    });
  });
});
