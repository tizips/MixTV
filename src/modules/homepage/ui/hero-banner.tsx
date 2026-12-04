"use client";

import { useState, useEffect } from "react";
import Image from "next/image";
import { createPlaceholderImageUrl } from "@/shared/media/placeholder-image";
import type { HeroItem } from "../domain/content-types";

type HeroBannerProps = {
  items: HeroItem[];
};

export function HeroBanner({ items }: HeroBannerProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [imageError, setImageError] = useState(false);

  useEffect(() => {
    if (items.length <= 1) return;

    const interval = setInterval(() => {
      setImageError(false);
      setCurrentIndex((prev) => (prev + 1) % items.length);
    }, 5000);

    return () => clearInterval(interval);
  }, [items.length]);

  if (items.length === 0) return null;

  const currentItem = items[currentIndex];
  const fallbackBackdropUrl = createPlaceholderImageUrl({
    variant: "backdrop",
    fileStem: currentItem.title,
    seed: currentItem.id,
  });

  return (
    <div className="relative mb-8 h-[64vh] min-h-[420px] max-h-[680px] w-full overflow-hidden rounded-3xl border border-(--glass-border) bg-surface text-foreground shadow-(--glass-shadow-elevated)">
      {/* Backdrop Image */}
      <div className="absolute inset-0">
        <Image
          src={imageError ? fallbackBackdropUrl : currentItem.backdropUrl}
          alt={currentItem.title}
          fill
          className="object-cover"
          priority
          sizes="100vw"
          onError={() => setImageError(true)}
        />
        <div className="absolute inset-0 bg-linear-to-t from-black/85 via-black/40 to-transparent" />
        <div className="absolute inset-0 bg-linear-to-r from-black/70 via-black/25 to-transparent" />
      </div>

      {/* Content */}
      <div className="relative flex h-full items-end p-6 md:p-12">
        <div className="max-w-2xl">
          <div className="mb-3 flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1 rounded-full bg-accent/20 px-2.5 py-0.5 text-sm font-semibold text-accent ring-1 ring-accent/35 backdrop-blur-md tabular-nums">
              ★ {currentItem.rating.toFixed(1)}
            </span>
            <span className="rounded-full bg-white/12 px-2.5 py-0.5 text-xs font-medium uppercase tracking-wider text-white/85 backdrop-blur-md">
              {currentItem.type}
            </span>
          </div>
          <h2 className="mb-3 text-3xl font-bold tracking-tight text-white drop-shadow-sm md:text-5xl">
            {currentItem.title}
          </h2>
          <p className="text-sm leading-relaxed text-white/80 line-clamp-3 md:text-base">
            {currentItem.description}
          </p>
        </div>
      </div>

      {/* Dot Indicators */}
      {items.length > 1 && (
        <div className="liquid-glass-subtle absolute bottom-5 right-5 flex gap-2 rounded-full px-3 py-2">
          {items.map((_, index) => (
            <button
              key={index}
              onClick={() => {
                setImageError(false);
                setCurrentIndex(index);
              }}
              className={`h-2 rounded-full transition-[width,background-color] duration-300 ${
                index === currentIndex
                  ? "w-8 bg-accent"
                  : "w-2 bg-white/45 hover:bg-white/75"
              }`}
              aria-label={`Go to slide ${index + 1}`}
            />
          ))}
        </div>
      )}
    </div>
  );
}
