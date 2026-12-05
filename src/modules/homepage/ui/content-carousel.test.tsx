import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ContentCarousel } from "./content-carousel";

const continueWatchingItem = {
  id: "cw-1",
  title: "繁城之下",
  coverUrl: "https://image.test/poster.jpg",
  rating: 8.1,
  year: 2024,
  type: "tv" as const,
  continueWatching: {
    currentEpisode: 12,
    latestEpisode: 16,
    sourceName: "腾讯视频",
    source: "txvideo",
  },
};

describe("ContentCarousel", () => {
  it("renders a section title and tokenized content cards", () => {
    const html = renderToStaticMarkup(
      <ContentCarousel
        title="继续观看"
        icon="play-circle-fill"
        iconClass="text-red-500"
        items={[continueWatchingItem]}
        moreLink="/updates"
        variant="continueWatching"
      />,
    );

    expect(html).toContain("继续观看");
    expect(html).toContain(continueWatchingItem.title);
    expect(html).toContain('data-icon="play-circle"');
    expect(html).toContain("text-red-500");
    expect(html).toContain("查看更多");
    expect(html).toContain('data-icon="right"');
    expect(html).toContain("EP.12");
    expect(html).toContain("16");
    expect(html).toContain("腾讯视频");
    expect(html).toContain("text-foreground");
    expect(html).toContain("text-muted");
    expect(html).not.toContain("text-gray-400");
    expect(html).toContain("grid-cols-2");
    expect(html).not.toContain("overflow-x-auto");
  });

  it("keeps horizontal scrolling for default sections", () => {
    const html = renderToStaticMarkup(
      <ContentCarousel
        title="热门电影"
        icon="film"
        iconClass="text-accent"
        items={[continueWatchingItem]}
        moreLink="/movies"
      />,
    );

    expect(html).toContain("overflow-x-auto");
    expect(html).not.toContain("grid-cols-2");
    expect(html).toContain("w-48 shrink-0");
  });

  it("renders loading indicator and skeleton cards while loading", () => {
    const html = renderToStaticMarkup(
      <ContentCarousel
        title="继续观看"
        icon="play-circle-fill"
        iconClass="text-red-500"
        items={[continueWatchingItem]}
        moreLink="/updates"
        variant="continueWatching"
        isLoading
        skeletonCount={3}
      />,
    );

    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("加载中...");
    expect(html).toContain("animate-spin");
    expect(html).toContain("animate-pulse");
    expect(html.match(/data-testid="content-card-skeleton"/g)).toHaveLength(3);
    expect(html).toContain("grid-cols-2");
    expect(html).not.toContain("overflow-x-auto");
    expect(html).not.toContain(continueWatchingItem.title);
    expect(html).not.toContain("查看更多");
  });
});
