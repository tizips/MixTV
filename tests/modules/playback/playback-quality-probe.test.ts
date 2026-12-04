import { describe, expect, it, vi } from "vitest";
import {
  classifyVideoResolution,
  isConcreteResolutionQuality,
  parseM3u8Quality,
} from "@/modules/playback/domain/playback-quality";
import { probeM3u8Quality } from "@/modules/playback/server/playback-quality-probe";

describe("playback quality classification", () => {
  it("classifies standard and widescreen resolutions into quality tiers", () => {
    expect(classifyVideoResolution(3840, 2160)).toBe("4K");
    expect(classifyVideoResolution(3840, 1608)).toBe("4K");
    expect(classifyVideoResolution(2560, 1440)).toBe("2K");
    expect(classifyVideoResolution(1920, 1080)).toBe("1080P");
    expect(classifyVideoResolution(1920, 758)).toBe("1080P");
    expect(classifyVideoResolution(1280, 720)).toBe("720P");
    expect(classifyVideoResolution(1280, 536)).toBe("720P");
    expect(classifyVideoResolution(1080, 1920)).toBe("1080P");
    expect(classifyVideoResolution(1080, 608)).toBe("标清");
    expect(classifyVideoResolution(854, 480)).toBe("标清");
    expect(classifyVideoResolution(0, 1080)).toBeUndefined();
    expect(classifyVideoResolution(Number.NaN, 1080)).toBeUndefined();
  });

  it("recognizes concrete resolution quality labels", () => {
    expect(isConcreteResolutionQuality("1080P")).toBe(true);
    expect(isConcreteResolutionQuality("4k")).toBe(true);
    expect(isConcreteResolutionQuality("2K")).toBe(true);
    expect(isConcreteResolutionQuality("720P")).toBe(true);
    expect(isConcreteResolutionQuality("标清")).toBe(true);
    expect(isConcreteResolutionQuality("HD")).toBe(false);
    expect(isConcreteResolutionQuality("高清")).toBe(false);
    expect(isConcreteResolutionQuality(undefined)).toBe(false);
  });

  it("parses HLS master playlists and picks the highest resolution stream", () => {
    const singleVariant = [
      "#EXTM3U",
      "#EXT-X-STREAM-INF:PROGRAM-ID=1,BANDWIDTH=2000000,RESOLUTION=1920x758",
      "2000kb/hls/index.m3u8",
    ].join("\n");
    expect(parseM3u8Quality(singleVariant)).toBe("1080P");

    const multiVariant = [
      "#EXTM3U",
      "#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=1280x720",
      "720p/index.m3u8",
      "#EXT-X-STREAM-INF:BANDWIDTH=4500000,RESOLUTION=3840x1600",
      "4k/index.m3u8",
      "#EXT-X-STREAM-INF:BANDWIDTH=2200000,RESOLUTION=1920x1080",
      "1080p/index.m3u8",
    ].join("\n");
    expect(parseM3u8Quality(multiVariant)).toBe("4K");

    const mediaPlaylist = [
      "#EXTM3U",
      "#EXT-X-VERSION:3",
      "#EXT-X-TARGETDURATION:4",
      "#EXTINF:2.183,",
      "0000000.ts",
    ].join("\n");
    expect(parseM3u8Quality(mediaPlaylist)).toBeUndefined();
  });
});

describe("probeM3u8Quality", () => {
  it("fetches the m3u8 manifest and returns the classified resolution quality", async () => {
    const fetcher = vi.fn(async () =>
      new Response(
        "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2000000,RESOLUTION=2560x1072\nindex.m3u8\n",
        { status: 200 },
      ),
    );

    const quality = await probeM3u8Quality("https://cdn.example.com/video/index.m3u8", {
      fetcher,
    });

    expect(quality).toBe("2K");
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it("returns undefined on HTTP errors, network failures, or invalid URLs", async () => {
    const httpErrorFetcher = vi.fn(async () => new Response("Not Found", { status: 404 }));
    await expect(
      probeM3u8Quality("https://cdn.example.com/missing.m3u8", {
        fetcher: httpErrorFetcher,
      }),
    ).resolves.toBeUndefined();

    const failingFetcher = vi.fn(async () => {
      throw new Error("TLS handshake failed");
    });
    await expect(
      probeM3u8Quality("https://cdn.example.com/broken.m3u8", {
        fetcher: failingFetcher,
      }),
    ).resolves.toBeUndefined();

    await expect(probeM3u8Quality("not-a-valid-url")).resolves.toBeUndefined();
  });
});
