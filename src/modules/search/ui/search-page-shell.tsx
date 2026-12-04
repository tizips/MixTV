"use client";

import {
  CheckOutlined,
  ClockCircleOutlined,
  CloudDownloadOutlined,
  CopyOutlined,
  DeleteOutlined,
  HeartFilled,
  HeartOutlined,
  KeyOutlined,
  LinkOutlined,
  ReloadOutlined,
  TableOutlined,
  BarsOutlined,
  PlayCircleFilled,
  SearchOutlined,
  VideoCameraOutlined,
  WarningOutlined,
  CloseCircleOutlined,
} from "@ant-design/icons";
import { Button, Space, Tag } from "antd";
import { useWindowVirtualizer } from "@tanstack/react-virtual";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPlaceholderImageUrl } from "@/shared/media/placeholder-image";

type SearchType = "media" | "cloud";
type ViewMode = "grid" | "list";
type SearchStreamStatus = "idle" | "searching" | "complete";

type AggregatedMediaResource = {
  cover: string;
  id: string;
  idx: string;
  key: string;
  quality?: string;
  source_name: string;
  source_total: number;
  title: string;
  total_episodes: number;
  year: string;
};

type MediaSearchSseEvent =
  | { event: "start"; data: { total: number } }
  | { event: "result"; data: AggregatedMediaResource[] }
  | { event: "complete"; data: { completed: number; total: number } }
  | { event: "error"; data: { message?: string } };

type CloudSearchSseEvent =
  | {
      event: "start";
      data: {
        total?: number;
        driveTypes?: Array<{ key: string; label: string }>;
      };
    }
  | {
      event: "result";
      data: {
        driveType?: string | null;
        driveLabel?: string | null;
        items?: unknown[];
        completed?: number;
        total?: number;
        error?: string;
      };
    }
  | { event: "complete"; data: CloudSearchApiResponse }
  | { event: "error"; data: { message?: string } };

type SseEventEnvelope = {
  event: "start" | "result" | "complete" | "error";
  data: unknown;
};

type SearchHistoryApiResponse = {
  history?: unknown;
};

type SearchResult = {
  favoriteKey: string;
  id: string;
  resourceId: string;
  resourceKey: string;
  title: string;
  year: number;
  type: SearchType;
  source: string;
  sourceNames: string[];
  category: string;
  coverUrl: string;
  episodeCount: number;
  remarks: string;
  quality?: string;
  sourceTotal: number;
};

type CloudSearchItem = {
  id: string;
  driveType: string;
  driveLabel: string;
  title: string;
  url: string;
  password: string;
  datetime: string;
  source: string;
  images: string[];
};

type CloudSearchDriveGroup = {
  key: string;
  label: string;
  count: number;
};

type CloudSearchApiResponse = {
  query?: unknown;
  total?: unknown;
  items?: unknown;
  driveTypes?: unknown;
  message?: unknown;
};

const searchTypes: Array<{
  key: SearchType;
  label: string;
  Icon: typeof VideoCameraOutlined;
}> = [
  { key: "media", label: "影视资源", Icon: VideoCameraOutlined },
  { key: "cloud", label: "网盘资源", Icon: CloudDownloadOutlined },
];

function isSearchType(value: string | null): value is SearchType {
  return value === "media" || value === "cloud";
}

function isViewMode(value: string | null): value is ViewMode {
  return value === "grid" || value === "list";
}

function getUrlSearchParams() {
  if (typeof window === "undefined") {
    return new URLSearchParams();
  }

  return new URLSearchParams(window.location.search);
}

function readMediaCategory(resource: AggregatedMediaResource) {
  const label = resource.title;

  if (/动漫|动画|番剧|番/.test(label)) {
    return "动漫";
  }
  if (/综艺|真人秀/.test(label)) {
    return "综艺";
  }
  if (/剧|连续|集/.test(label)) {
    return "剧集";
  }

  return "电影";
}

function mapMediaResourceToSearchResult(
  resource: AggregatedMediaResource,
): SearchResult {
  const category = readMediaCategory(resource);
  const year = Number(resource.year);
  const episodeCount = Math.max(resource.total_episodes, 1);

  return {
    favoriteKey: `${resource.key}:${resource.id}`,
    id: `media-${resource.idx}`,
    resourceId: resource.id,
    resourceKey: resource.key,
    title: resource.title,
    year: Number.isFinite(year) ? year : 0,
    type: "media",
    source: resource.source_name,
    sourceNames: [resource.source_name],
    category,
    coverUrl:
      resource.cover ||
      createPlaceholderImageUrl({
        variant: "poster",
        fileStem: resource.title,
        seed: resource.idx,
      }),
    episodeCount,
    quality: resource.quality,
    sourceTotal: resource.source_total ?? 1,
    remarks: episodeCount > 1 ? `${episodeCount}集` : "可播放",
  };
}

function createPlayHref(result: SearchResult) {
  return `/play?source=${encodeURIComponent(result.resourceKey)}&id=${encodeURIComponent(result.resourceId)}`;
}

function isSafeCloudUrl(url: string) {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === "http:" ||
      parsed.protocol === "https:" ||
      parsed.protocol === "magnet:" ||
      parsed.protocol === "ed2k:"
    );
  } catch {
    return false;
  }
}

function formatCloudDate(value: string) {
  const trimmed = value.trim();

  if (!trimmed) {
    return "";
  }

  const timestamp = Date.parse(trimmed);

  if (Number.isNaN(timestamp)) {
    return trimmed;
  }

  const date = new Date(timestamp);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function normalizeCloudItems(rawItems: unknown): CloudSearchItem[] {
  if (!Array.isArray(rawItems)) {
    return [];
  }

  return rawItems.flatMap((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      return [];
    }

    const item = entry as Record<string, unknown>;

    if (typeof item.url !== "string" || !item.url.trim()) {
      return [];
    }

    const driveType =
      typeof item.driveType === "string" ? item.driveType : "other";
    const driveLabel =
      typeof item.driveLabel === "string" ? item.driveLabel : "其他";
    const url = item.url.trim();

    return [
      {
        id: typeof item.id === "string" ? item.id : `${driveType}:${url}`,
        driveType,
        driveLabel,
        title:
          typeof item.title === "string" && item.title.trim()
            ? item.title.trim()
            : url,
        url,
        password:
          typeof item.password === "string" ? item.password.trim() : "",
        datetime:
          typeof item.datetime === "string" ? item.datetime.trim() : "",
        source: typeof item.source === "string" ? item.source.trim() : "",
        images: Array.isArray(item.images)
          ? item.images.filter(
              (image): image is string => typeof image === "string",
            )
          : [],
      },
    ];
  });
}

function buildCloudDriveGroups(
  items: CloudSearchItem[],
): CloudSearchDriveGroup[] {
  const groups = new Map<string, CloudSearchDriveGroup>();

  for (const item of items) {
    const existing = groups.get(item.driveType);
    if (existing) {
      existing.count += 1;
    } else {
      groups.set(item.driveType, {
        key: item.driveType,
        label: item.driveLabel,
        count: 1,
      });
    }
  }

  return Array.from(groups.values()).sort((a, b) => b.count - a.count);
}

function normalizeCloudSearchResponse(payload: unknown): {
  items: CloudSearchItem[];
  driveTypes: CloudSearchDriveGroup[];
} {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { items: [], driveTypes: [] };
  }

  const raw = payload as CloudSearchApiResponse;
  const items = normalizeCloudItems(raw.items);

  const driveTypes: CloudSearchDriveGroup[] = Array.isArray(raw.driveTypes)
    ? raw.driveTypes.flatMap((entry) => {
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
          return [];
        }

        const group = entry as Record<string, unknown>;

        if (
          typeof group.key !== "string" ||
          typeof group.label !== "string" ||
          typeof group.count !== "number"
        ) {
          return [];
        }

        return [
          {
            key: group.key,
            label: group.label,
            count: group.count,
          },
        ];
      })
    : buildCloudDriveGroups(items);

  return { items, driveTypes };
}

function parseSseBlock<TEvent extends SseEventEnvelope>(
  block: string,
): TEvent | null {
  let event = "message";
  const dataLines: string[] = [];

  for (const line of block.split("\n")) {
    if (line.startsWith("event:")) {
      event = line.slice("event:".length).trim();
    } else if (line.startsWith("data:")) {
      dataLines.push(line.slice("data:".length).trimStart());
    }
  }

  if (!dataLines.length) {
    return null;
  }

  try {
    const data = JSON.parse(dataLines.join("\n")) as unknown;

    if (
      event === "start" ||
      event === "result" ||
      event === "complete" ||
      event === "error"
    ) {
      return { event, data } as TEvent;
    }
  } catch {
    return null;
  }

  return null;
}

function readSseEvents<TEvent extends SseEventEnvelope>(buffer: string) {
  const events: TEvent[] = [];
  let remaining = buffer;
  let separatorIndex = remaining.indexOf("\n\n");

  while (separatorIndex >= 0) {
    const block = remaining.slice(0, separatorIndex).trimEnd();
    remaining = remaining.slice(separatorIndex + 2);
    const event = parseSseBlock<TEvent>(block);

    if (event) {
      events.push(event);
    }

    separatorIndex = remaining.indexOf("\n\n");
  }

  return { events, remaining };
}

function readSearchHistoryFromApi(data: SearchHistoryApiResponse) {
  if (!Array.isArray(data.history)) {
    return [];
  }

  return data.history.filter(
    (keyword): keyword is string => typeof keyword === "string",
  );
}

let searchHistoryLoadPromise: Promise<string[]> | null = null;

function loadSearchHistory() {
  searchHistoryLoadPromise ??= fetch("/api/search/histories", {
    headers: { Accept: "application/json" },
  })
    .then(async (response) => {
      if (!response.ok) {
        return [];
      }

      const data = (await response.json()) as SearchHistoryApiResponse;

      return readSearchHistoryFromApi(data);
    })
    .catch(() => [])
    .finally(() => {
      searchHistoryLoadPromise = null;
    });

  return searchHistoryLoadPromise;
}

function FavoriteButton({
  isFavorited,
  isPending,
  onToggle,
  result,
}: {
  isFavorited: boolean;
  isPending: boolean;
  onToggle: (result: SearchResult) => void;
  result: SearchResult;
}) {
  return (
    <button
      aria-label={`${isFavorited ? "取消收藏" : "收藏"} ${result.title}`}
      className="absolute bottom-2.5 right-2.5 z-20 grid h-7 w-7 cursor-pointer place-items-center rounded-full bg-black/35 text-sm text-white/95 opacity-0 ring-1 ring-white/25 backdrop-blur-md transition duration-200 hover:scale-110 hover:text-red-500 group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:text-red-500"
      disabled={isPending}
      type="button"
      onClick={() => onToggle(result)}
    >
      {isFavorited ? (
        <HeartFilled className="text-red-500" />
      ) : (
        <HeartOutlined />
      )}
    </button>
  );
}

function ResultCover({
  result,
  priority = false,
}: {
  result: SearchResult;
  priority?: boolean;
}) {
  const [imageError, setImageError] = useState(false);
  const fallbackCoverUrl = createPlaceholderImageUrl({
    variant: "poster",
    fileStem: result.title,
    seed: result.id,
  });
  const coverUrl = imageError ? fallbackCoverUrl : result.coverUrl;

  return (
    <Image
      src={coverUrl}
      alt=""
      fill
      priority={priority}
      className="object-cover transition duration-700 group-hover:scale-[1.045] group-hover:saturate-110"
      sizes="(max-width: 520px) 100vw, (max-width: 768px) 50vw, (max-width: 1280px) 20vw, 16vw"
      onError={() => setImageError(true)}
    />
  );
}

function useResponsiveColumns(viewMode: ViewMode) {
  const [columns, setColumns] = useState(1);

  useEffect(() => {
    function updateColumns() {
      if (viewMode === "list") {
        setColumns(1);
        return;
      }

      if (window.matchMedia("(min-width: 1536px)").matches) {
        setColumns(6);
      } else if (window.matchMedia("(min-width: 1280px)").matches) {
        setColumns(5);
      } else if (window.matchMedia("(min-width: 1024px)").matches) {
        setColumns(4);
      } else if (window.matchMedia("(min-width: 768px)").matches) {
        setColumns(3);
      } else if (window.matchMedia("(min-width: 520px)").matches) {
        setColumns(2);
      } else {
        setColumns(1);
      }
    }

    updateColumns();
    window.addEventListener("resize", updateColumns);

    return () => window.removeEventListener("resize", updateColumns);
  }, [viewMode]);

  return columns;
}

function SearchResultItem({
  favoritedKeys,
  pendingFavoriteKeys,
  result,
  viewMode,
  onToggleFavorite,
}: {
  favoritedKeys: Set<string>;
  pendingFavoriteKeys: Set<string>;
  result: SearchResult;
  viewMode: ViewMode;
  onToggleFavorite: (result: SearchResult) => void;
}) {
  const isFavorited = favoritedKeys.has(result.favoriteKey);
  const isPending = pendingFavoriteKeys.has(result.favoriteKey);

  if (viewMode === "grid") {
    return (
      <article className="liquid-glass liquid-glass-interactive group grid min-w-0 content-start overflow-hidden rounded-2xl text-left hover:-translate-y-1">
        <div className="relative aspect-2/3 overflow-hidden bg-surface-secondary">
          <Link
            aria-label={`播放 ${result.title}`}
            className="relative block h-full outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
            href={createPlayHref(result)}
            rel="noreferrer"
            target="_blank"
            prefetch={false}
          >
            <ResultCover result={result} />
            <div className="absolute inset-0 bg-linear-to-b from-black/25 via-transparent to-black/85 opacity-85 transition-opacity group-hover:opacity-100" />
            <div className="absolute inset-x-0 top-0 h-16 bg-linear-to-b from-black/45 to-transparent" />
            <div className="absolute left-2.5 top-2.5 z-10">
              <Tag color="default">{result.year}</Tag>
            </div>
            {result.episodeCount > 1 ? (
              <Tag color="default" className="absolute right-2.5 top-2.5">
                {result.episodeCount}集
              </Tag>
            ) : null}
            <Tag color="default" className="absolute bottom-2.5 left-2.5">
              {result.sourceTotal}源
            </Tag>
            <span className="pointer-events-none absolute left-1/2 top-1/2 z-10 grid h-10 w-10 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-white/18 text-[2.5rem] text-white opacity-0 shadow-lg ring-1 ring-white/25 backdrop-blur-md transition duration-300 group-hover:scale-105 group-hover:opacity-100">
              <PlayCircleFilled />
            </span>
          </Link>
          <FavoriteButton
            isFavorited={isFavorited}
            isPending={isPending}
            result={result}
            onToggle={onToggleFavorite}
          />
        </div>
        <Link
          aria-label={`播放 ${result.title}`}
          className="grid gap-2.5 p-3.5 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
          href={createPlayHref(result)}
          rel="noreferrer"
          target="_blank"
          prefetch={false}
        >
          <h3 className="line-clamp-2 min-h-10 text-sm font-semibold leading-5 text-foreground transition-colors group-hover:text-accent">
            {result.title}
          </h3>
        </Link>
      </article>
    );
  }

  return (
    <article className="liquid-glass liquid-glass-interactive group grid w-full grid-cols-[5.25rem_minmax(0,1fr)] items-start gap-3 rounded-2xl p-3 text-left hover:-translate-y-0.5 sm:grid-cols-[6rem_minmax(0,1fr)_3rem] sm:items-center">
      <div className="relative h-32 w-21 overflow-hidden rounded-xl bg-surface-secondary ring-1 ring-default-200/80 sm:h-36 sm:w-24">
        <Link
          aria-label={`播放 ${result.title}`}
          className="block h-full outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
          href={createPlayHref(result)}
          rel="noreferrer"
          target="_blank"
          prefetch={false}
        >
          <ResultCover result={result} />
          <div className="absolute inset-0 bg-linear-to-t from-black/55 via-transparent to-black/30" />
          <Tag color="default">{result.year}</Tag>
          {result.episodeCount > 1 ? (
            <Tag color="default" className="absolute right-2.5">
              {result.episodeCount}集
            </Tag>
          ) : null}
          <Tag color="default" className="absolute bottom-2.5">
            {result.sourceTotal}源
          </Tag>
        </Link>
        <FavoriteButton
          isFavorited={isFavorited}
          isPending={isPending}
          result={result}
          onToggle={onToggleFavorite}
        />
      </div>
      <Link
        aria-label={`播放 ${result.title}`}
        className="grid min-w-0 gap-2 outline-none focus-visible:ring-2 focus-visible:ring-accent"
        href={createPlayHref(result)}
        rel="noreferrer"
        target="_blank"
        prefetch={false}
      >
        <span className="line-clamp-2 text-base font-semibold leading-6 text-foreground transition-colors group-hover:text-accent">
          {result.title}
        </span>
        <span className="flex flex-wrap gap-1.5">
          <Tag color="default">{result.year}</Tag>
          <Tag color="processing">{result.category}</Tag>
          <Tag color="warning">{result.remarks}</Tag>
        </span>
      </Link>
      <Link
        aria-label={`播放 ${result.title}`}
        className="hidden h-11 w-11 shrink-0 place-items-center rounded-full bg-accent text-[2.75rem] text-accent-foreground shadow-md outline-none transition-transform group-hover:scale-105 focus-visible:ring-2 focus-visible:ring-accent sm:grid"
        href={createPlayHref(result)}
        rel="noreferrer"
        target="_blank"
        prefetch={false}
      >
        <PlayCircleFilled />
      </Link>
    </article>
  );
}

function SearchHistoryPanel({
  keywords,
  onDelete,
  onSearch,
}: {
  keywords: string[];
  onDelete: (keyword: string) => void;
  onSearch: (keyword: string) => void;
}) {
  return (
    <div className="liquid-glass grid gap-4 rounded-2xl p-4 md:p-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-normal text-foreground">
            搜索历史
          </h1>
          <p className="mt-1 text-sm text-default-600">点击关键词直接搜索。</p>
        </div>
        <span className="liquid-glass-subtle rounded-full px-3 py-1 text-xs font-medium text-default-600">
          {keywords.length} 条
        </span>
      </div>

      {keywords.length > 0 ? (
        <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
          {keywords.map((keyword) => (
            <article
              key={keyword}
              className="liquid-glass-subtle liquid-glass-interactive group grid min-w-0 grid-cols-[1.75rem_minmax(0,1fr)_1.75rem] items-center gap-2 rounded-xl px-2.5 py-2 text-left hover:-translate-y-0.5"
            >
              <button
                aria-label={`搜索 ${keyword}`}
                className="grid h-7 w-7 cursor-pointer place-items-center rounded-lg bg-accent/10 text-sm text-accent transition group-hover:bg-accent group-hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                type="button"
                onClick={() => onSearch(keyword)}
              >
                <ClockCircleOutlined />
              </button>
              <button
                className="min-w-0 cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                type="button"
                onClick={() => onSearch(keyword)}
              >
                <span className="block truncate text-sm font-semibold leading-5 text-foreground transition-colors group-hover:text-accent">
                  {keyword}
                </span>
              </button>
              <button
                aria-label={`删除搜索历史 ${keyword}`}
                className="grid h-7 w-7 cursor-pointer place-items-center rounded-full bg-transparent text-xs text-default-400 transition hover:bg-danger/10 hover:text-red-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger"
                type="button"
                onClick={() => onDelete(keyword)}
              >
                <DeleteOutlined />
              </button>
            </article>
          ))}
        </div>
      ) : (
        <div className="liquid-glass-subtle grid min-h-44 place-items-center rounded-2xl border-dashed p-8 text-center">
          <div className="grid justify-items-center gap-3">
            <span className="grid h-12 w-12 place-items-center rounded-full bg-default-100 text-xl text-default-500">
              <ClockCircleOutlined />
            </span>
            <div>
              <p className="font-medium text-foreground">暂无搜索历史</p>
              <p className="mt-1 text-sm text-default-600">
                搜索后会自动记录关键词。
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function VirtualizedResults({
  favoritedKeys,
  pendingFavoriteKeys,
  resetKey,
  results,
  viewMode,
  onToggleFavorite,
}: {
  favoritedKeys: Set<string>;
  pendingFavoriteKeys: Set<string>;
  resetKey: string;
  results: SearchResult[];
  viewMode: ViewMode;
  onToggleFavorite: (result: SearchResult) => void;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const [scrollMargin, setScrollMargin] = useState(0);
  const columns = useResponsiveColumns(viewMode);
  const rowHeight =
    viewMode === "list" ? 172 : columns <= 2 ? 520 : columns <= 4 ? 500 : 460;
  const rowCount = Math.ceil(results.length / columns);
  useLayoutEffect(() => {
    function updateScrollMargin() {
      const listElement = listRef.current;

      if (!listElement) {
        return;
      }

      setScrollMargin(listElement.getBoundingClientRect().top + window.scrollY);
    }

    updateScrollMargin();
    window.addEventListener("resize", updateScrollMargin);

    return () => window.removeEventListener("resize", updateScrollMargin);
  }, [columns, resetKey, viewMode]);

  // TanStack Virtual is the intended virtual scrolling engine for this page-level result list.
  const rowVirtualizer = useWindowVirtualizer<HTMLDivElement>({
    count: rowCount,
    estimateSize: () => rowHeight,
    overscan: 4,
    scrollMargin,
  });

  useEffect(() => {
    rowVirtualizer.measure();
  }, [columns, resetKey, rowHeight, rowVirtualizer, viewMode]);

  return (
    <div ref={listRef} className="pr-1" role="list">
      <div
        className="relative"
        style={{ height: rowVirtualizer.getTotalSize() }}
      >
        {rowVirtualizer.getVirtualItems().map((virtualRow) => {
          const rowIndex = virtualRow.index;
          const rowItems = results.slice(
            rowIndex * columns,
            rowIndex * columns + columns,
          );

          return (
            <div
              key={virtualRow.key}
              ref={rowVirtualizer.measureElement}
              className="absolute left-0 right-0 grid gap-5 pb-5"
              data-index={virtualRow.index}
              style={{
                gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
                transform: `translateY(${virtualRow.start - rowVirtualizer.options.scrollMargin}px)`,
              }}
            >
              {rowItems.map((result) => (
                <div key={result.id} role="listitem">
                  <SearchResultItem
                    favoritedKeys={favoritedKeys}
                    pendingFavoriteKeys={pendingFavoriteKeys}
                    result={result}
                    viewMode={viewMode}
                    onToggleFavorite={onToggleFavorite}
                  />
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function CloudSearchResultItem({
  copiedKey,
  item,
  onCopy,
}: {
  copiedKey: string | null;
  item: CloudSearchItem;
  onCopy: (key: string, value: string) => void;
}) {
  const formattedDate = formatCloudDate(item.datetime);
  const linkCopyKey = `url:${item.id}`;
  const passwordCopyKey = `pwd:${item.id}`;
  const isLinkCopied = copiedKey === linkCopyKey;
  const isPasswordCopied = copiedKey === passwordCopyKey;
  const canOpenLink = isSafeCloudUrl(item.url);

  return (
    <article className="group flex flex-col gap-3 px-4 py-3.5 text-left transition-colors hover:bg-default-100/40 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <div className="grid min-w-0 flex-1 gap-1.5">
        <div className="flex min-w-0 items-start gap-2.5">
          <span className="mt-0.5 inline-flex shrink-0 items-center rounded-md bg-default-100/80 px-2 py-0.5 text-xs font-medium text-default-600 ring-1 ring-default-200/60">
            {item.driveLabel}
          </span>
          {canOpenLink ? (
            <a
              className="line-clamp-2 min-w-0 break-words text-sm font-medium leading-6 text-foreground transition-colors hover:text-accent sm:text-base"
              href={item.url}
              rel="noopener noreferrer"
              target="_blank"
            >
              {item.title}
            </a>
          ) : (
            <h3 className="line-clamp-2 min-w-0 break-words text-sm font-medium leading-6 text-foreground sm:text-base">
              {item.title}
            </h3>
          )}
        </div>
        {formattedDate || item.password ? (
          <div className="flex flex-wrap items-center gap-2.5 text-xs text-default-400">
            {formattedDate ? <span>{formattedDate}</span> : null}
            {item.password ? (
              <button
                aria-label={`复制提取码 ${item.password}`}
                className="inline-flex cursor-pointer items-center gap-1 rounded-md bg-default-100/70 px-2 py-0.5 font-mono text-xs text-default-600 transition hover:bg-default-200/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                type="button"
                onClick={() => onCopy(passwordCopyKey, item.password)}
              >
                {isPasswordCopied ? <CheckOutlined /> : <KeyOutlined />}
                <span>提取码: {item.password}</span>
                {isPasswordCopied ? (
                  <span className="text-accent">已复制</span>
                ) : null}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-2 sm:justify-end">
        <Button
          aria-label={`复制链接 ${item.title}`}
          size="small"
          icon={isLinkCopied ? <CheckOutlined /> : <CopyOutlined />}
          onClick={() => onCopy(linkCopyKey, item.url)}
        >
          {isLinkCopied ? "已复制" : "复制链接"}
        </Button>
        {canOpenLink ? (
          <a
            aria-label={`打开链接 ${item.title}`}
            className="inline-flex h-6 items-center gap-1 rounded-md bg-accent px-2.5 text-xs font-medium text-accent-foreground transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            href={item.url}
            rel="noopener noreferrer"
            target="_blank"
          >
            <LinkOutlined />
            <span>打开</span>
          </a>
        ) : null}
      </div>
    </article>
  );
}

export function SearchPageShell() {
  const [searchType, setSearchType] = useState<SearchType>(() => {
    const type = getUrlSearchParams().get("type");
    return isSearchType(type) ? type : "media";
  });
  const [queryInput, setQueryInput] = useState("");
  const [activeQuery, setActiveQuery] = useState("");
  const [mediaRequestId, setMediaRequestId] = useState(0);
  const [cloudRequestId, setCloudRequestId] = useState(0);
  const [streamStatus, setStreamStatus] = useState<SearchStreamStatus>("idle");
  const [streamedResults, setStreamedResults] = useState<SearchResult[]>([]);
  const [completedSources, setCompletedSources] = useState(0);
  const [totalSources, setTotalSources] = useState(0);
  const [streamError, setStreamError] = useState("");
  const [cloudStatus, setCloudStatus] = useState<SearchStreamStatus>("idle");
  const [cloudResults, setCloudResults] = useState<CloudSearchItem[]>([]);
  const [cloudDriveTypes, setCloudDriveTypes] = useState<CloudSearchDriveGroup[]>([]);
  const [cloudCompletedDrives, setCloudCompletedDrives] = useState(0);
  const [cloudTotalDrives, setCloudTotalDrives] = useState(0);
  const [selectedDriveType, setSelectedDriveType] = useState("all");
  const [cloudError, setCloudError] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [searchHistory, setSearchHistory] = useState<string[]>([]);
  const [favoritedKeys, setFavoritedKeys] = useState<Set<string>>(
    () => new Set(),
  );
  const [pendingFavoriteKeys, setPendingFavoriteKeys] = useState<Set<string>>(
    () => new Set(),
  );
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    const view = getUrlSearchParams().get("view");
    return isViewMode(view) ? view : "grid";
  });

  const lastSettledMediaKeyRef = useRef("");
  const lastSettledCloudKeyRef = useRef("");
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const hasSearched = activeQuery.trim().length > 0;
  const baseResults = streamedResults;
  const isStreaming = streamStatus === "searching";
  const isCloudSearching = cloudStatus === "searching";
  const resultResetKey = `${searchType}-${activeQuery}-${mediaRequestId}`;

  useEffect(() => {
    let isCurrent = true;

    void loadSearchHistory().then((history) => {
      if (isCurrent) {
        setSearchHistory(history);
      }
    });

    return () => {
      isCurrent = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  function clearSearch() {
    lastSettledMediaKeyRef.current = "";
    lastSettledCloudKeyRef.current = "";
    setQueryInput("");
    setActiveQuery("");
    setStreamStatus("idle");
    setStreamedResults([]);
    setCompletedSources(0);
    setTotalSources(0);
    setStreamError("");
    setCloudStatus("idle");
    setCloudResults([]);
    setCloudDriveTypes([]);
    setCloudCompletedDrives(0);
    setCloudTotalDrives(0);
    setSelectedDriveType("all");
    setCloudError("");
    setCopiedKey(null);
    setFavoritedKeys(new Set());
    setPendingFavoriteKeys(new Set());
  }

  useEffect(() => {
    const normalizedQuery = activeQuery.trim();

    if (!normalizedQuery || searchType !== "media") {
      return;
    }

    const fetchKey = `${normalizedQuery}:${mediaRequestId}`;

    if (lastSettledMediaKeyRef.current === fetchKey) {
      return;
    }

    const controller = new AbortController();

    async function readMediaSearchStream() {
      try {
        setStreamStatus("searching");
        setStreamedResults([]);
        setFavoritedKeys(new Set());
        setPendingFavoriteKeys(new Set());
        setCompletedSources(0);
        setTotalSources(0);
        setStreamError("");

        const response = await fetch(
          `/api/search/media?q=${encodeURIComponent(normalizedQuery)}`,
          {
            headers: { Accept: "text/event-stream" },
            signal: controller.signal,
          },
        );

        if (!response.ok || !response.body) {
          throw new Error("搜索接口请求失败");
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        for (;;) {
          const { done, value } = await reader.read();

          if (done) {
            break;
          }

          buffer += decoder.decode(value, { stream: true });
          const parsed = readSseEvents<MediaSearchSseEvent>(buffer);
          buffer = parsed.remaining;

          for (const event of parsed.events) {
            if (event.event === "start") {
              setTotalSources(event.data.total);
              continue;
            }

            if (event.event === "result") {
              setCompletedSources((current) => current + 1);
              setStreamedResults((current) => {
                const nextById = new Map(
                  current.map((result) => [result.id, result]),
                );

                for (const result of event.data.map(
                  mapMediaResourceToSearchResult,
                )) {
                  nextById.set(result.id, result);
                }

                return Array.from(nextById.values());
              });
              continue;
            }

            if (event.event === "complete") {
              setCompletedSources(event.data.completed);
              setTotalSources(event.data.total);
              setStreamStatus("complete");
              continue;
            }

            if (event.event === "error") {
              throw new Error(event.data.message || "搜索接口返回错误");
            }
          }
        }

        setStreamStatus((current) =>
          current === "searching" ? "complete" : current,
        );
        lastSettledMediaKeyRef.current = fetchKey;
      } catch (error) {
        if (controller.signal.aborted) {
          return;
        }

        setStreamStatus("complete");
        setStreamError(
          error instanceof Error ? error.message : "搜索失败，请稍后重试",
        );
        lastSettledMediaKeyRef.current = fetchKey;
      }
    }

    void readMediaSearchStream();

    return () => {
      controller.abort();
    };
  }, [activeQuery, mediaRequestId, searchType]);

  useEffect(() => {
    const normalizedQuery = activeQuery.trim();

    if (!normalizedQuery || searchType !== "cloud") {
      return;
    }

    const fetchKey = `${normalizedQuery}:${cloudRequestId}`;

    if (lastSettledCloudKeyRef.current === fetchKey) {
      return;
    }

    const controller = new AbortController();

    async function loadCloudSearchResults() {
      try {
        setCloudStatus("searching");
        setCloudResults([]);
        setCloudDriveTypes([]);
        setCloudCompletedDrives(0);
        setCloudTotalDrives(0);
        setSelectedDriveType("all");
        setCloudError("");

        const response = await fetch(
          `/api/search/cloud?q=${encodeURIComponent(normalizedQuery)}`,
          {
            headers: { Accept: "text/event-stream" },
            signal: controller.signal,
          },
        );

        const contentType = response.headers.get("content-type") ?? "";

        if (!response.ok) {
          let payload: unknown = null;

          try {
            payload = (await response.json()) as unknown;
          } catch {
            payload = null;
          }

          const message =
            payload &&
            typeof payload === "object" &&
            !Array.isArray(payload) &&
            typeof (payload as CloudSearchApiResponse).message === "string" &&
            (payload as CloudSearchApiResponse).message
              ? String((payload as CloudSearchApiResponse).message)
              : "网盘搜索请求失败，请稍后重试";
          throw new Error(message);
        }

        if (contentType.includes("text/event-stream") && response.body) {
          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          const itemsByKey = new Map<string, CloudSearchItem>();
          let buffer = "";

          for (;;) {
            const { done, value } = await reader.read();

            if (done) {
              break;
            }

            buffer += decoder.decode(value, { stream: true });
            const parsed = readSseEvents<CloudSearchSseEvent>(buffer);
            buffer = parsed.remaining;

            for (const event of parsed.events) {
              if (event.event === "start") {
                setCloudTotalDrives(
                  typeof event.data.total === "number" ? event.data.total : 0,
                );
                continue;
              }

              if (event.event === "result") {
                if (typeof event.data.completed === "number") {
                  setCloudCompletedDrives(event.data.completed);
                }
                if (typeof event.data.total === "number") {
                  setCloudTotalDrives(event.data.total);
                }

                const batchItems = normalizeCloudItems(event.data.items);

                if (batchItems.length > 0) {
                  for (const item of batchItems) {
                    itemsByKey.set(`${item.driveType}:${item.url}`, item);
                  }
                  const nextItems = Array.from(itemsByKey.values());
                  setCloudResults(nextItems);
                  setCloudDriveTypes(buildCloudDriveGroups(nextItems));
                }
                continue;
              }

              if (event.event === "complete") {
                if (itemsByKey.size === 0) {
                  const normalized = normalizeCloudSearchResponse(event.data);
                  setCloudResults(normalized.items);
                  setCloudDriveTypes(normalized.driveTypes);
                }
                setCloudStatus("complete");
                continue;
              }

              if (event.event === "error") {
                throw new Error(
                  event.data.message || "网盘搜索失败，请稍后重试",
                );
              }
            }
          }

          setCloudStatus((current) =>
            current === "searching" ? "complete" : current,
          );
          lastSettledCloudKeyRef.current = fetchKey;
          return;
        }

        const payload = (await response.json()) as unknown;
        const normalized = normalizeCloudSearchResponse(payload);
        setCloudResults(normalized.items);
        setCloudDriveTypes(normalized.driveTypes);
        setCloudCompletedDrives(1);
        setCloudTotalDrives(1);
        setCloudStatus("complete");
        lastSettledCloudKeyRef.current = fetchKey;
      } catch (error) {
        if (controller.signal.aborted) {
          return;
        }

        setCloudStatus("complete");
        setCloudError(
          error instanceof Error ? error.message : "网盘搜索失败，请稍后重试",
        );
        lastSettledCloudKeyRef.current = fetchKey;
      }
    }

    void loadCloudSearchResults();

    return () => {
      controller.abort();
    };
  }, [activeQuery, cloudRequestId, searchType]);

  const visibleResults = useMemo(() => {
    return baseResults;
  }, [baseResults]);

  const visibleCloudResults = useMemo(() => {
    if (selectedDriveType === "all") {
      return cloudResults;
    }

    return cloudResults.filter((item) => item.driveType === selectedDriveType);
  }, [cloudResults, selectedDriveType]);

  function runSearch(keyword = queryInput) {
    const normalizedKeyword = keyword.trim();

    if (!normalizedKeyword) {
      return;
    }

    const isNewKeyword = normalizedKeyword !== activeQuery.trim();

    setQueryInput(normalizedKeyword);
    setActiveQuery(normalizedKeyword);
    setSearchHistory((currentHistory) => [
      normalizedKeyword,
      ...currentHistory.filter((keyword) => keyword !== normalizedKeyword),
    ]);

    if (searchType === "media") {
      lastSettledMediaKeyRef.current = "";
      setStreamStatus("searching");
      setStreamedResults([]);
      setCompletedSources(0);
      setTotalSources(0);
      setStreamError("");
      setFavoritedKeys(new Set());
      setPendingFavoriteKeys(new Set());
      setMediaRequestId((value) => value + 1);

      if (isNewKeyword) {
        lastSettledCloudKeyRef.current = "";
        setCloudStatus("idle");
        setCloudResults([]);
        setCloudDriveTypes([]);
        setCloudCompletedDrives(0);
        setCloudTotalDrives(0);
        setSelectedDriveType("all");
        setCloudError("");
      }
      return;
    }

    lastSettledCloudKeyRef.current = "";
    setCloudStatus("searching");
    setCloudResults([]);
    setCloudDriveTypes([]);
    setCloudCompletedDrives(0);
    setCloudTotalDrives(0);
    setSelectedDriveType("all");
    setCloudError("");
    setCloudRequestId((value) => value + 1);

    if (isNewKeyword) {
      lastSettledMediaKeyRef.current = "";
      setStreamStatus("idle");
      setStreamedResults([]);
      setCompletedSources(0);
      setTotalSources(0);
      setStreamError("");
      setFavoritedKeys(new Set());
      setPendingFavoriteKeys(new Set());
    }
  }

  function retryCloudSearch() {
    if (!activeQuery.trim()) {
      return;
    }

    lastSettledCloudKeyRef.current = "";
    setCloudError("");
    setCloudRequestId((value) => value + 1);
  }

  async function copyCloudValue(key: string, value: string) {
    try {
      await navigator.clipboard?.writeText(value);
      setCopiedKey(key);

      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }

      copyTimerRef.current = setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current));
      }, 2000);
    } catch {
      // Clipboard API may be unavailable in restricted contexts or test environments.
    }
  }

  async function deleteHistoryKeyword(keyword: string) {
    try {
      const response = await fetch(
        `/api/search/histories/${encodeURIComponent(keyword)}`,
        {
          headers: {
            Accept: "application/json",
          },
          method: "DELETE",
        },
      );

      if (!response.ok) {
        return;
      }

      const data = (await response.json()) as SearchHistoryApiResponse;

      setSearchHistory(readSearchHistoryFromApi(data));
    } catch {
      setSearchHistory((currentHistory) =>
        currentHistory.filter((currentKeyword) => currentKeyword !== keyword),
      );
    }
  }

  async function toggleFavorite(result: SearchResult) {
    if (pendingFavoriteKeys.has(result.favoriteKey)) {
      return;
    }

    const isFavorited = favoritedKeys.has(result.favoriteKey);
    setPendingFavoriteKeys((currentKeys) =>
      new Set(currentKeys).add(result.favoriteKey),
    );

    try {
      const response = isFavorited
        ? await fetch(
            `/api/favorites/${encodeURIComponent(result.resourceKey)}/${encodeURIComponent(result.resourceId)}`,
            {
              headers: { Accept: "application/json" },
              method: "DELETE",
            },
          )
        : await fetch(
            `/api/favorites/${encodeURIComponent(result.resourceKey)}/${encodeURIComponent(result.resourceId)}`,
            {
              headers: {
                Accept: "application/json",
              },
              method: "POST",
            },
          );

      if (!response.ok) {
        return;
      }

      setFavoritedKeys((currentKeys) => {
        const nextKeys = new Set(currentKeys);

        if (isFavorited) {
          nextKeys.delete(result.favoriteKey);
        } else {
          nextKeys.add(result.favoriteKey);
        }

        return nextKeys;
      });
    } catch {
      // Keep the current local favorite state when the API call fails.
    } finally {
      setPendingFavoriteKeys((currentKeys) => {
        const nextKeys = new Set(currentKeys);
        nextKeys.delete(result.favoriteKey);
        return nextKeys;
      });
    }
  }

  return (
    <section className="min-h-screen w-full px-4 py-6 text-foreground md:px-6 lg:px-8">
      <div className="mx-auto grid w-full max-w-6xl content-start gap-6">
        <form
          className="mx-auto grid w-full max-w-4xl gap-4 md:mt-2"
          onSubmit={(event) => {
            event.preventDefault();
            runSearch();
          }}
        >
          <div className="liquid-glass-elevated mx-auto flex w-fit flex-wrap justify-center gap-2 rounded-2xl px-3 py-2">
            {searchTypes.map((type) => {
              const Icon = type.Icon;

              return (
                <Button
                  className="shadow-none"
                  key={type.key}
                  aria-pressed={searchType === type.key}
                  type={searchType === type.key ? "primary" : "default"}
                  onClick={() => setSearchType(type.key)}
                  icon={<Icon />}
                >
                  {type.label}
                </Button>
              );
            })}
          </div>
          <label className="mx-auto grid w-full max-w-3xl">
            <span className="sr-only">搜索关键词</span>
            <span className="liquid-glass-elevated grid grid-cols-[minmax(0,1fr)_auto_auto] overflow-hidden rounded-2xl transition-shadow focus-within:ring-2 focus-within:ring-accent/35">
              <input
                className="h-14 min-w-0 bg-transparent px-5 text-base text-foreground outline-none placeholder:text-muted"
                autoComplete="off"
                name="q"
                value={queryInput}
                placeholder="输入片名、演员、网盘链接或关键词…"
                onChange={(event) => setQueryInput(event.target.value)}
              />
              {queryInput ? (
                <button
                  aria-label="清除搜索关键词"
                  className="grid h-14 w-11 cursor-pointer place-items-center bg-transparent text-base text-muted transition hover:text-foreground focus-visible:outline-none focus-visible:text-accent"
                  type="button"
                  onClick={clearSearch}
                >
                  <CloseCircleOutlined />
                </button>
              ) : null}
              <Button
                className="h-14 w-28 rounded-none rounded-r-2xl"
                htmlType="submit"
                type="primary"
                icon={<SearchOutlined />}
              >
                搜索
              </Button>
            </span>
          </label>
        </form>

        <div className="grid gap-4">
          {hasSearched ? (
            <div
              className={
                searchType === "cloud"
                  ? "mx-auto grid w-full max-w-5xl gap-4"
                  : "grid gap-5"
              }
            >
              <div className="liquid-glass relative overflow-hidden rounded-2xl p-4 md:p-5">
                <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-linear-to-r from-transparent via-accent/45 to-transparent" />
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div className="min-w-0">
                    <div
                      className="flex min-w-0 flex-wrap items-end gap-2"
                      role="status"
                      aria-live="polite"
                    >
                      <h1 className="truncate text-2xl font-semibold tracking-normal text-foreground">
                        {activeQuery}
                      </h1>
                      {searchType === "media" ? (
                        totalSources > 0 ? (
                          <span className="pb-0.5 text-xs text-muted tabular-nums">
                            {isStreaming
                              ? `正在搜索 ${completedSources}/${totalSources}`
                              : `已完成 ${completedSources}/${totalSources}`}
                          </span>
                        ) : null
                      ) : (
                        <span className="pb-0.5 text-xs text-muted tabular-nums">
                          {isCloudSearching
                            ? `${
                                cloudTotalDrives > 0
                                  ? `正在搜索 ${cloudCompletedDrives}/${cloudTotalDrives}`
                                  : "正在搜索网盘资源"
                              }${cloudResults.length > 0 ? ` · 已找到 ${cloudResults.length} 条` : ""}`
                            : selectedDriveType === "all"
                              ? `共找到 ${cloudResults.length} 条`
                              : `当前筛选 ${visibleCloudResults.length} / ${cloudResults.length} 条`}
                        </span>
                      )}
                    </div>
                  </div>
                  {searchType === "media" ? (
                    <Space.Compact>
                      {(["grid", "list"] as const).map((mode) => (
                        <Button
                          key={mode}
                          className="shadow-none"
                          aria-label={
                            mode === "grid" ? "切换为卡片视图" : "切换为列表视图"
                          }
                          aria-pressed={viewMode === mode}
                          size="small"
                          type={viewMode === mode ? "primary" : "default"}
                          onClick={() => setViewMode(mode)}
                        >
                          {mode === "grid" ? (
                            <TableOutlined />
                          ) : (
                            <BarsOutlined />
                          )}
                        </Button>
                      ))}
                    </Space.Compact>
                  ) : null}
                </div>
                {searchType === "cloud" && cloudDriveTypes.length > 0 ? (
                  <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-(--glass-border) pt-3">
                    <Button
                      aria-pressed={selectedDriveType === "all"}
                      className="shadow-none"
                      size="small"
                      type={selectedDriveType === "all" ? "primary" : "default"}
                      onClick={() => setSelectedDriveType("all")}
                    >
                      全部 ({cloudResults.length})
                    </Button>
                    {cloudDriveTypes.map((group) => (
                      <Button
                        key={group.key}
                        aria-pressed={selectedDriveType === group.key}
                        className="shadow-none"
                        size="small"
                        type={
                          selectedDriveType === group.key ? "primary" : "default"
                        }
                        onClick={() =>
                          setSelectedDriveType((current) =>
                            current === group.key ? "all" : group.key,
                          )
                        }
                      >
                        {group.label} ({group.count})
                      </Button>
                    ))}
                  </div>
                ) : null}
              </div>

              {searchType === "media" ? (
                <>
                  {streamError ? (
                    <div
                      className="flex items-center gap-2 rounded-lg border border-danger/25 bg-danger/10 px-4 py-3 text-sm text-red-500"
                      role="alert"
                    >
                      <WarningOutlined />
                      <span>{streamError}</span>
                    </div>
                  ) : null}

                  {visibleResults.length > 0 ? (
                    <VirtualizedResults
                      favoritedKeys={favoritedKeys}
                      pendingFavoriteKeys={pendingFavoriteKeys}
                      resetKey={resultResetKey}
                      results={visibleResults}
                      viewMode={viewMode}
                      onToggleFavorite={toggleFavorite}
                    />
                  ) : isStreaming ? (
                    <div
                      className="liquid-glass grid min-h-64 place-items-center rounded-2xl p-8 text-center"
                      role="status"
                      aria-live="polite"
                    >
                      <div className="grid justify-items-center gap-3">
                        <span className="h-8 w-8 animate-spin rounded-full border-2 border-default-300 border-t-accent" />
                        <div>
                          <p className="font-medium text-foreground">
                            正在连接搜索源
                          </p>
                          <p className="mt-1 text-sm text-default-500">
                            首批结果马上显示。
                          </p>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="liquid-glass grid min-h-64 place-items-center rounded-2xl p-8 text-center">
                      <div className="grid max-w-sm justify-items-center gap-3">
                        <span className="grid h-12 w-12 place-items-center rounded-full bg-default-100 text-xl text-default-500">
                          <SearchOutlined />
                        </span>
                        <div>
                          <p className="font-medium text-foreground">
                            没有符合筛选的结果
                          </p>
                          <p className="mt-1 text-sm text-default-500">
                            尝试切换分类、年份或重新搜索关键词。
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  {isStreaming && visibleResults.length > 0 ? (
                    <div
                      className="liquid-glass-elevated sticky bottom-3 z-10 mx-auto inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm text-foreground"
                      role="status"
                      aria-live="polite"
                    >
                      <span className="h-3 w-3 animate-spin rounded-full border-2 border-default-300 border-t-accent" />
                      正在搜索更多结果…
                    </div>
                  ) : null}
                </>
              ) : (
                <>
                  {cloudError ? (
                    <div
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-danger/25 bg-danger/10 px-4 py-3 text-sm text-red-500"
                      role="alert"
                    >
                      <span className="inline-flex items-center gap-2">
                        <WarningOutlined />
                        <span>{cloudError}</span>
                      </span>
                      <Button
                        size="small"
                        icon={<ReloadOutlined />}
                        onClick={retryCloudSearch}
                      >
                        重试
                      </Button>
                    </div>
                  ) : null}

                  {visibleCloudResults.length > 0 ? (
                    <div
                      className="liquid-glass divide-y divide-default-200/50 overflow-hidden rounded-2xl"
                      role="list"
                    >
                      {visibleCloudResults.map((item) => (
                        <div key={item.id} role="listitem">
                          <CloudSearchResultItem
                            copiedKey={copiedKey}
                            item={item}
                            onCopy={copyCloudValue}
                          />
                        </div>
                      ))}
                    </div>
                  ) : isCloudSearching ? (
                    <div
                      className="liquid-glass grid min-h-64 place-items-center rounded-2xl p-8 text-center"
                      role="status"
                      aria-live="polite"
                    >
                      <div className="grid justify-items-center gap-3">
                        <span className="h-8 w-8 animate-spin rounded-full border-2 border-default-300 border-t-accent" />
                        <div>
                          <p className="font-medium text-foreground">
                            正在搜索网盘资源
                          </p>
                          <p className="mt-1 text-sm text-default-500">
                            各网盘结果将按返回顺序依次显示。
                          </p>
                        </div>
                      </div>
                    </div>
                  ) : !cloudError ? (
                    <div className="liquid-glass grid min-h-64 place-items-center rounded-2xl p-8 text-center">
                      <div className="grid max-w-sm justify-items-center gap-3">
                        <span className="grid h-12 w-12 place-items-center rounded-full bg-default-100 text-xl text-default-500">
                          <CloudDownloadOutlined />
                        </span>
                        <div>
                          <p className="font-medium text-foreground">
                            没有找到相关网盘资源
                          </p>
                          <p className="mt-1 text-sm text-default-500">
                            尝试更换关键词或切换网盘类型筛选。
                          </p>
                        </div>
                      </div>
                    </div>
                  ) : null}

                  {isCloudSearching && visibleCloudResults.length > 0 ? (
                    <div
                      className="liquid-glass-elevated sticky bottom-3 z-10 mx-auto inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm text-foreground"
                      role="status"
                      aria-live="polite"
                    >
                      <span className="h-3 w-3 animate-spin rounded-full border-2 border-default-300 border-t-accent" />
                      正在搜索更多网盘资源…
                    </div>
                  ) : null}
                </>
              )}
            </div>
          ) : (
            <SearchHistoryPanel
              keywords={searchHistory}
              onDelete={deleteHistoryKeyword}
              onSearch={runSearch}
            />
          )}
        </div>
      </div>
    </section>
  );
}
