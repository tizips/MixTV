"use client";

import {
  CalendarFilled,
  LaptopOutlined,
  MobileFilled,
  PlayCircleFilled,
  PlaySquareFilled,
  RightOutlined,
  StarFilled,
  SyncOutlined,
  VideoCameraOutlined,
} from "@ant-design/icons";
import Link from "next/link";
import type { ContentItem } from "../domain/content-types";
import type { HomepageSectionIcon } from "../application/homepage-service";
import { ContentCard } from "./content-card";

type ContentCarouselProps = {
  title: string;
  icon: HomepageSectionIcon;
  iconClass: string;
  items: ContentItem[];
  moreLink?: string;
  variant?: "default" | "continueWatching";
  isLoading?: boolean;
  skeletonCount?: number;
  favoriteIds?: Set<string>;
  deletingIds?: Set<string>;
  favoritingIds?: Set<string>;
  onFavorite?: (item: ContentItem) => void;
  onDelete?: (item: ContentItem) => void;
};

const sectionIconMap = {
  "calendar-event-fill": CalendarFilled,
  film: VideoCameraOutlined,
  "phone-fill": MobileFilled,
  "play-btn-fill": PlaySquareFilled,
  "play-circle-fill": PlayCircleFilled,
  stars: StarFilled,
  "tv-fill": LaptopOutlined,
} satisfies Record<HomepageSectionIcon, typeof PlayCircleFilled>;

export function ContentCarousel({
  title,
  icon,
  iconClass,
  items,
  moreLink,
  variant = "default",
  isLoading = false,
  skeletonCount = 5,
  favoriteIds,
  deletingIds,
  favoritingIds,
  onFavorite,
  onDelete,
}: ContentCarouselProps) {
  const Icon = sectionIconMap[icon];
  const isWrapLayout = variant === "continueWatching";

  return (
    <section className="pb-8" aria-busy={isLoading || undefined}>
      <div className="flex items-center justify-between">
        <h2 className="inline-flex items-center gap-2 text-xl font-semibold tracking-tight text-foreground md:text-2xl">
          <Icon className={`text-[1.1em] ${iconClass}`} />
          <span>{title}</span>
        </h2>
        {isLoading ? (
          <span
            role="status"
            aria-live="polite"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted"
          >
            <SyncOutlined className="animate-spin text-accent" />
            <span>加载中...</span>
          </span>
        ) : (
          moreLink && (
            <Link
              href={moreLink}
              className="liquid-glass-subtle liquid-glass-interactive inline-flex items-center gap-1 rounded-full px-3 py-1 text-sm text-muted hover:text-foreground"
              prefetch={false}
            >
              <span>查看更多</span>
              <RightOutlined className="text-[0.95em]" />
            </Link>
          )
        )}
      </div>
      <div
        className={
          isWrapLayout
            ? "grid grid-cols-2 gap-4 py-4 sm:grid-cols-3 md:gap-5 lg:grid-cols-4 xl:grid-cols-5"
            : "flex gap-4 overflow-x-auto py-4 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        }
      >
        {isLoading
          ? Array.from({ length: skeletonCount }, (_, index) => (
              <div
                key={`skeleton-${index}`}
                aria-hidden="true"
                data-testid="content-card-skeleton"
                className={`liquid-glass grid ${
                  isWrapLayout ? "w-full" : "w-48 shrink-0"
                } content-start overflow-hidden rounded-2xl bg-surface/75 animate-pulse`}
              >
                <div className="aspect-2/3 bg-default-200/50" />
                <div className="grid gap-1.5 p-3">
                  <div className="h-4 w-4/5 rounded bg-default-200/60" />
                  <div className="h-4 w-2/3 rounded bg-default-200/45" />
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <div className="h-3 w-10 rounded bg-default-200/40" />
                    <div className="h-3 w-14 rounded bg-default-200/40" />
                  </div>
                </div>
              </div>
            ))
          : items.map((item) => (
              <ContentCard
                key={item.id}
                item={item}
                variant={variant}
                isFavorite={favoriteIds?.has(item.id)}
                isDeleting={deletingIds?.has(item.id)}
                isFavoriting={favoritingIds?.has(item.id)}
                onFavorite={onFavorite ? () => onFavorite(item) : undefined}
                onDelete={onDelete ? () => onDelete(item) : undefined}
              />
            ))}
      </div>
    </section>
  );
}
