"use client";

import {
  ApiOutlined,
  ClockCircleOutlined,
  FastBackwardFilled,
  FastForwardFilled,
  FastForwardOutlined,
  ForwardOutlined,
  GlobalOutlined,
  HeartFilled,
  HeartOutlined,
  NumberOutlined,
  PlaySquareFilled,
  ReloadOutlined,
  RightOutlined,
  ScissorOutlined,
  SortAscendingOutlined,
  SortDescendingOutlined,
  WarningOutlined,
} from "@ant-design/icons";
import { renderToStaticMarkup } from "react-dom/server";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import Hls from "hls.js";
import type Artplayer from "artplayer";
import type { Setting, SettingOption } from "artplayer";
import type {
  Danmu,
  Option as DanmakuOption,
  Result as DanmakuPluginResult,
} from "artplayer-plugin-danmuku";
import Image from "next/image";
import { App, Button, Divider, Tag } from "antd";
import { env } from "@/shared/env";
import { createPlaceholderImageUrl } from "@/shared/media/placeholder-image";
import type { Episode, PlayPageData } from "../domain/playback-page-data";
import { classifyVideoResolution } from "../domain/playback-quality";
import {
  createPlaybackDanmakuUrl,
  playbackDanmakuSegmentEndpoint,
} from "../domain/playback-danmaku";
import {
  type AdSkipSegment,
  type DetectedIntroOutro,
  type SeriesAdSkipConfig,
  type SourceAdSkipRule,
  type UserAdSkipSettings,
  createSeriesAdSkipKey,
  defaultSeriesAdSkipConfig,
  defaultSourceAdSkipRule,
  detectIntroOutroFromDanmaku,
  detectM3u8AdSegments,
  findActiveAdSegment,
  getAdSegmentKey,
  getEffectiveSkipModeForSegment,
  mergeAdSkipSegments,
  readAllSeriesAdSkipConfigs,
  readAllSourceAdSkipRules,
  replaceAllSeriesAdSkipConfigs,
  replaceAllSourceAdSkipRules,
  resolveEffectiveAdSkipSettings,
  saveSeriesAdSkipConfig,
  saveSourceAdSkipRule,
} from "../domain/playback-ad-skip";
import { AdSkipSettingsModal } from "./ad-skip-settings-modal";

const episodeGroupSize = 50;
const playbackDurationSeconds = 45 * 60 + 8;
const defaultPlaybackVolume: number = 50;
const playbackVolumeStorageKey = "mixtv.playback.volume";
const playbackDanmakuStorageKey = "mixtv.playback.danmaku";
const strongBufferingStorageKey = "mixtv.playback.strong-buffering";
const playbackRateOptions = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;
type PlaybackDanmakuSpeedStep = {
  hide?: boolean;
  name: string;
  value: number;
};

const minPlaybackDanmakuSpeed = 1;
const maxPlaybackDanmakuSpeed = 24;
const playbackDanmakuSpeedSteps: readonly PlaybackDanmakuSpeedStep[] = [
  { name: "极慢", value: 24 },
  { name: "较慢", value: 19, hide: true },
  { name: "适中", value: 15 },
  { name: "较快", value: 11, hide: true },
  { name: "极快", value: 8 },
];

type PlaybackDanmakuPreferences = {
  antiOverlap: boolean;
  color: string;
  emitter: boolean;
  fontSize: number;
  margin: NonNullable<DanmakuOption["margin"]>;
  mode: NonNullable<DanmakuOption["mode"]>;
  modes: NonNullable<DanmakuOption["modes"]>;
  opacity: number;
  speed: number;
  synchronousPlayback: boolean;
  visible: boolean;
};

const defaultPlaybackDanmakuSettings: PlaybackDanmakuPreferences = {
  antiOverlap: true,
  color: "#FFFFFF",
  emitter: false,
  fontSize: 20,
  margin: [10, "75%"],
  mode: 0,
  modes: [0, 1, 2],
  opacity: 0.85,
  speed: 15,
  synchronousPlayback: true,
  visible: true,
};
type HlsBufferConfig = ConstructorParameters<typeof Hls>[0];
const tabGlowClassNames = [
  "before:bg-[radial-gradient(circle_at_42%_42%,color-mix(in_srgb,var(--accent)_13%,transparent)_0%,transparent_36%),radial-gradient(circle_at_62%_58%,color-mix(in_srgb,var(--accent)_9%,transparent)_0%,transparent_34%),radial-gradient(ellipse_64%_42%_at_52%_50%,color-mix(in_srgb,var(--accent)_6%,transparent)_0%,transparent_72%)]",
  "before:bg-[radial-gradient(circle_at_36%_56%,color-mix(in_srgb,var(--accent)_12%,transparent)_0%,transparent_32%),radial-gradient(circle_at_58%_38%,color-mix(in_srgb,var(--accent)_9%,transparent)_0%,transparent_38%),radial-gradient(ellipse_70%_46%_at_50%_52%,color-mix(in_srgb,var(--accent)_5%,transparent)_0%,transparent_74%)]",
  "before:bg-[radial-gradient(circle_at_46%_34%,color-mix(in_srgb,var(--accent)_11%,transparent)_0%,transparent_34%),radial-gradient(circle_at_66%_54%,color-mix(in_srgb,var(--accent)_8%,transparent)_0%,transparent_36%),radial-gradient(ellipse_58%_52%_at_48%_54%,color-mix(in_srgb,var(--accent)_6%,transparent)_0%,transparent_76%)]",
  "before:bg-[radial-gradient(circle_at_34%_44%,color-mix(in_srgb,var(--accent)_10%,transparent)_0%,transparent_30%),radial-gradient(circle_at_54%_64%,color-mix(in_srgb,var(--accent)_11%,transparent)_0%,transparent_35%),radial-gradient(ellipse_68%_40%_at_55%_48%,color-mix(in_srgb,var(--accent)_5%,transparent)_0%,transparent_72%)]",
] as const;

type TabGlowClassName = (typeof tabGlowClassNames)[number];
type ArtplayerWithHls = Artplayer & { hls?: Hls };
type PlaybackSourceOption = {
  id: string;
  key: string;
  name: string;
  ping?: number;
  pingStatus?: "probing" | "done" | "failed";
  probe_url?: string;
  quality?: string;
  source_name: string;
  total_episodes: number;
};
type PlaybackSourceSseResult = Omit<PlaybackSourceOption, "ping"> & {
  ping?: unknown;
};
type PlaybackSourceSseEvent =
  | { event: "start"; data: { total: number } }
  | { event: "result"; data: PlaybackSourceSseResult }
  | { event: "complete"; data: { completed: number; total: number } }
  | { event: "error"; data: { message?: string } };
type PlaybackDanmakuResponseItem = {
  color?: unknown;
  emitter?: unknown;
  antiOverlap?: unknown;
  fontSize?: unknown;
  mode?: unknown;
  modes?: unknown;
  opacity?: unknown;
  speed?: unknown;
  synchronousPlayback?: unknown;
  text?: unknown;
  time?: unknown;
  visible?: unknown;
};

function getArtplayerDanmakuPlugin(
  art: Artplayer,
): DanmakuPluginResult | undefined {
  return art.plugins.artplayerPluginDanmuku as DanmakuPluginResult | undefined;
}

function resumeDanmakuPluginIfPlaying(
  art: Artplayer,
  danmakuPlugin: DanmakuPluginResult,
) {
  const pluginWithRuntime = danmakuPlugin as DanmakuPluginResult & {
    isStop?: boolean;
    start?: () => void;
  };

  if (
    art.playing &&
    pluginWithRuntime.isStop &&
    typeof pluginWithRuntime.start === "function"
  ) {
    pluginWithRuntime.start();
  }
}

function findPlaybackDanmakuSpeedStepByName(
  name: string | null | undefined,
): PlaybackDanmakuSpeedStep | undefined {
  const trimmed = name?.trim();

  if (!trimmed) {
    return undefined;
  }

  return playbackDanmakuSpeedSteps.find((step) => step.name === trimmed);
}

function findNearestPlaybackDanmakuSpeedStepIndex(speed: number): number {
  const exactIndex = playbackDanmakuSpeedSteps.findIndex(
    (step) => step.value === speed,
  );

  if (exactIndex >= 0) {
    return exactIndex;
  }

  let bestIndex = 0;
  let bestDiff = Math.abs(playbackDanmakuSpeedSteps[0]!.value - speed);

  for (let index = 1; index < playbackDanmakuSpeedSteps.length; index += 1) {
    const diff = Math.abs(playbackDanmakuSpeedSteps[index]!.value - speed);

    if (diff < bestDiff) {
      bestDiff = diff;
      bestIndex = index;
    }
  }

  return bestIndex;
}

function readDanmakuSpeedLabelFromPlayer(art: Artplayer): string | undefined {
  const playerElement = (
    art as Artplayer & { template?: { $player?: ParentNode } }
  ).template?.$player;

  return (
    playerElement
      ?.querySelector(".apd-config-speed .apd-value")
      ?.textContent?.trim() || undefined
  );
}

function syncDanmakuSpeedWithPlugin(art: Artplayer, speed: number) {
  const normalizedSpeed = clamp(
    speed,
    minPlaybackDanmakuSpeed,
    maxPlaybackDanmakuSpeed,
  );
  const danmakuPlugin = getArtplayerDanmakuPlugin(art);

  if (danmakuPlugin?.option) {
    danmakuPlugin.option.speed = normalizedSpeed;
  }

  const stepIndex = findNearestPlaybackDanmakuSpeedStepIndex(normalizedSpeed);
  const step = playbackDanmakuSpeedSteps[stepIndex];
  const playerElement = (
    art as Artplayer & { template?: { $player?: ParentNode } }
  ).template?.$player;
  const speedContainer = playerElement?.querySelector(".apd-config-speed");

  if (!step || !speedContainer) {
    return;
  }

  const valueElement = speedContainer.querySelector(".apd-value");

  if (valueElement) {
    valueElement.textContent = step.name;
  }

  const dotElement = speedContainer.querySelector<HTMLElement>(".apd-slider-dot");

  if (dotElement && playbackDanmakuSpeedSteps.length > 1) {
    const percentage =
      (stepIndex / (playbackDanmakuSpeedSteps.length - 1)) * 100;
    dotElement.style.left = `${percentage}%`;
  }
}

function getEpisodeGroups(episodes: Episode[]) {
  return Array.from(
    { length: Math.ceil(episodes.length / episodeGroupSize) },
    (_, index) => {
      const start = index * episodeGroupSize;
      const groupEpisodes = episodes.slice(start, start + episodeGroupSize);

      return {
        key: `${groupEpisodes[0]?.number ?? start}-${groupEpisodes.at(-1)?.number ?? start}`,
        label: `${groupEpisodes[0]?.number ?? start}-${groupEpisodes.at(-1)?.number ?? start}`,
        episodes: groupEpisodes,
      };
    },
  );
}

function getEpisodeGroupKeyForEpisode(
  episodes: Episode[],
  episodeNumber: number,
) {
  const group = getEpisodeGroups(episodes).find((currentGroup) =>
    currentGroup.episodes.some((episode) => episode.number === episodeNumber),
  );

  return group?.key ?? getEpisodeGroups(episodes)[0]?.key ?? "";
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

function normalizeResumeTime(value: number | undefined) {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : 0;
}

function createPlayUrl(input: { id: string; source: string }) {
  const searchParams = new URLSearchParams({
    id: input.id.trim(),
    source: input.source.trim(),
  });

  return `/play?${searchParams.toString()}`;
}

function createPlaybackSourcesUrl(input: {
  index: string;
  keyword: string;
  refresh?: boolean;
}) {
  const searchParams = new URLSearchParams({
    index: input.index.trim(),
    keyword: input.keyword.trim(),
  });

  if (input.refresh) {
    searchParams.set("refresh", "1");
  }

  return `/api/play/sources?${searchParams.toString()}`;
}

function formatPlaybackSourcePingLabel(source: PlaybackSourceOption) {
  if (source.pingStatus === "probing" && source.ping === undefined) {
    return "测速中...";
  }

  return formatPlaybackSourcePing(source.ping);
}

function formatPlaybackSourcePing(ping: unknown) {
  const value = typeof ping === "number" ? ping : Number(ping);

  if (!Number.isFinite(value) || value < 0) {
    return "未知";
  }

  if (value < 1000) {
    return `${Math.round(value)} ms`;
  }

  const seconds = value / 1000;
  const formatted = seconds < 10
    ? seconds.toFixed(1).replace(/\.0$/, "")
    : String(Math.round(seconds));

  return `${formatted} s`;
}

function getPlaybackSourcePingTagColor(ping: unknown) {
  const value = typeof ping === "number" ? ping : Number(ping);

  if (!Number.isFinite(value) || value < 0) {
    return "default";
  }

  if (value < 800) {
    return "success";
  }

  if (value < 2000) {
    return "warning";
  }

  return "error";
}

function getPlaybackQualityTagColor(quality?: string) {
  const normalized = quality?.trim().toUpperCase();

  if (!normalized) {
    return "default";
  }

  if (normalized === "4K") {
    return "gold";
  }

  if (normalized === "2K") {
    return "purple";
  }

  if (normalized === "1080P" || normalized === "蓝光") {
    return "processing";
  }

  if (
    normalized === "720P" ||
    normalized === "超清" ||
    normalized === "高清" ||
    normalized === "HD"
  ) {
    return "cyan";
  }

  return "default";
}

function getPlaybackQualityRank(quality?: string): number {
  const normalized = quality?.trim().toUpperCase();

  if (!normalized) {
    return 0;
  }

  if (normalized === "4K" || normalized === "2160P") {
    return 6;
  }

  if (normalized === "2K" || normalized === "1440P") {
    return 5;
  }

  if (normalized === "1080P" || normalized === "蓝光") {
    return 4;
  }

  if (
    normalized === "720P" ||
    normalized === "超清" ||
    normalized === "高清" ||
    normalized === "HD"
  ) {
    return 3;
  }

  if (normalized === "480P" || normalized === "标清" || normalized === "SD") {
    return 2;
  }

  return 1;
}

function getPlaybackSourceSortPing(ping?: number): number {
  return typeof ping === "number" && Number.isFinite(ping) && ping >= 0
    ? ping
    : Number.POSITIVE_INFINITY;
}

function sortPlaybackSourceOptions(
  sources: PlaybackSourceOption[],
  detectedQualityBySource: Record<string, string>,
): PlaybackSourceOption[] {
  return [...sources].sort((left, right) => {
    const leftQuality =
      detectedQualityBySource[`${left.key}:${left.id}`] ??
      left.quality?.trim();
    const rightQuality =
      detectedQualityBySource[`${right.key}:${right.id}`] ??
      right.quality?.trim();
    const qualityDiff =
      getPlaybackQualityRank(rightQuality) - getPlaybackQualityRank(leftQuality);

    if (qualityDiff !== 0) {
      return qualityDiff;
    }

    return (
      getPlaybackSourceSortPing(left.ping) -
      getPlaybackSourceSortPing(right.ping)
    );
  });
}

function readClientPlaybackSourcePing(startedAt: number) {
  return Math.max(0, Math.round(performance.now() - startedAt));
}

function createPlaybackSourceProbeUrl(source: PlaybackSourceOption) {
  const rawProbeUrl = source.probe_url?.trim();

  if (!rawProbeUrl) {
    return null;
  }

  try {
    const url = new URL(
      rawProbeUrl,
      typeof window === "undefined" ? undefined : window.location.href,
    );
    url.searchParams.set("_mixtv_probe", String(Date.now()));
    return url.toString();
  } catch {
    return null;
  }
}

async function measurePlaybackSourcePing(
  source: PlaybackSourceOption,
  signal: AbortSignal,
) {
  const probeUrl = createPlaybackSourceProbeUrl(source);

  if (!probeUrl || signal.aborted) {
    return undefined;
  }

  const probeController = new AbortController();
  const handleAbort = () => probeController.abort();
  signal.addEventListener("abort", handleAbort, { once: true });
  const timeoutHandle = setTimeout(() => probeController.abort(), 5000);
  const startedAt = performance.now();

  try {
    await fetch(probeUrl, {
      cache: "no-store",
      mode: "no-cors",
      signal: probeController.signal,
    });
  } catch {
    return undefined;
  } finally {
    clearTimeout(timeoutHandle);
    signal.removeEventListener("abort", handleAbort);
  }

  if (signal.aborted || probeController.signal.aborted) {
    return undefined;
  }

  return readClientPlaybackSourcePing(startedAt);
}

function upsertPlaybackSourceOption(
  source: PlaybackSourceOption,
  seen: Map<string, PlaybackSourceOption>,
  setOptions: (sources: PlaybackSourceOption[]) => void,
  signal: AbortSignal,
): Promise<void> {
  const key = `${source.key}:${source.id}`;
  const hasProbeUrl = Boolean(createPlaybackSourceProbeUrl(source));
  seen.set(key, {
    ...source,
    pingStatus: hasProbeUrl ? "probing" : "failed",
  });
  setOptions(Array.from(seen.values()));

  return measurePlaybackSourcePing(source, signal).then((ping) => {
    if (signal.aborted) {
      return;
    }

    const current = seen.get(key);

    if (!current) {
      return;
    }

    seen.set(key, {
      ...current,
      ...(ping === undefined ? {} : { ping }),
      pingStatus: ping === undefined ? "failed" : "done",
    });
    setOptions(Array.from(seen.values()));
  });
}

function readStoredPlaybackVolume(): number {
  if (typeof window === "undefined") {
    return defaultPlaybackVolume;
  }

  const storedValue = window.localStorage.getItem(playbackVolumeStorageKey);

  if (!storedValue) {
    return defaultPlaybackVolume;
  }

  const parsedValue = Number(storedValue);

  return Number.isFinite(parsedValue)
    ? clamp(Math.round(parsedValue), 0, 100)
    : defaultPlaybackVolume;
}

function readStoredStrongBuffering(): boolean {
  if (typeof window === "undefined") {
    return false;
  }

  return window.localStorage.getItem(strongBufferingStorageKey) === "true";
}

function storeStrongBuffering(value: boolean) {
  if (typeof window === "undefined") {
    return;
  }

  if (value) {
    window.localStorage.setItem(strongBufferingStorageKey, "true");
    return;
  }

  window.localStorage.removeItem(strongBufferingStorageKey);
}

function createHlsBufferConfig(strongBuffering: boolean): HlsBufferConfig {
  return strongBuffering
    ? {
        backBufferLength: 300,
        enableWorker: true,
        fragLoadingTimeOut: 30000,
        lowLatencyMode: false,
        manifestLoadingTimeOut: 30000,
        maxBufferLength: 240,
        maxBufferSize: 120 * 1000 * 1000,
        maxMaxBufferLength: 600,
      }
    : {
        backBufferLength: 90,
        enableWorker: true,
        fragLoadingTimeOut: 20000,
        lowLatencyMode: false,
        manifestLoadingTimeOut: 15000,
        maxBufferLength: 60,
        maxMaxBufferLength: 120,
      };
}

function formatPlaybackRateLabel(value: number) {
  return value === 1 ? "正常" : value.toFixed(2).replace(/\.?0+$/, "");
}

function readStoredPlaybackDanmakuSettings(): PlaybackDanmakuPreferences {
  if (typeof window === "undefined") {
    return { ...defaultPlaybackDanmakuSettings };
  }

  const storedValue = window.localStorage.getItem(playbackDanmakuStorageKey);

  if (!storedValue) {
    return { ...defaultPlaybackDanmakuSettings };
  }

  try {
    return normalizePlaybackDanmakuPreferences(JSON.parse(storedValue));
  } catch {
    return { ...defaultPlaybackDanmakuSettings };
  }
}

function storePlaybackDanmakuSettings(settings: PlaybackDanmakuPreferences) {
  if (typeof window === "undefined") {
    return;
  }

  window.localStorage.setItem(
    playbackDanmakuStorageKey,
    JSON.stringify(settings),
  );
}

function normalizePlaybackDanmakuMargin(
  value: unknown,
): NonNullable<DanmakuOption["margin"]> | undefined {
  if (!Array.isArray(value) || value.length < 2) {
    return undefined;
  }

  const [top, bottom] = value;

  if (typeof top !== "number" || !Number.isFinite(top)) {
    return undefined;
  }

  if (typeof bottom === "number" && Number.isFinite(bottom)) {
    return [clamp(Math.round(top), 0, 100), clamp(Math.round(bottom), 0, 100)];
  }

  if (typeof bottom === "string" && /^-?\d+(\.\d+)?%$/.test(bottom.trim())) {
    return [clamp(Math.round(top), 0, 100), bottom.trim() as `${number}%`];
  }

  return undefined;
}

function normalizePlaybackDanmakuModes(
  value: unknown,
): NonNullable<DanmakuOption["modes"]> | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }

  const nextModes = value
    .map((item) => normalizePlaybackDanmakuMode(item))
    .filter((item): item is 0 | 1 | 2 => item !== undefined);

  if (!nextModes.length) {
    return undefined;
  }

  return Array.from(new Set(nextModes));
}

function normalizePlaybackDanmakuPreferences(
  value: unknown,
): PlaybackDanmakuPreferences {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ...defaultPlaybackDanmakuSettings };
  }

  const record = value as Record<string, unknown>;

  return {
    antiOverlap:
      typeof record.antiOverlap === "boolean"
        ? record.antiOverlap
        : defaultPlaybackDanmakuSettings.antiOverlap,
    color:
      typeof record.color === "string" && record.color.trim()
        ? record.color.trim()
        : defaultPlaybackDanmakuSettings.color,
    emitter:
      typeof record.emitter === "boolean"
        ? record.emitter
        : defaultPlaybackDanmakuSettings.emitter,
    fontSize:
      typeof record.fontSize === "number" && Number.isFinite(record.fontSize)
        ? record.fontSize
        : defaultPlaybackDanmakuSettings.fontSize,
    margin:
      normalizePlaybackDanmakuMargin(record.margin) ??
      defaultPlaybackDanmakuSettings.margin,
    mode:
      normalizePlaybackDanmakuMode(record.mode) ??
      defaultPlaybackDanmakuSettings.mode,
    modes:
      normalizePlaybackDanmakuModes(record.modes) ??
      defaultPlaybackDanmakuSettings.modes,
    opacity:
      typeof record.opacity === "number" && Number.isFinite(record.opacity)
        ? clamp(record.opacity, 0, 1)
        : defaultPlaybackDanmakuSettings.opacity,
    speed:
      typeof record.speed === "number" && Number.isFinite(record.speed)
        ? clamp(
            record.speed,
            minPlaybackDanmakuSpeed,
            maxPlaybackDanmakuSpeed,
          )
        : defaultPlaybackDanmakuSettings.speed,
    synchronousPlayback:
      typeof record.synchronousPlayback === "boolean"
        ? record.synchronousPlayback
        : defaultPlaybackDanmakuSettings.synchronousPlayback,
    visible:
      typeof record.visible === "boolean"
        ? record.visible
        : defaultPlaybackDanmakuSettings.visible,
  };
}

function normalizePlaybackDanmakuMode(value: unknown): 0 | 1 | 2 | undefined {
  if (
    value === 0 ||
    value === "0" ||
    value === "scroll" ||
    value === "Scroll"
  ) {
    return 0;
  }

  if (value === 1 || value === "1" || value === "top" || value === "Top") {
    return 1;
  }

  if (
    value === 2 ||
    value === "2" ||
    value === "bottom" ||
    value === "Bottom"
  ) {
    return 2;
  }

  return undefined;
}

function normalizePlaybackDanmakuColor(value: unknown) {
  if (typeof value === "string" && value.trim()) {
    const trimmed = value.trim();
    return trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
  }

  if (typeof value === "number" && Number.isFinite(value)) {
    return `#${Math.max(0, Math.min(0xffffff, Math.floor(value)))
      .toString(16)
      .padStart(6, "0")}`;
  }

  return undefined;
}

function readPlaybackDanmakuItems(payload: unknown): Danmu[] {
  if (!Array.isArray(payload)) {
    return [];
  }

  const result: Danmu[] = [];

  for (const item of payload) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      continue;
    }

    const danmakuItem = item as PlaybackDanmakuResponseItem;
    const text =
      typeof danmakuItem.text === "string" ? danmakuItem.text.trim() : "";

    if (!text) {
      continue;
    }

    const time =
      typeof danmakuItem.time === "number"
        ? danmakuItem.time
        : Number(danmakuItem.time);

    if (!Number.isFinite(time) || time < 0) {
      continue;
    }

    const danmu: Danmu = {
      text,
      time,
    };

    const mode = normalizePlaybackDanmakuMode(danmakuItem.mode);

    if (mode !== undefined) {
      danmu.mode = mode;
    }

    const color = normalizePlaybackDanmakuColor(danmakuItem.color);

    if (color) {
      danmu.color = color;
    }

    result.push(danmu);
  }

  return result;
}

type PlaybackDanmakuSegment = {
  start: number;
  end: number;
  url: string;
  type: string;
  data?: string;
  mH5Tk?: string;
  mH5TkEnc?: string;
};

type PlaybackDanmakuResult = {
  loadMode: "full" | "segment";
  items: Danmu[];
  segments: PlaybackDanmakuSegment[];
};

function findSegmentIndexForTime(
  segments: PlaybackDanmakuSegment[],
  currentTime: number,
) {
  if (!segments.length || currentTime <= 0) {
    return 0;
  }

  const index = segments.findIndex((segment) => currentTime < segment.end);
  return index >= 0 ? index : 0;
}

function readPlaybackDanmakuSegments(value: unknown): PlaybackDanmakuSegment[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const result: PlaybackDanmakuSegment[] = [];

  for (const entry of value) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      continue;
    }

    const segment = entry as Record<string, unknown>;
    const url = typeof segment.url === "string" ? segment.url.trim() : "";

    if (!url) {
      continue;
    }

    const type = typeof segment.type === "string" ? segment.type.trim() : "";

    if (!type) {
      continue;
    }

    const start = typeof segment.start === "number" ? segment.start : Number(segment.start);
    const end = typeof segment.end === "number" ? segment.end : Number(segment.end);

    const parsed: PlaybackDanmakuSegment = {
      start: Number.isFinite(start) && start >= 0 ? start : 0,
      end: Number.isFinite(end) && end >= 0 ? end : 0,
      url,
      type,
    };

    if (typeof segment.data === "string") {
      parsed.data = segment.data;
    }

    if (typeof segment.mH5Tk === "string") {
      parsed.mH5Tk = segment.mH5Tk;
    }

    if (typeof segment.mH5TkEnc === "string") {
      parsed.mH5TkEnc = segment.mH5TkEnc;
    }

    result.push(parsed);
  }

  return result;
}

function readPlaybackDanmakuResult(payload: unknown): PlaybackDanmakuResult {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { loadMode: "full", items: readPlaybackDanmakuItems(payload), segments: [] };
  }

  const record = payload as Record<string, unknown>;
  const loadMode = record.loadMode === "segment" ? "segment" : "full";

  return {
    loadMode,
    items: readPlaybackDanmakuItems(record.items),
    segments: loadMode === "segment" ? readPlaybackDanmakuSegments(record.segments) : [],
  };
}

type PlaybackSourceSwitchResponse = {
  episodes: Episode[];
  progress: {
    id: string;
    play_episodes: number;
    play_time: number;
    source: string;
    total_time: number;
  };
  source_name: string;
  sources: Array<{
    id: string;
    latency: string;
    name: string;
    quality: string;
    status: "流畅" | "拥挤" | "维护";
    url: string;
  }>;
};

function parsePlaybackSourceSseBlock(
  block: string,
): PlaybackSourceSseEvent | null {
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
      return { event, data } as PlaybackSourceSseEvent;
    }
  } catch {
    return null;
  }

  return null;
}

function readPlaybackSourceSseEvents(buffer: string) {
  const events: PlaybackSourceSseEvent[] = [];
  let remaining = buffer;
  let separatorIndex = remaining.indexOf("\n\n");

  while (separatorIndex >= 0) {
    const block = remaining.slice(0, separatorIndex).trimEnd();
    remaining = remaining.slice(separatorIndex + 2);
    const event = parsePlaybackSourceSseBlock(block);

    if (event) {
      events.push(event);
    }

    separatorIndex = remaining.indexOf("\n\n");
  }

  return { events, remaining };
}

async function readPlaybackSourceOptions(
  response: Response,
  onResult: (source: PlaybackSourceOption) => void,
  signal?: AbortSignal,
  onError?: (message: string) => void,
) {
  if (!response.ok || !response.body) {
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    if (signal?.aborted) {
      return;
    }

    const { done, value } = await reader.read();

    if (done) {
      break;
    }

    buffer += decoder.decode(value, { stream: true });
    const parsed = readPlaybackSourceSseEvents(buffer);
    buffer = parsed.remaining;

    for (const event of parsed.events) {
      if (event.event === "result") {
        onResult({
          id: event.data.id,
          key: event.data.key,
          name: event.data.name,
          probe_url: event.data.probe_url,
          quality: event.data.quality,
          source_name: event.data.source_name,
          total_episodes: event.data.total_episodes,
        });
      } else if (event.event === "error") {
        onError?.(
          event.data.message?.trim() || "加载可用片源失败，请稍后重试。",
        );
      }
    }
  }
}

async function fetchPlaybackSourcesStream({
  index,
  keyword,
  refresh,
  signal,
  onOptionsChange,
  onError,
  onSettled,
}: {
  index: string;
  keyword: string;
  refresh: boolean;
  signal: AbortSignal;
  onOptionsChange: (sources: PlaybackSourceOption[]) => void;
  onError?: (message: string) => void;
  onSettled?: () => void;
}) {
  const seen = new Map<string, PlaybackSourceOption>();
  const pingPromises: Array<Promise<void>> = [];

  try {
    const response = await fetch(
      createPlaybackSourcesUrl({
        index,
        keyword,
        refresh,
      }),
      {
        headers: { Accept: "text/event-stream" },
        signal,
      },
    );

    if (!response.ok) {
      throw new Error("加载可用片源失败，请稍后重试。");
    }

    let streamErrorMessage: string | null = null;

    await readPlaybackSourceOptions(
      response,
      (source) => {
        pingPromises.push(
          upsertPlaybackSourceOption(source, seen, onOptionsChange, signal),
        );
      },
      signal,
      (errMessage) => {
        streamErrorMessage = errMessage;
      },
    );

    if (streamErrorMessage) {
      throw new Error(streamErrorMessage);
    }

    if (refresh && pingPromises.length > 0) {
      await Promise.allSettled(pingPromises);
    }
  } catch (error) {
    if (signal.aborted) {
      return;
    }

    const errorMessage =
      error instanceof Error && error.message
        ? error.message
        : "重新搜索片源失败，请稍后重试。";
    onError?.(errorMessage);
  } finally {
    if (!signal.aborted) {
      onSettled?.();
    }
  }
}

export function PlayPageShell({
  initialAdSkipSettings,
  initialData,
  playbackKeyword,
  playbackPlaceholderError,
  playbackIndex,
}: {
  initialAdSkipSettings?: UserAdSkipSettings;
  initialData?: PlayPageData;
  playbackKeyword?: string;
  playbackPlaceholderError?: string;
  playbackIndex?: string;
} = {}) {
  const { message } = App.useApp();
  const [playbackData, setPlaybackData] = useState<PlayPageData | null>(
    initialData ?? null,
  );
  const placeholderMessage = playbackPlaceholderError ?? "播放信息不可用";
  const playbackCoverUrl = useMemo(() => {
    if (!playbackData) {
      return createPlaceholderImageUrl({
        variant: "poster",
        fileStem: env.NEXT_PUBLIC_SITE_NAME,
        seed: "playback-placeholder",
      });
    }

    const posterUrl = playbackData.cover_default.trim();

    if (posterUrl) {
      return posterUrl;
    }

    return createPlaceholderImageUrl({
      variant: "poster",
      fileStem: playbackData.title || env.NEXT_PUBLIC_SITE_NAME,
      seed: `${playbackData.progress_source}-${playbackData.progress_id}`,
    });
  }, [playbackData]);
  const playbackCoverDefaultUrl = useMemo(() => {
    if (!playbackData) {
      return createPlaceholderImageUrl({
        variant: "poster",
        fileStem: env.NEXT_PUBLIC_SITE_NAME,
        seed: "playback-placeholder",
      });
    }

    return playbackData.cover_default.trim() || playbackCoverUrl;
  }, [playbackData, playbackCoverUrl]);
  const hasPlaybackPlaceholderError =
    Boolean(playbackPlaceholderError) || !playbackData;
  const artContainerRef = useRef<HTMLDivElement>(null);
  const artPlayerRef = useRef<Artplayer | null>(null);
  const [artPlayerHost, setArtPlayerHost] = useState<HTMLElement | null>(null);
  const [skipOverlayHost, setSkipOverlayHost] = useState<HTMLElement | null>(
    null,
  );
  const skipOverlayHostRef = useRef<HTMLDivElement | null>(null);
  const [fullscreenHost, setFullscreenHost] = useState<HTMLElement | null>(null);
  const hasAppliedResumeTimeRef = useRef(false);
  const hasPlaybackStartedRef = useRef(false);
  const initialResumeTimeSeconds = normalizeResumeTime(playbackData?.play_time);
  const [activeEpisode, setActiveEpisode] = useState(
    playbackData?.play_episodes ?? 1,
  );
  const [activeSource, setActiveSource] = useState(
    playbackData?.sources[(playbackData?.play_episodes ?? 1) - 1]?.id ??
      playbackData?.sources[0]?.id ??
      "",
  );
  const [selectedGroupKey, setSelectedGroupKey] = useState(() =>
    playbackData
      ? getEpisodeGroupKeyForEpisode(
          playbackData.episodes,
          playbackData.play_episodes,
        )
      : "",
  );
  const [selectedTabKey, setSelectedTabKey] = useState("episodes");
  const [detectedQualityBySource, setDetectedQualityBySource] = useState<
    Record<string, string>
  >({});
  const currentSourceIdentityRef = useRef(
    playbackData?.progress_source && playbackData?.progress_id
      ? `${playbackData.progress_source}:${playbackData.progress_id}`
      : "",
  );
  const [isDescending, setIsDescending] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [volume, setVolume] = useState<number>(readStoredPlaybackVolume);
  const [isStrongBuffering, setIsStrongBuffering] = useState<boolean>(
    readStoredStrongBuffering,
  );
  const [danmakuPreferences, setDanmakuPreferences] =
    useState<PlaybackDanmakuPreferences>(readStoredPlaybackDanmakuSettings);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [isWebFullscreen, setIsWebFullscreen] = useState(false);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [isFavorite, setIsFavorite] = useState(
    Boolean(playbackData?.is_favorite),
  );
  const [isFavoritePending, setIsFavoritePending] = useState(false);
  const [playbackSourceOptions, setPlaybackSourceOptions] = useState<
    PlaybackSourceOption[]
  >([]);
  const [isLoadingPlaybackSources, setIsLoadingPlaybackSources] =
    useState(false);
  const [isRefreshingPlaybackSources, setIsRefreshingPlaybackSources] =
    useState(false);
  const [playbackSourcesError, setPlaybackSourcesError] = useState<
    string | null
  >(null);
  const playbackSourcesAbortControllerRef = useRef<AbortController | null>(
    null,
  );
  const playbackSourcesRequestSeqRef = useRef(0);
  const [placeholderSourceOptions, setPlaceholderSourceOptions] = useState<
    PlaybackSourceOption[]
  >([]);
  const [placeholderSourceLoading, setPlaceholderSourceLoading] =
    useState(false);
  const [placeholderSourceError, setPlaceholderSourceError] = useState<
    string | null
  >(null);
  const [isSourceSwitching, setIsSourceSwitching] = useState(false);
  const [adSkipRulesBySource, setAdSkipRulesBySource] = useState<
    Record<string, SourceAdSkipRule>
  >(() =>
    initialAdSkipSettings
      ? replaceAllSourceAdSkipRules(initialAdSkipSettings.sourceRules)
      : readAllSourceAdSkipRules(),
  );
  const [seriesAdConfigsByKey, setSeriesAdConfigsByKey] = useState<
    Record<string, SeriesAdSkipConfig>
  >(() =>
    initialAdSkipSettings
      ? replaceAllSeriesAdSkipConfigs(initialAdSkipSettings.seriesConfigs)
      : readAllSeriesAdSkipConfigs(),
  );
  const currentSourceKey = playbackData?.progress_source?.trim() ?? "";
  const currentResourceId = playbackData?.progress_id?.trim() ?? "";
  const currentSeriesAdKey = createSeriesAdSkipKey(
    currentSourceKey,
    currentResourceId,
  );
  const adSkipRule = currentSourceKey
    ? (adSkipRulesBySource[currentSourceKey] ?? defaultSourceAdSkipRule)
    : defaultSourceAdSkipRule;
  const seriesAdConfig = currentSeriesAdKey
    ? (seriesAdConfigsByKey[currentSeriesAdKey] ?? defaultSeriesAdSkipConfig)
    : defaultSeriesAdSkipConfig;
  const adSkipRuleRef = useRef(adSkipRule);
  const seriesAdConfigRef = useRef(seriesAdConfig);
  const adSkipRulesBySourceRef = useRef(adSkipRulesBySource);
  const seriesAdConfigsByKeyRef = useRef(seriesAdConfigsByKey);
  const currentSourceKeyRef = useRef(currentSourceKey);
  const currentSeriesAdKeyRef = useRef(currentSeriesAdKey);
  const adSkipSaveSeqRef = useRef<Record<string, number>>({});
  const appliedInitialAdSkipSettingsRef = useRef<UserAdSkipSettings | undefined>(
    initialAdSkipSettings,
  );
  const hasSyncedInitialAdSkipRef = useRef(false);
  const hasFetchedAdSkipRef = useRef(false);
  const [detectedAdState, setDetectedAdState] = useState<{
    contextKey: string;
    segments: AdSkipSegment[];
  }>({ contextKey: "", segments: [] });
  const detectedAdSegmentsRef = useRef<AdSkipSegment[]>([]);
  const [detectedIntroOutroState, setDetectedIntroOutroState] = useState<{
    contextKey: string;
    result: DetectedIntroOutro;
  }>({ contextKey: "", result: {} });
  const detectedIntroOutroRef = useRef<DetectedIntroOutro>({});
  const accumulatedDanmakuRef = useRef<Array<{ time: number; text: string }>>([]);
  const [activeAdState, setActiveAdState] = useState<{
    contextKey: string;
    segment: AdSkipSegment;
    remainingSeconds: number;
  } | null>(null);
  const [adSkipModalOpen, setAdSkipModalOpen] = useState(false);
  const autoSkippedSegmentKeysRef = useRef<Set<string>>(new Set());
  const pendingAutoSkipRef = useRef<{
    key: string;
    targetTime: number;
    minConfirmedTime: number;
    attempts: number;
  } | null>(null);
  const danmakuPreferencesRef = useRef(danmakuPreferences);
  const activeEpisodeRef = useRef(activeEpisode);
  const isPlayingRef = useRef(isPlaying);
  const volumeRef = useRef(volume);
  const shouldResumePlaybackRef = useRef(false);
  const currentPlaybackSecondsRef = useRef(initialResumeTimeSeconds);
  const currentPlaybackDurationRef = useRef(playbackDurationSeconds);
  const currentPlaybackUrlRef = useRef("");
  const pendingResumeTimeRef = useRef(initialResumeTimeSeconds);
  const isSwitchingUrlRef = useRef(false);
  const awaitingNewMediaMetadataRef = useRef(false);
  const wasPrematureSwitchResolveRef = useRef(false);
  const loadedSourceUrlRef = useRef("");
  const switchSeqRef = useRef(0);
  const danmakuSegmentsRef = useRef<PlaybackDanmakuSegment[]>([]);
  const loadedDanmakuSegmentIndexesRef = useRef<Set<number>>(new Set());
  const inFlightDanmakuSegmentIndexesRef = useRef<Set<number>>(new Set());
  const segmentRetryAfterRef = useRef<Map<number, number>>(new Map());
  const activeDanmakuEpisodeRef = useRef<number>(activeEpisode);
  const danmakuRequestSeqRef = useRef(0);
  const danmakuAbortControllerRef = useRef<AbortController | null>(null);
  const artInstanceIdRef = useRef(0);
  const lastLoadedDanmakuKeyRef = useRef("");
  const lastFailedDanmakuKeyRef = useRef("");
  const danmakuRetryAfterRef = useRef(0);

  const episodeGroups = useMemo(
    () => (playbackData ? getEpisodeGroups(playbackData.episodes) : []),
    [playbackData],
  );
  const selectedGroup =
    episodeGroups.find((group) => group.key === selectedGroupKey) ??
    episodeGroups[0];
  const visibleEpisodes = selectedGroup
    ? isDescending
      ? [...selectedGroup.episodes].reverse()
      : selectedGroup.episodes
    : [];
  const currentSource =
    playbackData?.sources.find((source) => source.id === activeSource) ??
    playbackData?.sources[0];
  const currentEpisodeIndex = playbackData
    ? playbackData.episodes.findIndex(
        (episode) => episode.number === activeEpisode,
      )
    : -1;
  const hasNextEpisode = Boolean(
    playbackData &&
      currentEpisodeIndex >= 0 &&
      playbackData.episodes[currentEpisodeIndex + 1],
  );
  const hasNextEpisodeRef = useRef(hasNextEpisode);
  const playbackAdContextKey = `${currentSourceKey}:${activeEpisode}:${currentSource?.url ?? ""}`;
  const playbackAdContextKeyRef = useRef(playbackAdContextKey);
  const detectedAdSegments =
    detectedAdState.contextKey === playbackAdContextKey
      ? detectedAdState.segments
      : [];
  const detectedIntroOutro =
    detectedIntroOutroState.contextKey === playbackAdContextKey
      ? detectedIntroOutroState.result
      : {};
  const effectiveAdSkipSettings = resolveEffectiveAdSkipSettings(
    adSkipRule,
    seriesAdConfig,
    detectedIntroOutro,
  );
  const activeAdSegment =
    activeAdState && activeAdState.contextKey === playbackAdContextKey
      ? activeAdState.segment
      : null;
  const activeAdRemainingSeconds =
    activeAdState && activeAdState.contextKey === playbackAdContextKey
      ? activeAdState.remainingSeconds
      : 0;
  const currentSourceName =
    playbackData?.source_name.trim() || currentSource?.name.trim() || "";
  const currentPlaybackUrl =
    currentSource?.url ??
    playbackData?.sources[activeEpisode - 1]?.url ??
    playbackData?.sources[0]?.url ??
    "";
  const hasPlayablePlaybackData =
    !hasPlaybackPlaceholderError && Boolean(playbackData);
  const currentPlaybackDanmakuUrl = createPlaybackDanmakuUrl({
    title: playbackData?.title ?? "",
    playEpisodes: activeEpisode,
  });
  const progressTarget = useMemo(() => {
    const progressSource = playbackData?.progress_source;
    const progressId = playbackData?.progress_id;

    if (!progressSource || !progressId) {
      return null;
    }

    return { id: progressId, source: progressSource };
  }, [playbackData]);
  const sortedPlaybackSourceOptions = useMemo(
    () =>
      sortPlaybackSourceOptions(
        playbackSourceOptions,
        detectedQualityBySource,
      ),
    [detectedQualityBySource, playbackSourceOptions],
  );
  const sortedPlaceholderSourceOptions = useMemo(
    () =>
      sortPlaybackSourceOptions(
        placeholderSourceOptions,
        detectedQualityBySource,
      ),
    [detectedQualityBySource, placeholderSourceOptions],
  );
  const progressTargetRef = useRef(progressTarget);
  const playbackActionsRef = useRef<{
    skipPlayback: (seconds: number) => void;
    playNextEpisode: () => void;
  }>({
    skipPlayback: () => undefined,
    playNextEpisode: () => undefined,
  });
  useEffect(() => {
    currentPlaybackUrlRef.current = currentPlaybackUrl;
  }, [currentPlaybackUrl]);
  useEffect(() => {
    progressTargetRef.current = progressTarget;
  }, [progressTarget]);
  const setPlaybackPosterVisible = useCallback(
    (art: Artplayer, visible: boolean) => {
      const posterElement = artContainerRef.current?.querySelector(
        ".art-poster",
      ) as HTMLDivElement | null;

      if (posterElement) {
        posterElement.style.display = visible ? "" : "none";
      }
    },
    [],
  );
  const loadPlaybackDanmaku = useCallback(
    async (signal?: AbortSignal): Promise<PlaybackDanmakuResult | null> => {
      if (!currentPlaybackDanmakuUrl) {
        return { loadMode: "full", items: [], segments: [] };
      }

      try {
        const response = await fetch(currentPlaybackDanmakuUrl, {
          headers: { Accept: "application/json" },
          signal,
        });

        if (!response.ok) {
          return null;
        }

        const payload = (await response.json()) as unknown;

        return readPlaybackDanmakuResult(payload);
      } catch {
        return null;
      }
    },
    [currentPlaybackDanmakuUrl],
  );
  const updateDetectedIntroOutro = useCallback((durationOverride?: number) => {
    const rawDuration =
      durationOverride ??
      (Number.isFinite(artPlayerRef.current?.duration) &&
      (artPlayerRef.current?.duration ?? 0) > 0
        ? artPlayerRef.current?.duration
        : currentPlaybackDurationRef.current);
    const duration =
      typeof rawDuration === "number" &&
      Number.isFinite(rawDuration) &&
      rawDuration > 0
        ? rawDuration
        : undefined;
    const next = detectIntroOutroFromDanmaku(
      accumulatedDanmakuRef.current,
      duration,
    );
    detectedIntroOutroRef.current = next;
    const ctxKey = playbackAdContextKeyRef.current;
    setDetectedIntroOutroState((prev) =>
      prev.contextKey === ctxKey &&
      prev.result.introSeconds === next.introSeconds &&
      prev.result.outroSeconds === next.outroSeconds
        ? prev
        : { contextKey: ctxKey, result: next },
    );
  }, []);
  const updateDetectedIntroOutroRef = useRef(updateDetectedIntroOutro);
  const loadDanmakuSegmentByIndex = useCallback(async (index: number) => {
    const segment = danmakuSegmentsRef.current[index];
    const requestSeq = danmakuRequestSeqRef.current;
    const episodeAtRequest = activeDanmakuEpisodeRef.current;
    const retryAfter = segmentRetryAfterRef.current.get(index) ?? 0;

    if (
      !segment ||
      loadedDanmakuSegmentIndexesRef.current.has(index) ||
      inFlightDanmakuSegmentIndexesRef.current.has(index) ||
      Date.now() < retryAfter
    ) {
      return;
    }

    const art = artPlayerRef.current;

    if (!art) {
      return;
    }

    const danmakuPlugin = getArtplayerDanmakuPlugin(art);

    if (!danmakuPlugin) {
      return;
    }

    const segmentUrl = playbackDanmakuSegmentEndpoint;
    const signal = danmakuAbortControllerRef.current?.signal;

    inFlightDanmakuSegmentIndexesRef.current.add(index);

    try {
      const response = await fetch(segmentUrl, {
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        method: "POST",
        body: JSON.stringify({ segment }),
        signal,
      });

      if (!response.ok) {
        if (danmakuRequestSeqRef.current === requestSeq) {
          segmentRetryAfterRef.current.set(index, Date.now() + 5000);
        }
        return;
      }

      const payload = (await response.json()) as unknown;
      const record = payload as { items?: unknown } | null;
      const items = readPlaybackDanmakuItems(record?.items);

      // 切集会推进 danmakuRequestSeqRef 并重置 activeDanmakuEpisodeRef；此处丢弃旧在途分片，
      // 否则 plugin.load(items) 的追加语义会把旧剧集弹幕写进新剧集队列。
      if (
        artPlayerRef.current !== art ||
        danmakuRequestSeqRef.current !== requestSeq ||
        activeDanmakuEpisodeRef.current !== episodeAtRequest
      ) {
        return;
      }

      loadedDanmakuSegmentIndexesRef.current.add(index);
      segmentRetryAfterRef.current.delete(index);

      if (!items.length) {
        return;
      }

      for (const item of items) {
        if (typeof item.time === "number" && typeof item.text === "string") {
          accumulatedDanmakuRef.current.push({ time: item.time, text: item.text });
        }
      }
      updateDetectedIntroOutro();

      await danmakuPlugin.load(items);
      if (
        artPlayerRef.current === art &&
        danmakuRequestSeqRef.current === requestSeq &&
        activeDanmakuEpisodeRef.current === episodeAtRequest
      ) {
        resumeDanmakuPluginIfPlaying(art, danmakuPlugin);
      }
    } catch {
      // 分片加载失败不锁定索引，设置短冷却后允许后续 timeupdate / seeked 重试。
      if (!signal?.aborted && danmakuRequestSeqRef.current === requestSeq) {
        segmentRetryAfterRef.current.set(index, Date.now() + 5000);
      }
    } finally {
      if (danmakuRequestSeqRef.current === requestSeq) {
        inFlightDanmakuSegmentIndexesRef.current.delete(index);
      }
    }
  }, [updateDetectedIntroOutro]);
  const preloadUpcomingDanmakuSegments = useCallback(() => {
    const currentTime = currentPlaybackSecondsRef.current;
    const segments = danmakuSegmentsRef.current;

    if (!segments.length) {
      return;
    }

    const startIndex = findSegmentIndexForTime(segments, currentTime);
    void loadDanmakuSegmentByIndex(startIndex);
    void loadDanmakuSegmentByIndex(startIndex + 1);
  }, [loadDanmakuSegmentByIndex]);
  const loadPlaybackDanmakuIntoPlugin = useCallback(async () => {
    const art = artPlayerRef.current;

    if (!art) {
      return;
    }

    const danmakuPlugin = getArtplayerDanmakuPlugin(art);

    if (!danmakuPlugin) {
      return;
    }

    const loadKey = `${artInstanceIdRef.current}:${activeEpisode}:${currentPlaybackDanmakuUrl}`;

    if (lastLoadedDanmakuKeyRef.current === loadKey) {
      return;
    }

    if (
      lastLoadedDanmakuKeyRef.current === "" &&
      lastFailedDanmakuKeyRef.current === loadKey &&
      Date.now() < danmakuRetryAfterRef.current
    ) {
      return;
    }

    lastLoadedDanmakuKeyRef.current = loadKey;
    lastFailedDanmakuKeyRef.current = "";
    danmakuRetryAfterRef.current = 0;

    const requestSeq = ++danmakuRequestSeqRef.current;
    danmakuAbortControllerRef.current?.abort();
    const controller = new AbortController();
    danmakuAbortControllerRef.current = controller;

    // 切集后立即清空当前弹幕状态与队列，避免旧集弹幕在等待新接口期间残留。
    activeDanmakuEpisodeRef.current = activeEpisode;
    danmakuSegmentsRef.current = [];
    loadedDanmakuSegmentIndexesRef.current = new Set();
    inFlightDanmakuSegmentIndexesRef.current = new Set();
    segmentRetryAfterRef.current = new Map();
    accumulatedDanmakuRef.current = [];
    detectedIntroOutroRef.current = {};

    // 无参 load() 清空旧弹幕队列，避免切集残留。
    try {
      await danmakuPlugin.load();
    } catch {
      // 清空队列失败时不阻塞新剧集弹幕请求。
    }

    if (
      controller.signal.aborted ||
      artPlayerRef.current !== art ||
      danmakuRequestSeqRef.current !== requestSeq
    ) {
      return;
    }

    const result = await loadPlaybackDanmaku(controller.signal);

    if (
      !result ||
      artPlayerRef.current !== art ||
      danmakuRequestSeqRef.current !== requestSeq
    ) {
      if (!result && danmakuRequestSeqRef.current === requestSeq) {
        lastLoadedDanmakuKeyRef.current = "";
        if (!controller.signal.aborted) {
          lastFailedDanmakuKeyRef.current = loadKey;
          danmakuRetryAfterRef.current = Date.now() + 5000;
        }
      }
      return;
    }

    if (result.loadMode === "segment") {
      danmakuSegmentsRef.current = result.segments;

      const startIndex = findSegmentIndexForTime(
        result.segments,
        currentPlaybackSecondsRef.current,
      );
      void loadDanmakuSegmentByIndex(startIndex);
      void loadDanmakuSegmentByIndex(startIndex + 1);
      return;
    }

    if (result.items.length) {
      for (const item of result.items) {
        if (typeof item.time === "number" && typeof item.text === "string") {
          accumulatedDanmakuRef.current.push({ time: item.time, text: item.text });
        }
      }
      updateDetectedIntroOutro();
      await danmakuPlugin.load(result.items);
      if (
        artPlayerRef.current === art &&
        danmakuRequestSeqRef.current === requestSeq
      ) {
        resumeDanmakuPluginIfPlaying(art, danmakuPlugin);
      }
    }
  }, [
    activeEpisode,
    currentPlaybackDanmakuUrl,
    loadDanmakuSegmentByIndex,
    loadPlaybackDanmaku,
    updateDetectedIntroOutro,
  ]);
  const loadPlaybackDanmakuIntoPluginRef = useRef(
    loadPlaybackDanmakuIntoPlugin,
  );
  useEffect(() => {
    loadPlaybackDanmakuIntoPluginRef.current = loadPlaybackDanmakuIntoPlugin;
  }, [loadPlaybackDanmakuIntoPlugin]);
  const preloadUpcomingDanmakuSegmentsRef = useRef(
    preloadUpcomingDanmakuSegments,
  );
  useEffect(() => {
    preloadUpcomingDanmakuSegmentsRef.current = preloadUpcomingDanmakuSegments;
  }, [preloadUpcomingDanmakuSegments]);
  useEffect(() => {
    danmakuPreferencesRef.current = danmakuPreferences;
  }, [danmakuPreferences]);
  useEffect(() => {
    adSkipRuleRef.current = adSkipRule;
  }, [adSkipRule]);
  useEffect(() => {
    seriesAdConfigRef.current = seriesAdConfig;
  }, [seriesAdConfig]);
  useEffect(() => {
    adSkipRulesBySourceRef.current = adSkipRulesBySource;
  }, [adSkipRulesBySource]);
  useEffect(() => {
    seriesAdConfigsByKeyRef.current = seriesAdConfigsByKey;
  }, [seriesAdConfigsByKey]);
  useEffect(() => {
    currentSourceKeyRef.current = currentSourceKey;
  }, [currentSourceKey]);
  useEffect(() => {
    currentSeriesAdKeyRef.current = currentSeriesAdKey;
  }, [currentSeriesAdKey]);
  useEffect(() => {
    if (initialAdSkipSettings) {
      if (appliedInitialAdSkipSettingsRef.current !== initialAdSkipSettings) {
        appliedInitialAdSkipSettingsRef.current = initialAdSkipSettings;
        const syncedRules = replaceAllSourceAdSkipRules(
          initialAdSkipSettings.sourceRules,
        );
        const syncedConfigs = replaceAllSeriesAdSkipConfigs(
          initialAdSkipSettings.seriesConfigs,
        );
        adSkipRulesBySourceRef.current = syncedRules;
        seriesAdConfigsByKeyRef.current = syncedConfigs;
        setAdSkipRulesBySource(syncedRules);
        setSeriesAdConfigsByKey(syncedConfigs);
        adSkipRuleRef.current = currentSourceKeyRef.current
          ? (syncedRules[currentSourceKeyRef.current] ?? defaultSourceAdSkipRule)
          : defaultSourceAdSkipRule;
        seriesAdConfigRef.current = currentSeriesAdKeyRef.current
          ? (syncedConfigs[currentSeriesAdKeyRef.current] ??
            defaultSeriesAdSkipConfig)
          : defaultSeriesAdSkipConfig;
        hasSyncedInitialAdSkipRef.current = true;
      } else if (!hasSyncedInitialAdSkipRef.current) {
        hasSyncedInitialAdSkipRef.current = true;
        replaceAllSourceAdSkipRules(adSkipRulesBySourceRef.current);
        replaceAllSeriesAdSkipConfigs(seriesAdConfigsByKeyRef.current);
      }
      return;
    }

    if (!playbackData || hasFetchedAdSkipRef.current) {
      return;
    }

    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch("/api/play/ad-skip", {
          signal: controller.signal,
        });
        if (!response.ok || controller.signal.aborted) {
          return;
        }
        const payload = (await response.json().catch(() => null)) as unknown;
        if (
          controller.signal.aborted ||
          !payload ||
          typeof payload !== "object" ||
          Array.isArray(payload)
        ) {
          return;
        }
        const record = payload as {
          sourceRules?: unknown;
          seriesConfigs?: unknown;
        };
        if (
          !record.sourceRules ||
          typeof record.sourceRules !== "object" ||
          Array.isArray(record.sourceRules) ||
          !record.seriesConfigs ||
          typeof record.seriesConfigs !== "object" ||
          Array.isArray(record.seriesConfigs)
        ) {
          return;
        }

        hasFetchedAdSkipRef.current = true;
        if (Object.keys(adSkipSaveSeqRef.current).length > 0) {
          return;
        }

        const syncedRules = replaceAllSourceAdSkipRules(
          record.sourceRules as Record<string, SourceAdSkipRule>,
        );
        const syncedConfigs = replaceAllSeriesAdSkipConfigs(
          record.seriesConfigs as Record<string, SeriesAdSkipConfig>,
        );
        adSkipRulesBySourceRef.current = syncedRules;
        seriesAdConfigsByKeyRef.current = syncedConfigs;
        setAdSkipRulesBySource(syncedRules);
        setSeriesAdConfigsByKey(syncedConfigs);
        adSkipRuleRef.current = currentSourceKeyRef.current
          ? (syncedRules[currentSourceKeyRef.current] ?? defaultSourceAdSkipRule)
          : defaultSourceAdSkipRule;
        seriesAdConfigRef.current = currentSeriesAdKeyRef.current
          ? (syncedConfigs[currentSeriesAdKeyRef.current] ??
            defaultSeriesAdSkipConfig)
          : defaultSeriesAdSkipConfig;
      } catch {
        // Keep localStorage cache fallback when network or auth is unavailable.
      }
    })();

    return () => {
      controller.abort();
    };
  }, [initialAdSkipSettings, playbackData]);
  useEffect(() => {
    hasNextEpisodeRef.current = hasNextEpisode;
  }, [hasNextEpisode]);
  useEffect(() => {
    updateDetectedIntroOutroRef.current = updateDetectedIntroOutro;
  }, [updateDetectedIntroOutro]);
  useEffect(() => {
    playbackAdContextKeyRef.current = playbackAdContextKey;
    detectedAdSegmentsRef.current = [];
    detectedIntroOutroRef.current = {};
    accumulatedDanmakuRef.current = [];
    autoSkippedSegmentKeysRef.current.clear();
    pendingAutoSkipRef.current = null;
  }, [playbackAdContextKey]);
  const evaluatePlaybackAdSkip = useCallback((art: Artplayer) => {
    if (isSwitchingUrlRef.current || awaitingNewMediaMetadataRef.current) {
      return;
    }

    const rule = adSkipRuleRef.current;
    const seriesCfg = seriesAdConfigRef.current;
    const detectedIo = detectedIntroOutroRef.current;
    const effective = resolveEffectiveAdSkipSettings(
      rule,
      seriesCfg,
      detectedIo,
    );

    if (
      effective.adSkipMode === "off" &&
      effective.introOutroSkipMode === "off"
    ) {
      pendingAutoSkipRef.current = null;
      setActiveAdState((prev) => (prev ? null : prev));
      return;
    }

    const duration =
      Number.isFinite(art.duration) && art.duration > 0
        ? art.duration
        : undefined;
    const merged = mergeAdSkipSegments(
      detectedAdSegmentsRef.current,
      rule,
      seriesCfg,
      duration,
      detectedIo,
    ).filter(
      (segment) => getEffectiveSkipModeForSegment(segment, effective) !== "off",
    );
    const active = findActiveAdSegment(merged, art.currentTime);
    const activeKey = active ? getAdSegmentKey(active) : null;

    const pending = pendingAutoSkipRef.current;
    if (
      pending &&
      (!active ||
        activeKey !== pending.key ||
        art.currentTime >= pending.minConfirmedTime) &&
      !art.video.seeking
    ) {
      autoSkippedSegmentKeysRef.current.add(pending.key);
      pendingAutoSkipRef.current = null;
    }

    if (!active) {
      setActiveAdState((prev) => (prev ? null : prev));
      return;
    }

    const key = activeKey!;
    const segmentMode = getEffectiveSkipModeForSegment(active, effective);

    const haveMetadataState =
      typeof HTMLMediaElement !== "undefined" &&
      typeof HTMLMediaElement.HAVE_METADATA === "number"
        ? HTMLMediaElement.HAVE_METADATA
        : 1;
    const seekable = art.video.seekable;
    let hasSeekableRange = !seekable || seekable.length > 0;
    if (
      hasSeekableRange &&
      seekable &&
      seekable.length > 0 &&
      typeof seekable.end === "function"
    ) {
      try {
        const maxSeekable = seekable.end(seekable.length - 1);
        if (
          active.kind !== "outro" &&
          Number.isFinite(maxSeekable) &&
          maxSeekable < active.end - 0.3
        ) {
          hasSeekableRange = false;
        }
      } catch {
        hasSeekableRange = false;
      }
    }
    const canSeek =
      duration !== undefined &&
      art.video.readyState >= haveMetadataState &&
      !art.video.seeking &&
      hasSeekableRange;

    const currentPending = pendingAutoSkipRef.current;
    if (currentPending && currentPending.key === key) {
      if (segmentMode !== "auto") {
        pendingAutoSkipRef.current = null;
      } else if (art.video.seeking) {
        setActiveAdState((prev) => (prev ? null : prev));
        return;
      } else if (art.currentTime < currentPending.minConfirmedTime) {
        if (currentPending.attempts < 5 && canSeek) {
          art.currentTime = currentPending.targetTime;
          currentPlaybackSecondsRef.current = currentPending.targetTime;
          preloadUpcomingDanmakuSegmentsRef.current();
          currentPending.attempts += 1;
          art.notice.show =
            active.kind === "outro"
              ? "已自动跳过片尾"
              : active.kind === "intro"
                ? "已自动跳过片头"
                : `已自动跳过 ${Math.max(1, Math.round(active.end - active.start))} 秒广告`;
          setActiveAdState(null);
          if (
            !art.video.seeking &&
            art.currentTime >= currentPending.minConfirmedTime
          ) {
            autoSkippedSegmentKeysRef.current.add(key);
            pendingAutoSkipRef.current = null;
          }
          return;
        }

        if (currentPending.attempts >= 5) {
          autoSkippedSegmentKeysRef.current.add(key);
          pendingAutoSkipRef.current = null;
        }
      }
    }

    if (
      segmentMode === "auto" &&
      !autoSkippedSegmentKeysRef.current.has(key)
    ) {
      if (active.kind === "outro" && hasNextEpisodeRef.current) {
        autoSkippedSegmentKeysRef.current.add(key);
        pendingAutoSkipRef.current = null;
        art.notice.show = "已自动跳过片尾，进入下一集";
        setActiveAdState(null);
        playbackActionsRef.current.playNextEpisode();
        return;
      }

      if (canSeek) {
        const targetTime =
          active.kind === "outro"
            ? duration
            : Math.min(duration, active.end + 0.2);
        art.currentTime = targetTime;
        currentPlaybackSecondsRef.current = targetTime;
        preloadUpcomingDanmakuSegmentsRef.current();
        art.notice.show =
          active.kind === "outro"
            ? "已自动跳过片尾"
            : active.kind === "intro"
              ? "已自动跳过片头"
              : `已自动跳过 ${Math.max(1, Math.round(active.end - active.start))} 秒广告`;
        setActiveAdState(null);

        const minConfirmedTime =
          active.kind === "outro"
            ? Math.max(0, targetTime - 1)
            : Math.max(0, active.end - 0.3);

        if (!art.video.seeking && art.currentTime >= minConfirmedTime) {
          autoSkippedSegmentKeysRef.current.add(key);
          pendingAutoSkipRef.current = null;
        } else {
          pendingAutoSkipRef.current = {
            key,
            targetTime,
            minConfirmedTime,
            attempts: 1,
          };
        }
        return;
      }
    }

    const ctxKey = playbackAdContextKeyRef.current;
    const remainingSeconds = Math.max(1, Math.ceil(active.end - art.currentTime));
    setActiveAdState((prev) =>
      prev &&
      prev.contextKey === ctxKey &&
      getAdSegmentKey(prev.segment) === key &&
      prev.remainingSeconds === remainingSeconds
        ? prev
        : { contextKey: ctxKey, segment: active, remainingSeconds },
    );
  }, []);
  const evaluatePlaybackAdSkipRef = useRef(evaluatePlaybackAdSkip);
  useEffect(() => {
    evaluatePlaybackAdSkipRef.current = evaluatePlaybackAdSkip;
  }, [evaluatePlaybackAdSkip]);
  const syncAdSkipEvaluationState = useCallback(
    (rule: SourceAdSkipRule, seriesConfig: SeriesAdSkipConfig) => {
      const nextEffective = resolveEffectiveAdSkipSettings(
        rule,
        seriesConfig,
        detectedIntroOutroRef.current,
      );
      if (
        nextEffective.adSkipMode === "off" &&
        nextEffective.introOutroSkipMode === "off"
      ) {
        setActiveAdState(null);
      } else if (artPlayerRef.current) {
        evaluatePlaybackAdSkip(artPlayerRef.current);
      }
    },
    [evaluatePlaybackAdSkip],
  );
  const handleAdSkipRuleChange = useCallback(
    (nextRule: SourceAdSkipRule) => {
      const sourceKey = currentSourceKey;
      const previousRule = sourceKey
        ? adSkipRulesBySourceRef.current[sourceKey]
        : undefined;
      const nextRules = saveSourceAdSkipRule(sourceKey, nextRule);
      adSkipRulesBySourceRef.current = nextRules;
      adSkipRuleRef.current = nextRule;
      setAdSkipRulesBySource(nextRules);
      autoSkippedSegmentKeysRef.current.clear();
      pendingAutoSkipRef.current = null;
      syncAdSkipEvaluationState(nextRule, seriesAdConfigRef.current);

      if (!sourceKey) {
        return;
      }

      const seqKey = `source:${sourceKey}`;
      const nextSeq = (adSkipSaveSeqRef.current[seqKey] ?? 0) + 1;
      adSkipSaveSeqRef.current[seqKey] = nextSeq;

      void (async () => {
        try {
          const response = await fetch("/api/play/ad-skip", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              scope: "source",
              key: sourceKey,
              rule: nextRule,
            }),
          });
          const payload = (await response.json().catch(() => null)) as {
            message?: string;
            setting?: { scope?: string; key?: string; rule?: SourceAdSkipRule };
          } | null;

          if (adSkipSaveSeqRef.current[seqKey] !== nextSeq) {
            return;
          }

          if (!response.ok || !payload?.setting?.rule) {
            throw new Error(payload?.message || "保存跳过设置失败，已恢复原设置");
          }

          const settledRules = saveSourceAdSkipRule(
            sourceKey,
            payload.setting.rule,
          );
          adSkipRulesBySourceRef.current = settledRules;
          setAdSkipRulesBySource(settledRules);
          if (sourceKey === currentSourceKeyRef.current) {
            adSkipRuleRef.current = payload.setting.rule;
          }
        } catch (error) {
          if (adSkipSaveSeqRef.current[seqKey] !== nextSeq) {
            return;
          }

          const nextRollbackMap = { ...adSkipRulesBySourceRef.current };
          if (previousRule) {
            nextRollbackMap[sourceKey] = previousRule;
          } else {
            delete nextRollbackMap[sourceKey];
          }
          const rolledBackRules = replaceAllSourceAdSkipRules(nextRollbackMap);
          adSkipRulesBySourceRef.current = rolledBackRules;
          setAdSkipRulesBySource(rolledBackRules);
          if (sourceKey === currentSourceKeyRef.current) {
            const restoredRule =
              rolledBackRules[sourceKey] ?? defaultSourceAdSkipRule;
            adSkipRuleRef.current = restoredRule;
            syncAdSkipEvaluationState(restoredRule, seriesAdConfigRef.current);
          }
          message.error(
            error instanceof Error && error.message
              ? error.message
              : "保存跳过设置失败，已恢复原设置",
          );
        }
      })();
    },
    [currentSourceKey, message, syncAdSkipEvaluationState],
  );
  const handleSeriesAdConfigChange = useCallback(
    (nextConfig: SeriesAdSkipConfig) => {
      const seriesKey = currentSeriesAdKey;
      const previousConfig = seriesKey
        ? seriesAdConfigsByKeyRef.current[seriesKey]
        : undefined;
      const nextConfigs = saveSeriesAdSkipConfig(seriesKey, nextConfig);
      seriesAdConfigsByKeyRef.current = nextConfigs;
      seriesAdConfigRef.current = nextConfig;
      setSeriesAdConfigsByKey(nextConfigs);
      autoSkippedSegmentKeysRef.current.clear();
      pendingAutoSkipRef.current = null;
      syncAdSkipEvaluationState(adSkipRuleRef.current, nextConfig);

      if (!seriesKey) {
        return;
      }

      const seqKey = `series:${seriesKey}`;
      const nextSeq = (adSkipSaveSeqRef.current[seqKey] ?? 0) + 1;
      adSkipSaveSeqRef.current[seqKey] = nextSeq;

      void (async () => {
        try {
          const response = await fetch("/api/play/ad-skip", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              scope: "series",
              key: seriesKey,
              config: nextConfig,
            }),
          });
          const payload = (await response.json().catch(() => null)) as {
            message?: string;
            setting?: {
              scope?: string;
              key?: string;
              config?: SeriesAdSkipConfig;
            };
          } | null;

          if (adSkipSaveSeqRef.current[seqKey] !== nextSeq) {
            return;
          }

          if (!response.ok || !payload?.setting?.config) {
            throw new Error(payload?.message || "保存跳过设置失败，已恢复原设置");
          }

          const settledConfigs = saveSeriesAdSkipConfig(
            seriesKey,
            payload.setting.config,
          );
          seriesAdConfigsByKeyRef.current = settledConfigs;
          setSeriesAdConfigsByKey(settledConfigs);
          if (seriesKey === currentSeriesAdKeyRef.current) {
            seriesAdConfigRef.current = payload.setting.config;
          }
        } catch (error) {
          if (adSkipSaveSeqRef.current[seqKey] !== nextSeq) {
            return;
          }

          const nextRollbackMap = { ...seriesAdConfigsByKeyRef.current };
          if (previousConfig) {
            nextRollbackMap[seriesKey] = previousConfig;
          } else {
            delete nextRollbackMap[seriesKey];
          }
          const rolledBackConfigs =
            replaceAllSeriesAdSkipConfigs(nextRollbackMap);
          seriesAdConfigsByKeyRef.current = rolledBackConfigs;
          setSeriesAdConfigsByKey(rolledBackConfigs);
          if (seriesKey === currentSeriesAdKeyRef.current) {
            const restoredConfig =
              rolledBackConfigs[seriesKey] ?? defaultSeriesAdSkipConfig;
            seriesAdConfigRef.current = restoredConfig;
            syncAdSkipEvaluationState(adSkipRuleRef.current, restoredConfig);
          }
          message.error(
            error instanceof Error && error.message
              ? error.message
              : "保存跳过设置失败，已恢复原设置",
          );
        }
      })();
    },
    [currentSeriesAdKey, message, syncAdSkipEvaluationState],
  );
  const skipToPlaybackTime = useCallback(
    (targetSeconds: number, noticeText?: string) => {
      const art = artPlayerRef.current;

      if (!art) {
        return;
      }

      const nextTime =
        Number.isFinite(art.duration) && art.duration > 0
          ? clamp(targetSeconds, 0, art.duration)
          : Math.max(0, targetSeconds);

      art.currentTime = nextTime;
      currentPlaybackSecondsRef.current = nextTime;
      preloadUpcomingDanmakuSegmentsRef.current();
      setActiveAdState(null);

      if (noticeText) {
        art.notice.show = noticeText;
      }
    },
    [],
  );
  const handleManualSkipAd = useCallback(() => {
    if (!activeAdSegment) {
      return;
    }

    autoSkippedSegmentKeysRef.current.add(getAdSegmentKey(activeAdSegment));
    pendingAutoSkipRef.current = null;

    if (activeAdSegment.kind === "outro") {
      if (hasNextEpisodeRef.current) {
        setActiveAdState(null);
        if (artPlayerRef.current) {
          artPlayerRef.current.notice.show = "已跳过片尾，进入下一集";
        }
        playbackActionsRef.current.playNextEpisode();
        return;
      }

      skipToPlaybackTime(activeAdSegment.end, "已跳过片尾");
      return;
    }

    skipToPlaybackTime(
      activeAdSegment.end + 0.2,
      activeAdSegment.kind === "intro" ? "已跳过片头" : "已跳过广告",
    );
  }, [activeAdSegment, skipToPlaybackTime]);
  const getCurrentPlaybackTime = useCallback(
    () => artPlayerRef.current?.currentTime ?? currentPlaybackSecondsRef.current,
    [],
  );
  const getCurrentPlaybackDuration = useCallback(() => {
    const duration = artPlayerRef.current?.duration;
    return typeof duration === "number" && Number.isFinite(duration) && duration > 0
      ? duration
      : currentPlaybackDurationRef.current;
  }, []);
  const uploadPlaybackProgress = useCallback(() => {
    const art = artPlayerRef.current;
    const currentProgressTarget = progressTargetRef.current;

    if (
      !currentProgressTarget ||
      hasPlaybackPlaceholderError ||
      !art ||
      !playbackData
    ) {
      return;
    }

    const playTime = Math.floor(
      Math.max(0, art.currentTime || currentPlaybackSecondsRef.current),
    );
    const totalTime = Math.floor(
      Math.max(0, art.duration || currentPlaybackDurationRef.current),
    );

    void fetch("/api/play/progress", {
      body: JSON.stringify({
        id: currentProgressTarget.id,
        source: currentProgressTarget.source,
        play_episodes: activeEpisodeRef.current,
        play_time: playTime,
        total_time: totalTime,
      }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    }).catch(() => undefined);
  }, [hasPlaybackPlaceholderError, playbackData]);
  const uploadPlaybackProgressRef = useRef(uploadPlaybackProgress);
  useEffect(() => {
    uploadPlaybackProgressRef.current = uploadPlaybackProgress;
  }, [uploadPlaybackProgress]);
  const handleRefreshPlaybackSources = useCallback(() => {
    const index = playbackData?.index?.trim();
    const keyword = playbackData?.title.trim();

    if (
      !index ||
      !keyword ||
      isRefreshingPlaybackSources ||
      isSourceSwitching
    ) {
      return;
    }

    playbackSourcesAbortControllerRef.current?.abort();
    const controller = new AbortController();
    playbackSourcesAbortControllerRef.current = controller;
    const requestSeq = ++playbackSourcesRequestSeqRef.current;

    setPlaybackSourcesError(null);
    setIsLoadingPlaybackSources(true);
    setIsRefreshingPlaybackSources(true);
    setPlaybackSourceOptions([]);

    void fetchPlaybackSourcesStream({
      index,
      keyword,
      refresh: true,
      signal: controller.signal,
      onOptionsChange: (sources) => {
        if (playbackSourcesRequestSeqRef.current === requestSeq) {
          setPlaybackSourceOptions(sources);
        }
      },
      onError: (errorMessage) => {
        if (playbackSourcesRequestSeqRef.current === requestSeq) {
          setPlaybackSourcesError(errorMessage);
          message.error(errorMessage);
        }
      },
      onSettled: () => {
        if (playbackSourcesRequestSeqRef.current === requestSeq) {
          setIsLoadingPlaybackSources(false);
          setIsRefreshingPlaybackSources(false);
        }
      },
    });
  }, [
    isRefreshingPlaybackSources,
    isSourceSwitching,
    message,
    playbackData?.index,
    playbackData?.title,
  ]);
  useEffect(() => {
    const index = playbackData?.index?.trim();
    const keyword = playbackData?.title.trim();

    if (!index || !keyword) {
      return;
    }

    playbackSourcesAbortControllerRef.current?.abort();
    const controller = new AbortController();
    playbackSourcesAbortControllerRef.current = controller;
    const requestSeq = ++playbackSourcesRequestSeqRef.current;

    queueMicrotask(() => {
      if (
        controller.signal.aborted ||
        playbackSourcesRequestSeqRef.current !== requestSeq
      ) {
        return;
      }

      setPlaybackSourcesError(null);
      setIsLoadingPlaybackSources(true);
      setPlaybackSourceOptions([]);
    });

    void fetchPlaybackSourcesStream({
      index,
      keyword,
      refresh: false,
      signal: controller.signal,
      onOptionsChange: (sources) => {
        if (playbackSourcesRequestSeqRef.current === requestSeq) {
          setPlaybackSourceOptions(sources);
        }
      },
      onSettled: () => {
        if (playbackSourcesRequestSeqRef.current === requestSeq) {
          setIsLoadingPlaybackSources(false);
          setIsRefreshingPlaybackSources(false);
        }
      },
    });

    return () => {
      controller.abort();
    };
  }, [playbackData?.index, playbackData?.title]);
  useEffect(() => {
    if (
      !hasPlaybackPlaceholderError ||
      !playbackIndex?.trim() ||
      !playbackKeyword?.trim()
    ) {
      return;
    }

    const controller = new AbortController();
    const seen = new Map<string, PlaybackSourceOption>();
    queueMicrotask(() => {
      setPlaceholderSourceLoading(true);
      setPlaceholderSourceError(null);
      setPlaceholderSourceOptions([]);
    });

    void fetch(
      createPlaybackSourcesUrl({
        index: playbackIndex,
        keyword: playbackKeyword,
      }),
      {
        headers: { Accept: "text/event-stream" },
        signal: controller.signal,
      },
    )
      .then(async (response) => {
        if (!response.ok) {
          throw new Error("Failed to load playback sources.");
        }

        await readPlaybackSourceOptions(
          response,
          (source) => {
            upsertPlaybackSourceOption(
              source,
              seen,
              setPlaceholderSourceOptions,
              controller.signal,
            );
          },
          controller.signal,
        );
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setPlaceholderSourceError("未能加载可用片源，请稍后重试。");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setPlaceholderSourceLoading(false);
        }
      });

    return () => controller.abort();
  }, [hasPlaybackPlaceholderError, playbackIndex, playbackKeyword]);
  const switchPlaybackSource = useCallback(
    async (source: PlaybackSourceOption) => {
      if (!playbackData || isSourceSwitching) {
        return;
      }

      const art = artPlayerRef.current;
      const currentTime = Math.floor(
        Math.max(0, art?.currentTime || currentPlaybackSecondsRef.current),
      );
      const totalTime = Math.floor(
        Math.max(0, art?.duration || currentPlaybackDurationRef.current),
      );

      setIsSourceSwitching(true);
      setPlaybackError(null);

      try {
        const response = await fetch("/api/play/source-switch", {
          body: JSON.stringify({
            currentId: playbackData.progress_id,
            currentSource: playbackData.progress_source,
            play_episodes: activeEpisodeRef.current,
            play_time: currentTime,
            targetId: source.id,
            targetSource: source.key,
            total_time: totalTime,
          }),
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          method: "POST",
        });

        if (!response.ok) {
          const data = (await response.json().catch(() => null)) as {
            message?: string;
          } | null;
          message.error(data?.message ?? "切换源失败，请稍后重试。");
          return;
        }

        const data = (await response.json()) as PlaybackSourceSwitchResponse;
        const nextPlayEpisodes = data.progress.play_episodes;
        const nextSourceId =
          data.sources[nextPlayEpisodes - 1]?.id ?? data.sources[0]?.id ?? "";
        const nextUrl = createPlayUrl({
          id: data.progress.id,
          source: data.progress.source,
        });
        progressTargetRef.current = { id: data.progress.id, source: data.progress.source };

        setPlaybackData((current) => {
          if (!current) {
            return current;
          }

          return {
            ...current,
            area: data.source_name || current.area,
            episodes: data.episodes,
            play_episodes: nextPlayEpisodes,
            play_time: data.progress.play_time,
            progress_id: data.progress.id,
            progress_source: data.progress.source,
            source_name: data.source_name || current.source_name,
            sources: data.sources,
          };
        });

        setActiveEpisode(nextPlayEpisodes);
        setActiveSource(nextSourceId);
        setSelectedGroupKey(
          getEpisodeGroupKeyForEpisode(data.episodes, nextPlayEpisodes),
        );
        const resumeTime = normalizeResumeTime(
          data.progress.play_time || currentTime,
        );
        pendingResumeTimeRef.current = resumeTime;
        currentPlaybackSecondsRef.current = resumeTime;
        currentPlaybackDurationRef.current =
          data.progress.total_time || totalTime;
        hasAppliedResumeTimeRef.current = false;
        hasPlaybackStartedRef.current = false;

        if (typeof window !== "undefined") {
          window.history.replaceState(null, "", nextUrl);
        }
      } catch {
        message.error("切换源失败，请稍后重试。");
      } finally {
        setIsSourceSwitching(false);
      }
    },
    [isSourceSwitching, message, playbackData],
  );
  useEffect(() => {
    if (
      !playbackData?.progress_id ||
      !playbackData?.progress_source ||
      typeof window === "undefined"
    ) {
      return;
    }

    const nextUrl = createPlayUrl({
      id: playbackData.progress_id,
      source: playbackData.progress_source,
    });

    if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
      window.history.replaceState(null, "", nextUrl);
    }
  }, [playbackData?.progress_id, playbackData?.progress_source]);
  const resetPlaybackForEpisode = useCallback(
    (episodeNumber: number) => {
      const art = artPlayerRef.current;

      if (!playbackData) {
        return;
      }

      const nextSource =
        playbackData.sources[episodeNumber - 1] ?? playbackData.sources[0];
      const nextSourceId = nextSource?.id ?? "";
      const isDifferentSource = Boolean(
        nextSource?.url && nextSource.url !== currentPlaybackUrlRef.current,
      );

      shouldResumePlaybackRef.current = isPlayingRef.current;
      hasPlaybackStartedRef.current = false;
      pendingAutoSkipRef.current = null;
      lastFailedDanmakuKeyRef.current = "";
      danmakuRetryAfterRef.current = 0;

      if (art && isDifferentSource) {
        isSwitchingUrlRef.current = true;
      }

      setPlaybackData((current) =>
        current
          ? {
              ...current,
              play_episodes: episodeNumber,
              play_time: 0,
            }
          : current,
      );
      setActiveEpisode(episodeNumber);
      setSelectedGroupKey(
        getEpisodeGroupKeyForEpisode(playbackData.episodes, episodeNumber),
      );
      setActiveSource(nextSourceId);
      currentPlaybackSecondsRef.current = 0;
      pendingResumeTimeRef.current = 0;
      setPlaybackError(null);
      setIsPlaying(false);

      if (art) {
        art.pause();
        if (!isDifferentSource) {
          art.currentTime = 0;
        }
        art.poster = playbackCoverDefaultUrl;
        setPlaybackPosterVisible(art, true);
      }
    },
    [playbackData, playbackCoverDefaultUrl, setPlaybackPosterVisible],
  );
  const playNextEpisode = useCallback(() => {
    if (!playbackData) {
      return;
    }

    const currentIndex = playbackData.episodes.findIndex(
      (episode) => episode.number === activeEpisode,
    );
    const nextEpisode = playbackData.episodes[currentIndex + 1];

    if (!nextEpisode) {
      return;
    }

    resetPlaybackForEpisode(nextEpisode.number);
  }, [activeEpisode, playbackData, resetPlaybackForEpisode]);
  const skipPlayback = useCallback((seconds: number) => {
    const art = artPlayerRef.current;
    const maxSeconds =
      currentPlaybackDurationRef.current > 0
        ? currentPlaybackDurationRef.current
        : playbackDurationSeconds;

    if (!art) {
      currentPlaybackSecondsRef.current = clamp(
        currentPlaybackSecondsRef.current + seconds,
        0,
        maxSeconds,
      );
      return;
    }

    const nextTime = clamp(art.currentTime + seconds, 0, maxSeconds);
    art.currentTime = nextTime;
    currentPlaybackSecondsRef.current = nextTime;
  }, []);
  useEffect(() => {
    playbackActionsRef.current = {
      skipPlayback,
      playNextEpisode,
    };
  }, [playNextEpisode, skipPlayback]);
  const capturePlaybackCover = useCallback(
    (art: Artplayer) => {
      if (hasPlaybackStartedRef.current) {
        return;
      }

      const video = art.video;

      if (
        !video.videoWidth ||
        !video.videoHeight ||
        video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA
      ) {
        return;
      }

      try {
        const canvas = document.createElement("canvas");
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;

        const context = canvas.getContext("2d");

        if (!context) {
          return;
        }

        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        art.poster = canvas.toDataURL("image/jpeg", 0.82);
        setPlaybackPosterVisible(art, !art.playing);
      } catch {
        art.poster = playbackCoverDefaultUrl;
        setPlaybackPosterVisible(art, !art.playing);
      }
    },
    [playbackCoverDefaultUrl, setPlaybackPosterVisible],
  );
  const capturePlaybackCoverRef = useRef(capturePlaybackCover);
  useEffect(() => {
    capturePlaybackCoverRef.current = capturePlaybackCover;
  }, [capturePlaybackCover]);
  const toggleStrongBuffering = useCallback((enabled: boolean) => {
    const art = artPlayerRef.current;

    if (art) {
      const currentSeconds = Math.max(0, art.currentTime || 0);
      currentPlaybackSecondsRef.current = currentSeconds;
      pendingResumeTimeRef.current = currentSeconds;
      currentPlaybackDurationRef.current = Math.max(0, art.duration || 0);
      shouldResumePlaybackRef.current = isPlayingRef.current;
    }

    hasAppliedResumeTimeRef.current = false;
    setIsStrongBuffering(enabled);
    storeStrongBuffering(enabled);
  }, []);
  const playerSettings = useMemo<Setting[]>(
    () => [
      {
        name: "mixtv-strong-buffering",
        html: "强力缓冲",
        tooltip: isStrongBuffering ? "开启" : "关闭",
        switch: isStrongBuffering,
        onSwitch(item: SettingOption) {
          const nextValue = !item.switch;

          toggleStrongBuffering(nextValue);

          return nextValue;
        },
      },
      {
        name: "mixtv-playback-rate",
        html: "播放速度",
        tooltip: formatPlaybackRateLabel(1),
        selector: playbackRateOptions.map((rate) => ({
          name: `mixtv-playback-rate-${rate}`,
          value: rate,
          default: rate === 1,
          html: formatPlaybackRateLabel(rate),
        })),
        onSelect(item: SettingOption) {
          const nextRate = Number(item.value);

          if (Number.isFinite(nextRate) && nextRate > 0) {
            this.playbackRate = nextRate;
          }

          return typeof item.html === "string"
            ? item.html
            : formatPlaybackRateLabel(this.playbackRate);
        },
      },
    ],
    [isStrongBuffering, toggleStrongBuffering],
  );

  useEffect(() => {
    const container = artContainerRef.current;

    if (!hasPlayablePlaybackData || !container) {
      return;
    }

    let isMounted = true;
    setPlaybackError(null);
    hasAppliedResumeTimeRef.current = false;

    void Promise.all([
      import("artplayer"),
      import("artplayer-plugin-danmuku"),
    ]).then(
      ([
        { default: ArtplayerConstructor },
        { default: artplayerPluginDanmuku },
      ]) => {
        if (!isMounted || !artContainerRef.current) {
          return;
        }

        loadedSourceUrlRef.current = currentPlaybackUrlRef.current;
        const art = new ArtplayerConstructor({
          container: artContainerRef.current,
          url: currentPlaybackUrlRef.current,
          type: "m3u8",
          poster: playbackCoverDefaultUrl,
          volume: defaultPlaybackVolume / 100,
          muted: defaultPlaybackVolume === 0,
          playbackRate: false,
          setting: true,
          hotkey: true,
          fullscreen: true,
          fullscreenWeb: true,
          miniProgressBar: false,
          playsInline: true,
          moreVideoAttr: {
            crossOrigin: "anonymous",
            preload: "auto",
          },
          settings: playerSettings,
          plugins: [
            artplayerPluginDanmuku({
              danmuku: [] as Danmu[],
              ...danmakuPreferencesRef.current,
              SPEED: {
                min: 0,
                max: playbackDanmakuSpeedSteps.length - 1,
                steps: playbackDanmakuSpeedSteps.map((step) => ({ ...step })),
              } as DanmakuOption["SPEED"],
            }),
          ],
          customType: {
            m3u8(video, url, artInstance) {
              const player = artInstance as ArtplayerWithHls;

              autoSkippedSegmentKeysRef.current.clear();
      pendingAutoSkipRef.current = null;
              detectedAdSegmentsRef.current = [];
              player.hls?.destroy();
              player.hls = undefined;

              if (Hls.isSupported()) {
                const hls = new Hls(
                  createHlsBufferConfig(isStrongBuffering),
                );

                hls.on(Hls.Events.LEVEL_LOADED, (_event, data) => {
                  const fragments = (data.details?.fragments ?? []).map((frag) => ({
                    start: frag.start,
                    duration: frag.duration,
                    cc: frag.cc,
                    url: frag.url,
                    relurl: frag.relurl,
                  }));
                  const detected = detectM3u8AdSegments(fragments);
                  detectedAdSegmentsRef.current = detected;
                  setDetectedAdState({
                    contextKey: playbackAdContextKeyRef.current,
                    segments: detected,
                  });
                  evaluatePlaybackAdSkipRef.current(artInstance);
                });
                hls.loadSource(url);
                hls.attachMedia(video);
                hls.on(Hls.Events.ERROR, (_event, data) => {
                  if (data.fatal) {
                    if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
                      hls.startLoad();
                      return;
                    }

                    if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
                      hls.recoverMediaError();
                      return;
                    }

                    setPlaybackError("视频加载失败，请稍后重试或切换线路。");
                  }
                });

                player.hls = hls;
                artInstance.on("destroy", () => hls.destroy());
                return;
              }

              if (video.canPlayType("application/vnd.apple.mpegurl")) {
                video.preload = "auto";
                video.src = url;
                video.load();
                return;
              }

              setPlaybackError("当前浏览器不支持 HLS 播放。");
            },
          },
        });

        artInstanceIdRef.current += 1;
        lastLoadedDanmakuKeyRef.current = "";
        lastFailedDanmakuKeyRef.current = "";
        danmakuRetryAfterRef.current = 0;
        artPlayerRef.current = art;
        const playerEl = art.template?.$player ?? null;
        setArtPlayerHost(playerEl);
        let overlayEl: HTMLDivElement | null = null;
        if (playerEl) {
          overlayEl = document.createElement("div");
          overlayEl.dataset.mixtvSkipOverlay = "true";
          overlayEl.style.position = "absolute";
          overlayEl.style.inset = "0";
          overlayEl.style.zIndex = "110";
          overlayEl.style.pointerEvents = "none";
          overlayEl.style.overflow = "visible";
          overlayEl.style.transform = "translate3d(0, 0, 0)";
          overlayEl.style.webkitTransform = "translate3d(0, 0, 0)";
          playerEl.append(overlayEl);
        }
        skipOverlayHostRef.current = overlayEl;
        setSkipOverlayHost(overlayEl);
        art.playbackRate = 1;
        art.volume = volumeRef.current / 100;
        art.muted = volumeRef.current === 0;
        art.controls.add({
          name: "mixtv-skip-backward",
          html: renderToStaticMarkup(<FastBackwardFilled />),
          position: "left",
          index: 11,
          tooltip: "快退 10 秒",
          click: () => playbackActionsRef.current.skipPlayback(-10),
        });
        art.controls.add({
          name: "mixtv-skip-forward",
          html: renderToStaticMarkup(<FastForwardFilled />),
          position: "left",
          index: 12,
          tooltip: "快进 10 秒",
          click: () => playbackActionsRef.current.skipPlayback(10),
        });
        art.controls.add({
          name: "mixtv-next-episode",
          html: renderToStaticMarkup(<ForwardOutlined />),
          position: "left",
          index: 13,
          tooltip: "下一集",
          click: () => playbackActionsRef.current.playNextEpisode(),
        });
        art.on("video:loadedmetadata", () => {
          const hadPrematureResolve = wasPrematureSwitchResolveRef.current;
          awaitingNewMediaMetadataRef.current = false;
          wasPrematureSwitchResolveRef.current = false;

          const detectedQuality = classifyVideoResolution(
            art.video.videoWidth,
            art.video.videoHeight,
          );
          const sourceIdentity = currentSourceIdentityRef.current;

          if (detectedQuality && sourceIdentity) {
            setDetectedQualityBySource((current) =>
              current[sourceIdentity] === detectedQuality
                ? current
                : { ...current, [sourceIdentity]: detectedQuality },
            );
          }

          if (Number.isFinite(art.duration) && art.duration > 0) {
            currentPlaybackDurationRef.current = art.duration;
            updateDetectedIntroOutroRef.current(art.duration);
          }
          const resumeTimeSeconds = pendingResumeTimeRef.current;
          if (
            !isSwitchingUrlRef.current &&
            !hasAppliedResumeTimeRef.current &&
            resumeTimeSeconds > 0
          ) {
            const nextTime =
              Number.isFinite(art.duration) && art.duration > 0
                ? clamp(resumeTimeSeconds, 0, art.duration)
                : resumeTimeSeconds;

            hasAppliedResumeTimeRef.current = true;
            pendingResumeTimeRef.current = 0;
            art.currentTime = nextTime;
            currentPlaybackSecondsRef.current = nextTime;
            preloadUpcomingDanmakuSegmentsRef.current();
          }
          if (hadPrematureResolve) {
            queueMicrotask(() => {
              if (artPlayerRef.current === art) {
                evaluatePlaybackAdSkipRef.current(art);
              }
            });
          } else {
            evaluatePlaybackAdSkipRef.current(art);
          }
          void loadPlaybackDanmakuIntoPluginRef.current();
        });
        art.on("video:durationchange", () => {
          if (Number.isFinite(art.duration) && art.duration > 0) {
            currentPlaybackDurationRef.current = art.duration;
            updateDetectedIntroOutroRef.current(art.duration);
          }
        });
        art.on("video:timeupdate", () => {
          if (!isSwitchingUrlRef.current) {
            currentPlaybackSecondsRef.current = art.currentTime;
          }
          preloadUpcomingDanmakuSegmentsRef.current();
          evaluatePlaybackAdSkipRef.current(art);
        });
        art.on("video:loadeddata", () => capturePlaybackCoverRef.current(art));
        art.on("video:seeked", () => {
          currentPlaybackSecondsRef.current = art.currentTime;
          preloadUpcomingDanmakuSegmentsRef.current();
          capturePlaybackCoverRef.current(art);
          uploadPlaybackProgressRef.current();
          evaluatePlaybackAdSkipRef.current(art);
        });
        art.on("video:play", () => {
          setPlaybackError(null);
          setIsPlaying(true);
          hasPlaybackStartedRef.current = true;
          art.poster = "";
          setPlaybackPosterVisible(art, false);
          evaluatePlaybackAdSkipRef.current(art);
        });
        art.on("video:playing", () => {
          evaluatePlaybackAdSkipRef.current(art);
          void loadPlaybackDanmakuIntoPluginRef.current();
        });
        art.on("video:pause", () => {
          setIsPlaying(false);
          uploadPlaybackProgressRef.current();
        });
        art.on("video:ended", () => {
          uploadPlaybackProgressRef.current();
          playbackActionsRef.current.playNextEpisode();
        });
        art.on("video:canplay", () => {
          capturePlaybackCoverRef.current(art);
          evaluatePlaybackAdSkipRef.current(art);
          if (
            shouldResumePlaybackRef.current &&
            !isSwitchingUrlRef.current &&
            !awaitingNewMediaMetadataRef.current
          ) {
            shouldResumePlaybackRef.current = false;
            void art.play();
          }
        });
        art.on("video:canplaythrough", () => {
          capturePlaybackCoverRef.current(art);
        });
        art.on("fullscreen", (state) => {
          setIsNativeFullscreen(Boolean(state));
          const playerEl = art.template?.$player;
          const overlayEl = skipOverlayHostRef.current;
          if (playerEl && overlayEl && overlayEl.parentElement !== playerEl) {
            playerEl.append(overlayEl);
          }
          evaluatePlaybackAdSkipRef.current(art);
        });
        art.on("fullscreenWeb", (state) => {
          setIsWebFullscreen(state);
          evaluatePlaybackAdSkipRef.current(art);
        });
        art.on("video:volumechange", () => {
          const nextVolume = Math.round(art.volume * 100);

          setVolume(nextVolume);
          if (typeof window !== "undefined") {
            window.localStorage.setItem(
              playbackVolumeStorageKey,
              String(nextVolume),
            );
          }
        });
        art.on("artplayerPluginDanmuku:config", (option) => {
          const matchedStep = findPlaybackDanmakuSpeedStepByName(
            readDanmakuSpeedLabelFromPlayer(art),
          );

          if (matchedStep && option && typeof option === "object") {
            (option as { speed?: number }).speed = matchedStep.value;
          }

          const nextPreferences = normalizePlaybackDanmakuPreferences(option);

          setDanmakuPreferences(nextPreferences);
          storePlaybackDanmakuSettings(nextPreferences);
        });
        syncDanmakuSpeedWithPlugin(art, danmakuPreferencesRef.current.speed);
        art.on("error", () => {
          setPlaybackError("视频加载失败，请稍后重试或切换线路。");
        });

        if (shouldResumePlaybackRef.current || isPlayingRef.current) {
          shouldResumePlaybackRef.current = false;
          void art.play();
        }

        void loadPlaybackDanmakuIntoPluginRef.current();
      },
    );

    return () => {
      isMounted = false;
      danmakuAbortControllerRef.current?.abort();
      lastLoadedDanmakuKeyRef.current = "";
      lastFailedDanmakuKeyRef.current = "";
      danmakuRetryAfterRef.current = 0;
      artPlayerRef.current?.destroy(false);
      artPlayerRef.current = null;
      if (skipOverlayHostRef.current) {
        skipOverlayHostRef.current.remove();
        skipOverlayHostRef.current = null;
      }
      setSkipOverlayHost(null);
      setArtPlayerHost(null);
      setFullscreenHost(null);
      setIsNativeFullscreen(false);
      setIsWebFullscreen(false);
    };
    // Keep the Artplayer instance mounted across episode/source URL changes so
    // browser fullscreen is not torn down while switching videos.
  }, [
    hasPlayablePlaybackData,
    isStrongBuffering,
    playbackCoverDefaultUrl,
    playerSettings,
    setPlaybackPosterVisible,
  ]);

  useEffect(() => {
    currentSourceIdentityRef.current =
      playbackData?.progress_source && playbackData?.progress_id
        ? `${playbackData.progress_source}:${playbackData.progress_id}`
        : "";
  }, [playbackData?.progress_id, playbackData?.progress_source]);

  useEffect(() => {
    activeEpisodeRef.current = activeEpisode;
  }, [activeEpisode]);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    if (!isPlaying) {
      return;
    }

    const intervalId = window.setInterval(uploadPlaybackProgress, 20000);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [isPlaying, uploadPlaybackProgress]);

  useEffect(() => {
    const handlePageHide = () => uploadPlaybackProgress();
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        uploadPlaybackProgress();
      }
    };

    window.addEventListener("pagehide", handlePageHide);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      window.removeEventListener("pagehide", handlePageHide);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [uploadPlaybackProgress]);

  useEffect(() => {
    if (typeof document === "undefined") {
      return;
    }

    const syncFullscreenHost = () => {
      const doc = document as Document & {
        webkitFullscreenElement?: Element | null;
        webkitCurrentFullScreenElement?: Element | null;
        mozFullScreenElement?: Element | null;
      };
      const fsEl =
        doc.fullscreenElement ??
        doc.webkitFullscreenElement ??
        doc.webkitCurrentFullScreenElement ??
        doc.mozFullScreenElement ??
        null;

      const overlayEl = skipOverlayHostRef.current;
      if (artPlayerHost && overlayEl && overlayEl.parentElement !== artPlayerHost) {
        artPlayerHost.append(overlayEl);
      }

      const isDocumentFullscreenForPlayer =
        fsEl instanceof HTMLElement &&
        Boolean(
          (artPlayerHost &&
            (fsEl === artPlayerHost || fsEl.contains(artPlayerHost))) ||
            artContainerRef.current?.contains(fsEl),
        );
      setIsNativeFullscreen(isDocumentFullscreenForPlayer);

      if (
        fsEl instanceof HTMLElement &&
        !(fsEl instanceof HTMLVideoElement) &&
        artPlayerHost &&
        fsEl !== artPlayerHost &&
        !fsEl.contains(artPlayerHost) &&
        artContainerRef.current?.contains(fsEl)
      ) {
        setFullscreenHost(fsEl);
      } else {
        setFullscreenHost(null);
      }
    };

    syncFullscreenHost();
    document.addEventListener("fullscreenchange", syncFullscreenHost);
    document.addEventListener("webkitfullscreenchange", syncFullscreenHost);
    document.addEventListener("mozfullscreenchange", syncFullscreenHost);

    return () => {
      document.removeEventListener("fullscreenchange", syncFullscreenHost);
      document.removeEventListener("webkitfullscreenchange", syncFullscreenHost);
      document.removeEventListener("mozfullscreenchange", syncFullscreenHost);
    };
  }, [artPlayerHost]);

  useEffect(() => {
    volumeRef.current = volume;

    if (!artPlayerRef.current) {
      return;
    }

    artPlayerRef.current.volume = volume / 100;
    artPlayerRef.current.muted = volume === 0;
  }, [volume]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    window.localStorage.setItem(playbackVolumeStorageKey, String(volume));
  }, [volume]);

  useEffect(() => {
    storePlaybackDanmakuSettings(danmakuPreferences);
  }, [danmakuPreferences]);

  useEffect(() => {
    void loadPlaybackDanmakuIntoPlugin();
  }, [activeEpisode, loadPlaybackDanmakuIntoPlugin]);

  const toggleFavorite = useCallback(async () => {
    if (isFavoritePending) {
      return;
    }

    setIsFavoritePending(true);

    try {
      if (!playbackData) {
        return;
      }

      const response = await fetch(
        `/api/favorites/${encodeURIComponent(playbackData.progress_source)}/${encodeURIComponent(playbackData.progress_id)}`,
        {
          headers: { Accept: "application/json" },
          method: isFavorite ? "DELETE" : "POST",
        },
      );

      if (!response.ok) {
        return;
      }

      setIsFavorite((value) => !value);
    } catch {
      // Keep the current local favorite state when the API call fails.
    } finally {
      setIsFavoritePending(false);
    }
  }, [isFavorite, isFavoritePending, playbackData]);

  useEffect(() => {
    const art = artPlayerRef.current;

    if (
      !art ||
      !currentSource ||
      loadedSourceUrlRef.current === currentSource.url ||
      art.url === currentSource.url
    ) {
      return;
    }

    const shouldResumePlayback =
      shouldResumePlaybackRef.current || isPlayingRef.current;
    shouldResumePlaybackRef.current = false;
    hasAppliedResumeTimeRef.current = false;
    isSwitchingUrlRef.current = true;
    awaitingNewMediaMetadataRef.current = true;
    wasPrematureSwitchResolveRef.current = false;
    loadedSourceUrlRef.current = currentSource.url;
    const switchSeq = ++switchSeqRef.current;
    if (art) {
      art.poster = playbackCoverDefaultUrl;
      setPlaybackPosterVisible(art, true);
    }
    setPlaybackError(null);

    void art
      .switchUrl(currentSource.url)
      .then(() => {
        if (switchSeqRef.current !== switchSeq) {
          return;
        }
        isSwitchingUrlRef.current = false;
        if (awaitingNewMediaMetadataRef.current) {
          wasPrematureSwitchResolveRef.current = true;
          if (shouldResumePlayback) {
            shouldResumePlaybackRef.current = true;
          }
          return;
        }
        if (pendingResumeTimeRef.current > 0) {
          const nextTime =
            Number.isFinite(art.duration) && art.duration > 0
              ? clamp(pendingResumeTimeRef.current, 0, art.duration)
              : pendingResumeTimeRef.current;

          art.currentTime = nextTime;
          currentPlaybackSecondsRef.current = nextTime;
          pendingResumeTimeRef.current = 0;
          hasAppliedResumeTimeRef.current = true;
          preloadUpcomingDanmakuSegmentsRef.current();
        }
        evaluatePlaybackAdSkipRef.current(art);
        if (shouldResumePlayback) {
          void art.play();
        }
      })
      .catch(() => {
        if (switchSeqRef.current !== switchSeq) {
          return;
        }
        isSwitchingUrlRef.current = false;
        awaitingNewMediaMetadataRef.current = false;
        wasPrematureSwitchResolveRef.current = false;
        setPlaybackError("切换线路失败，请稍后重试。");
      });
  }, [currentSource, playbackCoverDefaultUrl, setPlaybackPosterVisible]);

  const renderPlaybackTabLabel = useCallback(
    ({
      glowClassName,
      icon,
      isSelected,
      title,
    }: {
      glowClassName: TabGlowClassName;
      icon: ReactNode;
      isSelected: boolean;
      title: string;
    }) => {
      return (
        <span
          className={`relative z-0 flex h-14 w-full items-center justify-center overflow-hidden text-sm font-semibold tracking-normal transition-colors before:pointer-events-none before:absolute before:left-1/2 before:top-1/2 before:-z-10 before:h-[72px] before:w-[88%] before:-translate-x-1/2 before:-translate-y-1/2 before:opacity-0 before:blur-[2px] before:transition-opacity ${glowClassName} ${
            isSelected
              ? "text-accent before:opacity-100"
              : "text-default-500 hover:text-foreground"
          }`}
        >
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute left-1/2 top-1/2 -z-10 h-8 w-[62%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[color-mix(in_srgb,var(--accent)_5%,transparent)] blur-[3px] transition-opacity ${
              isSelected ? "opacity-100" : "opacity-0"
            }`}
          />
          <span className="relative z-10 inline-flex items-center gap-2">
            {icon}
            {title}
          </span>
        </span>
      );
    },
    [],
  );

  const playbackTabs = [
    {
      children: (
        <div className="flex min-h-0 flex-1 flex-col gap-4 p-4 md:p-5">
          <div className="grid shrink-0 grid-cols-[minmax(0,1fr)_2rem] items-center gap-2">
            <div className="flex min-w-0 gap-2 overflow-x-auto [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {episodeGroups.map((group) => (
                <Button
                  key={group.key}
                  className="shrink-0"
                  size="small"
                  type={group.key === selectedGroupKey ? "primary" : "default"}
                  onClick={() => setSelectedGroupKey(group.key)}
                >
                  {group.label}
                </Button>
              ))}
            </div>
            <Button
              aria-label={isDescending ? "切换为正序" : "切换为倒序"}
              className="h-8 w-8 min-w-0 p-0"
              size="small"
              type="default"
              onClick={() => setIsDescending((value) => !value)}
            >
              {isDescending ? (
                <SortDescendingOutlined />
              ) : (
                <SortAscendingOutlined />
              )}
            </Button>
          </div>

          <Divider size="small" className="m-0 shrink-0" />

          <div className="grid max-h-107.5 min-h-0 flex-1 content-start grid-cols-5 gap-2 overflow-y-auto pr-1 sm:grid-cols-6 xl:max-h-none xl:grid-cols-5">
            {visibleEpisodes.map((episode) => (
              <button
                key={episode.number}
                type="button"
                aria-label={`${episode.title} ${episode.duration}`}
                className={`h-7 min-w-14 cursor-pointer rounded-lg border px-3 text-sm font-medium tabular-nums transition-colors ${
                  episode.number === activeEpisode
                    ? "border-accent bg-accent text-accent-foreground shadow-sm"
                    : "liquid-glass-subtle liquid-glass-interactive text-foreground/85 hover:text-foreground"
                }`}
                onClick={() => resetPlaybackForEpisode(episode.number)}
              >
                {episode.number}
              </button>
            ))}
          </div>
        </div>
      ),
      glowClassName: tabGlowClassNames[0],
      icon: <PlaySquareFilled />,
      key: "episodes",
      title: "选集",
    },
    {
      children: (
        <div className="flex max-h-122.5 min-h-0 flex-1 flex-col gap-3 p-4 md:p-5 xl:max-h-none">
          <div className="flex shrink-0 items-center justify-between gap-2">
            <span className="truncate text-xs text-default-500">
              {isRefreshingPlaybackSources
                ? sortedPlaybackSourceOptions.length > 0
                  ? `已发现 ${sortedPlaybackSourceOptions.length} 个源，检测中...`
                  : "正在重新搜索并检测..."
                : isLoadingPlaybackSources
                  ? "正在搜索可用源..."
                  : `共 ${sortedPlaybackSourceOptions.length} 个可用源`}
            </span>
            <Button
              size="small"
              type="default"
              disabled={
                isRefreshingPlaybackSources ||
                isSourceSwitching ||
                !playbackData?.index?.trim() ||
                !playbackData?.title.trim()
              }
              onClick={handleRefreshPlaybackSources}
            >
              <ReloadOutlined spin={isRefreshingPlaybackSources} />
              {isRefreshingPlaybackSources ? "检测中..." : "重新搜索测速"}
            </Button>
          </div>
          <Divider size="small" className="m-0 shrink-0" />
          <div
            data-playback-source-list=""
            className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1"
          >
            {playbackSourcesError ? (
              <p className="text-xs text-red-300">{playbackSourcesError}</p>
            ) : null}
            {!isLoadingPlaybackSources &&
            !isRefreshingPlaybackSources &&
            sortedPlaybackSourceOptions.length === 0 &&
            !playbackSourcesError ? (
              <p className="py-6 text-center text-xs text-default-400">
                暂无可用片源，可点击上方重新搜索测速
              </p>
            ) : null}
            {sortedPlaybackSourceOptions.length > 0 && (
              <>
                {sortedPlaybackSourceOptions.map((source) => {
                  const isCurrentSource =
                    source.key === playbackData?.progress_source &&
                    source.id === playbackData?.progress_id;

                  return (
                    <button
                      key={`${source.key}:${source.id}`}
                      data-playback-source-option=""
                      type="button"
                      className={`relative grid cursor-pointer gap-3 rounded-xl border p-4 text-left transition-colors ${
                        isCurrentSource
                          ? "border-accent bg-accent/12 shadow-sm backdrop-blur-md"
                          : "liquid-glass-subtle liquid-glass-interactive hover:border-accent"
                      }`}
                      disabled={isSourceSwitching}
                      onClick={() => switchPlaybackSource(source)}
                    >
                      {isCurrentSource ? (
                        <Tag
                          color="success"
                          variant="solid"
                          className="absolute right-3 top-3"
                        >
                          当前源
                        </Tag>
                      ) : null}
                      <span className="flex min-w-0 items-center gap-3 pr-16">
                        <span className="min-w-0 truncate font-medium text-foreground">
                          {source.name}
                        </span>
                      </span>
                      <span className="flex flex-wrap items-center justify-between gap-3 text-xs text-default-500">
                        <span className="flex min-w-0 flex-wrap items-center gap-2">
                          {(() => {
                            const displayQuality =
                              detectedQualityBySource[`${source.key}:${source.id}`] ??
                              source.quality?.trim();

                            return displayQuality ? (
                              <Tag color={getPlaybackQualityTagColor(displayQuality)}>
                                {displayQuality}
                              </Tag>
                            ) : null;
                          })()}
                          <Tag color={getPlaybackSourcePingTagColor(source.ping)}>
                            延迟 {formatPlaybackSourcePingLabel(source)}
                          </Tag>
                        </span>
                        <Tag>{source.total_episodes} 集</Tag>
                      </span>
                    </button>
                  );
                })}
              </>
            )}
          </div>
        </div>
      ),
      glowClassName: tabGlowClassNames[1],
      icon: <GlobalOutlined />,
      key: "sources",
      title: "换源",
    },
  ] as const;
  const activePlaybackTab =
    playbackTabs.find((tab) => tab.key === selectedTabKey) ?? playbackTabs[0];
  const selectPlaybackTab = useCallback((key: string) => {
    setSelectedTabKey(key);
  }, []);

  if (hasPlaybackPlaceholderError || !playbackData) {
    return (
      <div className="min-h-screen px-4 py-5 text-foreground md:px-6 lg:px-8">
        <div className="mx-auto grid w-full max-w-400 gap-5">
          <div className="liquid-glass grid min-h-[50vh] place-items-center rounded-2xl px-6 text-center">
            <div className="grid w-full max-w-6xl justify-items-center gap-5 py-8">
              <div className="grid max-w-2xl justify-items-center gap-3">
                <span className="grid h-14 w-14 place-items-center rounded-full border border-white/12 bg-white/8 text-2xl text-red-300">
                  <WarningOutlined />
                </span>
                <h1 className="text-lg font-semibold tracking-normal">
                  播放信息不可用
                </h1>
                <p className="text-sm leading-6 text-default-500">
                  {placeholderMessage}
                </p>
              </div>
              {playbackIndex?.trim() && playbackKeyword?.trim() ? (
                <section className="grid w-full gap-3 text-left">
                  <div className="flex items-center justify-between gap-3">
                    <h2 className="text-sm font-semibold text-default-700">
                      可用片源
                    </h2>
                    {placeholderSourceLoading ? (
                      <span className="text-xs text-default-400">
                        正在加载...
                      </span>
                    ) : null}
                  </div>
                  {placeholderSourceError ? (
                    <p className="text-sm text-red-300">
                      {placeholderSourceError}
                    </p>
                  ) : null}
                  {!placeholderSourceLoading &&
                  placeholderSourceOptions.length === 0 &&
                  !placeholderSourceError ? (
                    <p className="text-sm text-default-400">
                      没有找到可切换的片源。
                    </p>
                  ) : null}
                  <div
                    role="list"
                    aria-label="可用片源列表"
                    className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4"
                  >
                    {sortedPlaceholderSourceOptions.map((source) => {
                      const sourceName =
                        source.name.trim() ||
                        source.source_name.trim() ||
                        source.key;
                      const sourceProvider = source.source_name.trim() || "未知接口";
                      const sourceQuality =
                        detectedQualityBySource[`${source.key}:${source.id}`] ??
                        source.quality?.trim();

                      return (
                        <div key={`${source.key}:${source.id}`} role="listitem">
                          <a
                            className="liquid-glass-subtle liquid-glass-interactive group grid min-h-36 cursor-pointer content-between gap-4 rounded-xl p-4 text-left hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                            href={createPlayUrl({
                              id: source.id,
                              source: source.key,
                            })}
                            title={`${sourceName} / ${source.key} / ${source.id}`}
                          >
                            <span className="grid min-w-0 gap-3">
                              <span className="flex min-w-0 items-start justify-between gap-3">
                                <span className="min-w-0 truncate text-sm font-semibold text-foreground">
                                  {sourceName}
                                </span>
                                {sourceQuality ? (
                                  <Tag
                                    color={getPlaybackQualityTagColor(sourceQuality)}
                                    className="m-0 shrink-0"
                                  >
                                    {sourceQuality}
                                  </Tag>
                                ) : null}
                              </span>
                              <span className="grid gap-2 text-xs text-default-500">
                                <span className="flex min-w-0 items-center gap-2">
                                  <ApiOutlined aria-hidden="true" className="shrink-0 text-default-400" />
                                  <span className="min-w-0 truncate">
                                    {sourceProvider}
                                  </span>
                                </span>
                                <span className="grid grid-cols-2 gap-2">
                                  <span className="flex min-w-0 items-center gap-2">
                                    <GlobalOutlined aria-hidden="true" className="shrink-0 text-default-400" />
                                    <span className="min-w-0 truncate">
                                      源 {source.key}
                                    </span>
                                  </span>
                                  <span className="flex min-w-0 items-center gap-2">
                                    <NumberOutlined aria-hidden="true" className="shrink-0 text-default-400" />
                                    <span className="min-w-0 truncate">
                                      ID {source.id}
                                    </span>
                                  </span>
                                </span>
                              </span>
                            </span>
                            <span className="flex min-w-0 flex-wrap items-center justify-between gap-2 text-xs text-default-500">
                              <Tag
                                color={getPlaybackSourcePingTagColor(source.ping)}
                                className="m-0"
                              >
                                <ClockCircleOutlined aria-hidden="true" className="mr-1" />
                                延迟 {formatPlaybackSourcePing(source.ping)}
                              </Tag>
                              <Tag className="m-0">{source.total_episodes} 集</Tag>
                            </span>
                          </a>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    );
  }

  const skipButtonPortalHost = fullscreenHost ?? skipOverlayHost ?? artPlayerHost;
  const isPlayerFullscreen = isNativeFullscreen || isWebFullscreen;
  const fullscreenEpisodeTitleOverlay = isPlayerFullscreen ? (
    <div
      data-mixtv-fullscreen-episode-title="true"
      aria-live="polite"
      className="pointer-events-none select-none"
    >
      <span className="min-w-0 truncate font-medium text-white/95">
        {playbackData.title}
      </span>
      <span aria-hidden="true" className="shrink-0 text-white/45">
        ·
      </span>
      <span className="shrink-0 text-xs font-medium text-white/80 tabular-nums">
        第 {activeEpisode} 集
      </span>
    </div>
  ) : null;
  const manualSkipButton =
    activeAdSegment &&
    getEffectiveSkipModeForSegment(
      activeAdSegment,
      effectiveAdSkipSettings,
    ) !== "off" ? (
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          handleManualSkipAd();
        }}
        onDoubleClick={(event) => {
          event.stopPropagation();
        }}
        style={{
          position: "absolute",
          right: "1.25rem",
          bottom: "5.5rem",
          zIndex: 85,
          transform: "translate3d(0, 0, 0)",
          WebkitTransform: "translate3d(0, 0, 0)",
          willChange: "transform",
          isolation: "isolate",
        }}
        className="pointer-events-auto inline-flex cursor-pointer items-center gap-2 rounded-full border border-white/25 bg-black/80 px-4 py-2 text-xs font-medium text-white shadow-lg transition-colors hover:bg-black/95"
      >
        <FastForwardOutlined />
        <span>
          {activeAdSegment.kind === "intro"
            ? `跳过片头 (${activeAdRemainingSeconds}s)`
            : activeAdSegment.kind === "outro"
              ? hasNextEpisode
                ? `跳过片尾 · 下一集 (${activeAdRemainingSeconds}s)`
                : `跳过片尾 (${activeAdRemainingSeconds}s)`
              : `跳过广告 (${activeAdRemainingSeconds}s)`}
        </span>
        <span className="text-white/70">
          {activeAdSegment.source === "detected"
            ? "自动检测"
            : activeAdSegment.kind === "intro" || activeAdSegment.kind === "outro"
              ? activeAdSegment.scope === "series"
                ? "本剧"
                : "当前源"
              : activeAdSegment.label || "自定义"}
        </span>
      </button>
    ) : null;

  return (
    <div className="min-h-screen px-4 py-5 text-foreground md:px-6 lg:px-8">
      <div className="mx-auto grid w-full max-w-400 gap-5">
        <nav
          aria-label="播放导航"
          className="flex min-w-0 items-center gap-2 text-sm text-default-500"
        >
          <span className="truncate font-medium text-default-600 transition-colors hover:text-accent">
            {playbackData.title}
          </span>
          <RightOutlined className="text-xs" />
          <span className="truncate text-foreground">
            第 {activeEpisode} 集
          </span>
        </nav>

        <section className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px] 2xl:grid-cols-[minmax(0,1fr)_380px]">
          <div
            className={`relative aspect-video min-h-65 overflow-hidden bg-zinc-950 md:min-h-130 ${
              isWebFullscreen
                ? "fixed inset-x-0 top-16 z-50 aspect-auto h-[calc(100dvh-4rem)] min-h-0"
                : "rounded-2xl border border-(--glass-border) shadow-(--glass-shadow-elevated)"
            }`}
          >
            <div
              ref={artContainerRef}
              aria-label={`${playbackData.title} 第 ${activeEpisode} 集视频`}
              data-mixtv-artplayer="floating-glass-controls"
              className="absolute inset-0 z-20 h-full w-full bg-black"
            />
            {fullscreenEpisodeTitleOverlay && skipButtonPortalHost
              ? createPortal(fullscreenEpisodeTitleOverlay, skipButtonPortalHost)
              : null}
            {manualSkipButton
              ? skipButtonPortalHost
                ? createPortal(manualSkipButton, skipButtonPortalHost)
                : manualSkipButton
              : null}
            <div className="pointer-events-none absolute inset-0 bg-linear-to-b from-transparent via-transparent to-black/30" />
          </div>
          {playbackError ? (
            <p className="px-1 text-sm text-red-300">{playbackError}</p>
          ) : null}

          <div className="liquid-glass-elevated overflow-hidden rounded-2xl xl:relative">
            <div className="flex flex-col xl:absolute xl:inset-0">
              <div
                role="tablist"
                aria-label="播放侧栏"
                className="grid shrink-0 grid-cols-2 border-b border-(--ant-color-border)"
              >
                {playbackTabs.map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={selectedTabKey === tab.key}
                    aria-controls={`playback-tab-panel-${tab.key}`}
                    id={`playback-tab-${tab.key}`}
                    className="min-w-0 cursor-pointer border-0 bg-transparent p-0 text-inherit outline-none focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:ring-inset"
                    onClick={() => selectPlaybackTab(tab.key)}
                  >
                    {renderPlaybackTabLabel({
                      glowClassName: tab.glowClassName,
                      icon: tab.icon,
                      isSelected: selectedTabKey === tab.key,
                      title: tab.title,
                    })}
                  </button>
                ))}
              </div>
              <div
                role="tabpanel"
                id={`playback-tab-panel-${activePlaybackTab.key}`}
                aria-labelledby={`playback-tab-${activePlaybackTab.key}`}
                className="flex min-h-0 flex-1 flex-col"
              >
                {activePlaybackTab.children}
              </div>
            </div>
          </div>
        </section>

        <section className="liquid-glass grid gap-5 rounded-2xl p-4 md:grid-cols-[180px_minmax(0,1fr)] md:p-5">
          <div className="relative aspect-2/3 w-36 overflow-hidden rounded-lg bg-default-100 md:w-full">
            <Image
              src={playbackData.cover || playbackCoverDefaultUrl}
              alt={`${playbackData.title} 封面`}
              fill
              className="object-cover"
              sizes="(max-width: 768px) 144px, 180px"
              priority
            />
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0">
                <h2 className="mt-1 text-2xl font-semibold tracking-normal text-foreground">
                  {playbackData.title}
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {(() => {
                  const formatSkipModeLabel = (mode: "auto" | "manual" | "off") =>
                    mode === "auto" ? "自动" : mode === "manual" ? "手动" : "关";
                  const activeCount =
                    mergeAdSkipSegments(
                      detectedAdSegments,
                      adSkipRule,
                      seriesAdConfig,
                      undefined,
                      detectedIntroOutro,
                    ).filter(
                      (segment) =>
                        getEffectiveSkipModeForSegment(
                          segment,
                          effectiveAdSkipSettings,
                        ) !== "off",
                    ).length +
                    (effectiveAdSkipSettings.outroSeconds > 0 &&
                    effectiveAdSkipSettings.introOutroSkipMode !== "off"
                      ? 1
                      : 0);
                  const adLabel = formatSkipModeLabel(
                    effectiveAdSkipSettings.adSkipMode,
                  );
                  const ioLabel = formatSkipModeLabel(
                    effectiveAdSkipSettings.introOutroSkipMode,
                  );

                  return (
                    <Button
                      size="small"
                      type="default"
                      onClick={() => setAdSkipModalOpen(true)}
                    >
                      <ScissorOutlined />
                      {`跳过 · 广告${adLabel} · 片头尾${ioLabel}${activeCount > 0 ? ` (${activeCount})` : ""}`}
                    </Button>
                  );
                })()}
                <Button
                  aria-pressed={isFavorite}
                  disabled={isFavoritePending}
                  size="small"
                  type={isFavorite ? "primary" : "default"}
                  onClick={toggleFavorite}
                >
                  {isFavorite ? <HeartFilled /> : <HeartOutlined />}
                  {isFavorite ? "已收藏" : "收藏"}
                </Button>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              {currentSourceName ? (
                <Tag
                  color="processing"
                  className="rounded-full px-3 text-sm font-semibold"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <GlobalOutlined />
                    {currentSourceName}
                  </span>
                </Tag>
              ) : null}
              {playbackData.tags.map((tag) => (
                <Tag key={tag} className="rounded-full px-2.5 text-[11px]">
                  {tag}
                </Tag>
              ))}
            </div>

            <Divider className="my-5" />

            <p className="mt-5 text-sm leading-7 text-default-600">
              {playbackData.description}
            </p>
          </div>
        </section>
      </div>
      <AdSkipSettingsModal
        open={adSkipModalOpen}
        onClose={() => setAdSkipModalOpen(false)}
        sourceKey={currentSourceKey}
        sourceName={currentSourceName}
        seriesTitle={playbackData.title}
        seriesKey={currentSeriesAdKey}
        rule={adSkipRule}
        seriesConfig={seriesAdConfig}
        detectedSegments={detectedAdSegments}
        detectedIntroOutro={detectedIntroOutro}
        getCurrentTime={getCurrentPlaybackTime}
        getDuration={getCurrentPlaybackDuration}
        onRuleChange={handleAdSkipRuleChange}
        onSeriesConfigChange={handleSeriesAdConfigChange}
        onJumpToTime={(seconds) => {
          skipToPlaybackTime(seconds, "已跳至广告结束");
          setAdSkipModalOpen(false);
        }}
      />
    </div>
  );
}
