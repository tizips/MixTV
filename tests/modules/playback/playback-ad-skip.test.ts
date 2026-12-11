import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type HlsFragmentLike,
  adSkipStorageKey,
  createSeriesAdSkipKey,
  defaultSeriesAdSkipConfig,
  defaultSourceAdSkipRule,
  detectIntroOutroFromDanmaku,
  detectM3u8AdSegments,
  findActiveAdSegment,
  formatAdTime,
  getEffectiveSkipModeForSegment,
  getSeriesAdSkipConfig,
  getSourceAdSkipRule,
  mergeAdSkipSegments,
  parseAdTime,
  resolveEffectiveAdSkipSettings,
  saveSeriesAdSkipConfig,
  saveSourceAdSkipRule,
  seriesAdSkipStorageKey,
} from "@/modules/playback/domain/playback-ad-skip";

function makeFragments(
  prefix: string,
  count: number,
  duration: number,
  cc: number,
  startAt: number,
  nameFn: (i: number) => string = (i) => `seg-${cc}-${i}.ts`,
): { frags: HlsFragmentLike[]; nextStart: number } {
  const frags: HlsFragmentLike[] = [];
  let cursor = startAt;

  for (let i = 0; i < count; i += 1) {
    frags.push({
      cc,
      duration,
      start: cursor,
      url: `${prefix}${nameFn(i)}`,
    });
    cursor += duration;
  }

  return { frags, nextStart: cursor };
}

describe("detectM3u8AdSegments", () => {
  it("detects repeated minority-prefix ad blocks (moduzy pattern)", () => {
    const main = "https://cdn.modu.test/20240303/7rf9deka/1500kb/hls/";
    const ad = "https://cdn.modu.test/20261118/nUzaS4xg/10137kb/hls/";

    const b1 = makeFragments(main, 30, 3, 0, 0);
    const a1 = makeFragments(ad, 6, 3, 1, b1.nextStart, (i) => `ad-${i}.ts`);
    const b2 = makeFragments(main, 40, 3, 2, a1.nextStart);
    const a2 = makeFragments(ad, 6, 3, 3, b2.nextStart, (i) => `ad-${i}.ts`);
    const b3 = makeFragments(main, 30, 3, 4, a2.nextStart);

    const detected = detectM3u8AdSegments([
      ...b1.frags,
      ...a1.frags,
      ...b2.frags,
      ...a2.frags,
      ...b3.frags,
    ]);

    expect(detected).toEqual([
      {
        start: 90,
        end: 108,
        source: "detected",
        label: "自动检测广告",
      },
      {
        start: 228,
        end: 246,
        source: "detected",
        label: "自动检测广告",
      },
    ]);
  });

  it("ignores fake discontinuities on main prefix and detects only minority-prefix ad block (ikunzy pattern)", () => {
    const main = "https://kkzycdn.com:65/20221017/Gh1qvx5Z/2000kb/hls/";
    const ad = "https://kkzycdn.com:65/20261118/l3MGYv0m/10069kb/hls/";

    const b1 = makeFragments(main, 20, 2, 0, 0);
    const b2 = makeFragments(main, 20, 2, 1, b1.nextStart);
    const a1 = makeFragments(ad, 6, 3, 2, b2.nextStart);
    const b3 = makeFragments(main, 20, 2, 3, a1.nextStart);
    const b4 = makeFragments(main, 20, 2, 4, b3.nextStart);

    const detected = detectM3u8AdSegments([
      ...b1.frags,
      ...b2.frags,
      ...a1.frags,
      ...b3.frags,
      ...b4.frags,
    ]);

    expect(detected).toEqual([
      {
        start: 80,
        end: 98,
        source: "detected",
        label: "自动检测广告",
      },
    ]);
  });

  it("detects absolute minority-prefix ad block mixed with relative main URIs (liangzi pattern)", () => {
    const b1 = makeFragments("", 40, 4, 0, 0, (i) => `cfc2b125208000${i}.ts`);
    const a1 = makeFragments(
      "/20261003/84_9109598f/2000k/hls/",
      7,
      3.7,
      1,
      b1.nextStart,
    );
    const b2 = makeFragments("", 60, 4, 2, a1.nextStart, (i) => `cfc2b125208100${i}.ts`);

    const detected = detectM3u8AdSegments([
      ...b1.frags,
      ...a1.frags,
      ...b2.frags,
    ]);

    expect(detected).toHaveLength(1);
    expect(detected[0]?.start).toBeCloseTo(160, 3);
    expect(detected[0]?.end).toBeCloseTo(185.9, 3);
    expect(detected[0]?.source).toBe("detected");
  });

  it("returns empty when discontinuities share a single prefix (dyttzy pattern)", () => {
    const main = "https://svip.dyttplay1.com/hls/";
    const b1 = makeFragments(main, 5, 4, 0, 0);
    const b2 = makeFragments(main, 5, 4, 1, b1.nextStart);
    const b3 = makeFragments(main, 5, 4, 2, b2.nextStart);

    expect(detectM3u8AdSegments([...b1.frags, ...b2.frags, ...b3.frags])).toEqual([]);
  });

  it("returns empty when playlist has a single cc block (ukuapi pattern)", () => {
    const main = "https://ukzy.ukubf3.com/hls/";
    const b1 = makeFragments(main, 100, 3, 0, 0);

    expect(detectM3u8AdSegments(b1.frags)).toEqual([]);
  });

  it("detects repeated exact-duplicate URL blocks even under the same prefix", () => {
    const shared = "https://cdn.example.com/hls/";
    const b1 = makeFragments(shared, 40, 3, 0, 0, (i) => `main-a-${i}.ts`);
    const a1 = makeFragments(shared, 5, 3, 1, b1.nextStart, (i) => `promo-${i}.ts`);
    const b2 = makeFragments(shared, 40, 3, 2, a1.nextStart, (i) => `main-b-${i}.ts`);
    const a2 = makeFragments(shared, 5, 3, 3, b2.nextStart, (i) => `promo-${i}.ts`);

    const detected = detectM3u8AdSegments([
      ...b1.frags,
      ...a1.frags,
      ...b2.frags,
      ...a2.frags,
    ]);

    expect(detected).toEqual([
      {
        start: 120,
        end: 135,
        source: "detected",
        label: "自动检测广告",
      },
      {
        start: 255,
        end: 270,
        source: "detected",
        label: "自动检测广告",
      },
    ]);
  });
});

describe("mergeAdSkipSegments, findActiveAdSegment, and time helpers", () => {
  it("merges detected and custom ranges respecting enableAutoDetect and sorts them", () => {
    const detected = [
      { start: 120, end: 138, source: "detected" as const, label: "自动检测广告" },
    ];

    const withAuto = mergeAdSkipSegments(detected, {
      enableAutoDetect: true,
      skipMode: "manual",
      customRanges: [{ id: "c1", start: 0, end: 15, label: "片头" }],
    });

    expect(withAuto).toEqual([
      { start: 0, end: 15, source: "custom", scope: "source", label: "片头" },
      { start: 120, end: 138, source: "detected", label: "自动检测广告" },
    ]);

    const withoutAuto = mergeAdSkipSegments(detected, {
      enableAutoDetect: false,
      skipMode: "auto",
      customRanges: [{ id: "c1", start: 0, end: 15 }],
    });

    expect(withoutAuto).toEqual([
      { start: 0, end: 15, source: "custom", scope: "source", label: "自定义广告" },
    ]);

    const withSeriesOverride = mergeAdSkipSegments(
      detected,
      {
        enableAutoDetect: true,
        skipMode: "manual",
        customRanges: [{ id: "s1", start: 0, end: 15, label: "片头" }],
      },
      {
        enableAutoDetect: false,
        customRanges: [{ id: "e1", start: 300, end: 320 }],
      },
    );

    expect(withSeriesOverride).toEqual([
      { start: 0, end: 15, source: "custom", scope: "source", label: "片头" },
      { start: 120, end: 138, source: "detected", label: "自动检测广告" },
      { start: 300, end: 320, source: "custom", scope: "series", label: "本剧广告" },
    ]);
  });

  it("resolves effective settings and series keys accurately", () => {
    expect(createSeriesAdSkipKey("dyttzyapi.com", "39814")).toBe(
      "dyttzyapi.com:39814",
    );
    expect(createSeriesAdSkipKey("", "39814")).toBe("");
    expect(createSeriesAdSkipKey("dyttzyapi.com", "")).toBe("");

    const sourceRule = {
      enableAutoDetect: true,
      enableAutoIntroOutro: true,
      skipMode: "manual" as const,
      introSeconds: 90,
      outroSeconds: 120,
      customRanges: [],
    };

    expect(resolveEffectiveAdSkipSettings(sourceRule, undefined)).toEqual({
      adSkipMode: "manual",
      introOutroSkipMode: "auto",
      enableAutoDetect: true,
      enableAutoIntroOutro: true,
      skipMode: "manual",
      introSeconds: 90,
      outroSeconds: 120,
      introSource: "source",
      outroSource: "source",
    });
    expect(
      resolveEffectiveAdSkipSettings(sourceRule, {
        skipMode: "auto",
        enableAutoDetect: false,
        enableAutoIntroOutro: false,
        introSeconds: 0,
        outroSeconds: 60,
        customRanges: [],
      }),
    ).toEqual({
      adSkipMode: "manual",
      introOutroSkipMode: "auto",
      enableAutoDetect: true,
      enableAutoIntroOutro: false,
      skipMode: "manual",
      introSeconds: 0,
      outroSeconds: 60,
      introSource: "none",
      outroSource: "series",
    });

    const splitEffective = resolveEffectiveAdSkipSettings(
      { enableAutoDetect: true, enableAutoIntroOutro: true, skipMode: "auto", customRanges: [] },
      { introOutroSkipMode: "manual", introSeconds: 45, customRanges: [] },
    );
    expect(splitEffective.adSkipMode).toBe("auto");
    expect(splitEffective.introOutroSkipMode).toBe("manual");
    expect(getEffectiveSkipModeForSegment({ kind: undefined }, splitEffective)).toBe("auto");
    expect(getEffectiveSkipModeForSegment({ kind: "intro" }, splitEffective)).toBe("manual");
    expect(getEffectiveSkipModeForSegment({ kind: "outro" }, splitEffective)).toBe("manual");

    const autoDetected = { introSeconds: 135, outroSeconds: 95 };
    expect(
      resolveEffectiveAdSkipSettings(
        { enableAutoDetect: true, enableAutoIntroOutro: true, skipMode: "auto", customRanges: [] },
        undefined,
        autoDetected,
      ),
    ).toEqual({
      adSkipMode: "auto",
      introOutroSkipMode: "auto",
      enableAutoDetect: true,
      enableAutoIntroOutro: true,
      skipMode: "auto",
      introSeconds: 135,
      outroSeconds: 95,
      introSource: "detected",
      outroSource: "detected",
    });

    expect(
      resolveEffectiveAdSkipSettings(
        { enableAutoDetect: true, enableAutoIntroOutro: true, skipMode: "auto", customRanges: [] },
        { introSeconds: 0, enableAutoIntroOutro: true, customRanges: [] },
        autoDetected,
      ),
    ).toEqual({
      adSkipMode: "auto",
      introOutroSkipMode: "auto",
      enableAutoDetect: true,
      enableAutoIntroOutro: true,
      skipMode: "auto",
      introSeconds: 0,
      outroSeconds: 95,
      introSource: "none",
      outroSource: "detected",
    });

    expect(
      resolveEffectiveAdSkipSettings(
        { enableAutoDetect: true, enableAutoIntroOutro: false, skipMode: "auto", customRanges: [] },
        undefined,
        autoDetected,
      ),
    ).toEqual({
      adSkipMode: "auto",
      introOutroSkipMode: "auto",
      enableAutoDetect: true,
      enableAutoIntroOutro: false,
      skipMode: "auto",
      introSeconds: 0,
      outroSeconds: 0,
      introSource: "none",
      outroSource: "none",
    });
  });

  it("detects intro and outro timestamps from danmaku anchors", () => {
    expect(
      detectIntroOutroFromDanmaku(
        [
          { time: 5, text: "片头曲真好听" },
          { time: 12, text: "空降 02:15" },
          { time: 18, text: "正片2:15" },
          { time: 22, text: "跳过op 02:16" },
          { time: 30, text: "空降 00:05" },
        ],
        1200,
      ),
    ).toEqual({ introSeconds: 135 });

    expect(
      detectIntroOutroFromDanmaku(
        [
          { time: 94, text: "正片开始" },
          { time: 96, text: "空降成功" },
          { time: 98, text: "欢迎空降" },
        ],
        1200,
      ),
    ).toEqual({ introSeconds: 96 });

    expect(
      detectIntroOutroFromDanmaku(
        [
          { time: 500, text: "哈哈哈" },
          { time: 1104, text: "下集预告来了" },
          { time: 1106, text: "片尾曲响起了" },
          { time: 1108, text: "下周见" },
        ],
        1200,
      ),
    ).toEqual({ outroSeconds: 94 });

    expect(
      detectIntroOutroFromDanmaku(
        [
          { time: 95, text: "正片开始" },
          { time: 200, text: "下集预告" },
          { time: 202, text: "片尾曲" },
        ],
        250,
      ),
    ).toEqual({});
  });

  it("merges detected intro/outro when manual rules are absent and honors manual overrides", () => {
    const cleanRule = {
      enableAutoDetect: true,
      enableAutoIntroOutro: true,
      skipMode: "auto" as const,
      customRanges: [],
    };
    const detectedIo = { introSeconds: 100, outroSeconds: 90 };

    expect(mergeAdSkipSegments([], cleanRule, undefined, 1200, detectedIo)).toEqual([
      { start: 0, end: 100, source: "detected", kind: "intro", label: "自动检测片头" },
      { start: 1110, end: 1200, source: "detected", kind: "outro", label: "自动检测片尾" },
    ]);

    expect(
      mergeAdSkipSegments(
        [],
        { ...cleanRule, introSeconds: 60 },
        { outroSeconds: 120, customRanges: [] },
        1200,
        detectedIo,
      ),
    ).toEqual([
      { start: 0, end: 60, source: "custom", scope: "source", kind: "intro", label: "片头" },
      { start: 1080, end: 1200, source: "custom", scope: "series", kind: "outro", label: "片尾" },
    ]);
  });

  it("merges intro and outro segments respecting video duration and matches outro to the end", () => {
    const sourceRule = {
      enableAutoDetect: true,
      skipMode: "auto" as const,
      introSeconds: 85,
      outroSeconds: 110,
      customRanges: [],
    };

    expect(mergeAdSkipSegments([], sourceRule, undefined, undefined)).toEqual([
      { start: 0, end: 85, source: "custom", scope: "source", kind: "intro", label: "片头" },
    ]);

    expect(mergeAdSkipSegments([], sourceRule, undefined, 100)).toEqual([
      { start: 0, end: 85, source: "custom", scope: "source", kind: "intro", label: "片头" },
    ]);

    const merged = mergeAdSkipSegments([], sourceRule, { introSeconds: 45, customRanges: [] }, 1200);
    expect(merged).toEqual([
      { start: 0, end: 45, source: "custom", scope: "series", kind: "intro", label: "片头" },
      { start: 1090, end: 1200, source: "custom", scope: "source", kind: "outro", label: "片尾" },
    ]);

    expect(findActiveAdSegment(merged, 1089.9)).toBeNull();
    expect(findActiveAdSegment(merged, 1090)).toEqual(merged[1]);
    expect(findActiveAdSegment(merged, 1199.8)).toEqual(merged[1]);
    expect(findActiveAdSegment(merged, 1200)).toBeNull();
  });

  it("matches active ad segment strictly before end - 0.3s to prevent seek loops", () => {
    const segments = [
      { start: 10, end: 25, source: "custom" as const, label: "片头" },
    ];

    expect(findActiveAdSegment(segments, 9.9)).toBeNull();
    expect(findActiveAdSegment(segments, 10)).toEqual(segments[0]);
    expect(findActiveAdSegment(segments, 24.6)).toEqual(segments[0]);
    expect(findActiveAdSegment(segments, 24.8)).toBeNull();
    expect(findActiveAdSegment(segments, 25.2)).toBeNull();
  });

  it("parses and formats time strings accurately", () => {
    expect(parseAdTime("15")).toBe(15);
    expect(parseAdTime("95.5")).toBe(95.5);
    expect(parseAdTime("01:30")).toBe(90);
    expect(parseAdTime("1:02:05")).toBe(3725);
    expect(parseAdTime("01:60")).toBeNull();
    expect(parseAdTime("-5")).toBeNull();
    expect(parseAdTime("abc")).toBeNull();

    expect(formatAdTime(0)).toBe("00:00");
    expect(formatAdTime(90)).toBe("01:30");
    expect(formatAdTime(3725)).toBe("1:02:05");
  });
});

describe("per-source ad skip rule persistence", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("stores and reads independent rules per sourceKey", () => {
    const store = new Map<string, string>();
    const localStorageMock = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    };

    vi.stubGlobal("window", { localStorage: localStorageMock });

    expect(defaultSourceAdSkipRule.skipMode).toBe("auto");
    expect(getSourceAdSkipRule("ikunzy.com")).toEqual(defaultSourceAdSkipRule);

    saveSourceAdSkipRule("ikunzy.com", {
      enableAutoDetect: true,
      skipMode: "auto",
      introSeconds: 90,
      outroSeconds: 120,
      customRanges: [{ id: "r1", start: 0, end: 20, label: "片头" }],
    });

    saveSourceAdSkipRule("www.moduzy.net", {
      enableAutoDetect: false,
      skipMode: "manual",
      customRanges: [{ id: "r2", start: 300, end: 320, label: "中插" }],
    });

    expect(store.has(adSkipStorageKey)).toBe(true);
    expect(getSourceAdSkipRule("ikunzy.com")).toEqual({
      enableAutoDetect: true,
      enableAutoIntroOutro: true,
      skipMode: "auto",
      introSeconds: 90,
      outroSeconds: 120,
      customRanges: [{ id: "r1", start: 0, end: 20, label: "片头" }],
    });
    expect(getSourceAdSkipRule("www.moduzy.net")).toEqual({
      enableAutoDetect: false,
      enableAutoIntroOutro: true,
      skipMode: "manual",
      customRanges: [{ id: "r2", start: 300, end: 320, label: "中插" }],
    });
    expect(getSourceAdSkipRule("dyttzyapi.com")).toEqual(defaultSourceAdSkipRule);
  });

  it("stores and reads independent configs per series + source and deletes empty overrides", () => {
    const store = new Map<string, string>();
    const localStorageMock = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    };

    vi.stubGlobal("window", { localStorage: localStorageMock });

    const series1Key = createSeriesAdSkipKey("www.moduzy.net", "7656");
    const series2Key = createSeriesAdSkipKey("www.moduzy.net", "48855");

    expect(getSeriesAdSkipConfig(series1Key)).toEqual(defaultSeriesAdSkipConfig);

    saveSeriesAdSkipConfig(series1Key, {
      skipMode: "auto",
      introOutroSkipMode: "manual",
      enableAutoDetect: false,
      introSeconds: 0,
      outroSeconds: 75,
      customRanges: [{ id: "s1-r1", start: 90, end: 110, label: "本剧中插" }],
    });

    expect(store.has(seriesAdSkipStorageKey)).toBe(true);
    expect(getSeriesAdSkipConfig(series1Key)).toEqual({
      skipMode: "auto",
      introOutroSkipMode: "manual",
      enableAutoDetect: false,
      introSeconds: 0,
      outroSeconds: 75,
      customRanges: [{ id: "s1-r1", start: 90, end: 110, label: "本剧中插" }],
    });
    expect(getSeriesAdSkipConfig(series2Key)).toEqual(defaultSeriesAdSkipConfig);

    const remaining = saveSeriesAdSkipConfig(series1Key, { customRanges: [] });
    expect(remaining[series1Key]).toBeUndefined();
    expect(getSeriesAdSkipConfig(series1Key)).toEqual(defaultSeriesAdSkipConfig);
  });
});
