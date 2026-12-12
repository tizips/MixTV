export type AdSkipMode = "auto" | "manual" | "off";
export type AdSkipScope = "source" | "series";
export type AdSkipSegmentKind = "ad" | "intro" | "outro";
export type AdSkipOrigin = "series" | "source" | "detected" | "none";

export interface DanmakuItemLike {
  time: number;
  text: string;
}

export interface DetectedIntroOutro {
  introSeconds?: number;
  outroSeconds?: number;
}

export interface AdSkipRange {
  id: string;
  start: number;
  end: number;
  label?: string;
}

export interface AdSkipSegment {
  start: number;
  end: number;
  source: "detected" | "custom";
  scope?: AdSkipScope;
  kind?: AdSkipSegmentKind;
  label?: string;
}

export interface SourceAdSkipRule {
  enableAutoDetect: boolean;
  enableAutoIntroOutro?: boolean;
  skipMode: AdSkipMode;
  introSeconds?: number;
  outroSeconds?: number;
  customRanges: AdSkipRange[];
}

export interface SeriesAdSkipConfig {
  skipMode?: AdSkipMode;
  introOutroSkipMode?: AdSkipMode;
  enableAutoDetect?: boolean;
  enableAutoIntroOutro?: boolean;
  introSeconds?: number;
  outroSeconds?: number;
  customRanges: AdSkipRange[];
}

export interface UserAdSkipSettings {
  sourceRules: Record<string, SourceAdSkipRule>;
  seriesConfigs: Record<string, SeriesAdSkipConfig>;
}

export interface HlsFragmentLike {
  start: number;
  duration: number;
  cc: number;
  url?: string;
  relurl?: string;
}

export const defaultIntroOutroSkipMode: AdSkipMode = "auto";

export const defaultSourceAdSkipRule: SourceAdSkipRule = {
  enableAutoDetect: true,
  enableAutoIntroOutro: true,
  skipMode: "auto",
  customRanges: [],
};

export const defaultSeriesAdSkipConfig: SeriesAdSkipConfig = {
  customRanges: [],
};

export const adSkipStorageKey = "mixtv.playback.ad-skip-rules.v1";
export const seriesAdSkipStorageKey = "mixtv.playback.ad-skip-series.v1";

function cloneDefaultRule(): SourceAdSkipRule {
  return {
    enableAutoDetect: defaultSourceAdSkipRule.enableAutoDetect,
    enableAutoIntroOutro: defaultSourceAdSkipRule.enableAutoIntroOutro,
    skipMode: defaultSourceAdSkipRule.skipMode,
    customRanges: [],
  };
}

function cloneDefaultSeriesConfig(): SeriesAdSkipConfig {
  return {
    customRanges: [],
  };
}

export function createSeriesAdSkipKey(
  sourceKey: string,
  resourceId: string,
): string {
  const normalizedSource = sourceKey.trim();
  const normalizedId = resourceId.trim();

  if (!normalizedSource || !normalizedId) {
    return "";
  }

  return `${normalizedSource}:${normalizedId}`;
}

export function resolveEffectiveAdSkipSettings(
  sourceRule: SourceAdSkipRule,
  seriesConfig?: SeriesAdSkipConfig | null,
  detectedIntroOutro?: DetectedIntroOutro | null,
): {
  adSkipMode: AdSkipMode;
  introOutroSkipMode: AdSkipMode;
  skipMode: AdSkipMode;
  enableAutoDetect: boolean;
  enableAutoIntroOutro: boolean;
  introSeconds: number;
  outroSeconds: number;
  introSource: AdSkipOrigin;
  outroSource: AdSkipOrigin;
} {
  const adSkipMode = sourceRule.skipMode;
  const introOutroSkipMode =
    seriesConfig?.introOutroSkipMode ??
    seriesConfig?.skipMode ??
    defaultIntroOutroSkipMode;
  const enableAutoIntroOutro =
    seriesConfig?.enableAutoIntroOutro ?? sourceRule.enableAutoIntroOutro ?? true;

  let introSeconds = 0;
  let introSource: AdSkipOrigin = "none";

  if (seriesConfig?.introSeconds !== undefined) {
    introSeconds = Math.max(0, seriesConfig.introSeconds);
    introSource = introSeconds > 0 ? "series" : "none";
  } else if (sourceRule.introSeconds !== undefined && sourceRule.introSeconds > 0) {
    introSeconds = sourceRule.introSeconds;
    introSource = "source";
  } else if (enableAutoIntroOutro && (detectedIntroOutro?.introSeconds ?? 0) > 0) {
    introSeconds = detectedIntroOutro!.introSeconds!;
    introSource = "detected";
  }

  let outroSeconds = 0;
  let outroSource: AdSkipOrigin = "none";

  if (seriesConfig?.outroSeconds !== undefined) {
    outroSeconds = Math.max(0, seriesConfig.outroSeconds);
    outroSource = outroSeconds > 0 ? "series" : "none";
  } else if (sourceRule.outroSeconds !== undefined && sourceRule.outroSeconds > 0) {
    outroSeconds = sourceRule.outroSeconds;
    outroSource = "source";
  } else if (enableAutoIntroOutro && (detectedIntroOutro?.outroSeconds ?? 0) > 0) {
    outroSeconds = detectedIntroOutro!.outroSeconds!;
    outroSource = "detected";
  }

  return {
    adSkipMode,
    introOutroSkipMode,
    skipMode: adSkipMode,
    enableAutoDetect: sourceRule.enableAutoDetect,
    enableAutoIntroOutro,
    introSeconds,
    outroSeconds,
    introSource,
    outroSource,
  };
}

export function getEffectiveSkipModeForSegment(
  segment: Pick<AdSkipSegment, "kind">,
  effective: { adSkipMode: AdSkipMode; introOutroSkipMode: AdSkipMode },
): AdSkipMode {
  return segment.kind === "intro" || segment.kind === "outro"
    ? effective.introOutroSkipMode
    : effective.adSkipMode;
}

function normalizeUrlWithoutQuery(url: string): string {
  return (url.split(/[?#]/)[0] ?? "").trim();
}

function readFragmentUrl(fragment: HlsFragmentLike): string {
  if (typeof fragment.url === "string" && fragment.url.trim()) {
    return fragment.url.trim();
  }

  if (typeof fragment.relurl === "string" && fragment.relurl.trim()) {
    return fragment.relurl.trim();
  }

  return "";
}

export function extractFragmentPrefix(url: string): string {
  const clean = normalizeUrlWithoutQuery(url);
  const lastSlash = clean.lastIndexOf("/");

  return lastSlash >= 0 ? clean.slice(0, lastSlash + 1) : "";
}

interface FragmentBlock {
  cc: number;
  fragments: Array<{
    start: number;
    duration: number;
    prefix: string;
    urlKey: string;
  }>;
  start: number;
  end: number;
  duration: number;
}

export function detectM3u8AdSegments(fragments: HlsFragmentLike[]): AdSkipSegment[] {
  const valid = fragments.filter(
    (fragment) =>
      Number.isFinite(fragment.start) &&
      fragment.start >= 0 &&
      Number.isFinite(fragment.duration) &&
      fragment.duration > 0,
  );

  if (valid.length === 0) {
    return [];
  }

  const blocks: FragmentBlock[] = [];
  const prefixDurations = new Map<string, number>();
  let totalDuration = 0;

  for (const fragment of valid) {
    const rawUrl = readFragmentUrl(fragment);
    const urlKey = normalizeUrlWithoutQuery(rawUrl);
    const prefix = extractFragmentPrefix(rawUrl);

    totalDuration += fragment.duration;
    prefixDurations.set(prefix, (prefixDurations.get(prefix) ?? 0) + fragment.duration);

    const prevBlock = blocks[blocks.length - 1];
    const fragEnd = fragment.start + fragment.duration;

    if (!prevBlock || prevBlock.cc !== fragment.cc) {
      blocks.push({
        cc: fragment.cc,
        fragments: [
          {
            start: fragment.start,
            duration: fragment.duration,
            prefix,
            urlKey,
          },
        ],
        start: fragment.start,
        end: fragEnd,
        duration: fragment.duration,
      });
    } else {
      prevBlock.fragments.push({
        start: fragment.start,
        duration: fragment.duration,
        prefix,
        urlKey,
      });
      prevBlock.end = Math.max(prevBlock.end, fragEnd);
      prevBlock.duration += fragment.duration;
    }
  }

  if (blocks.length < 2 || totalDuration <= 0) {
    return [];
  }

  let mainPrefix = "";
  let mainPrefixDuration = -1;

  for (const [prefix, duration] of prefixDurations.entries()) {
    if (duration > mainPrefixDuration) {
      mainPrefix = prefix;
      mainPrefixDuration = duration;
    }
  }

  if (mainPrefixDuration / totalDuration < 0.5) {
    return [];
  }

  const urlBlockSets = new Map<string, Set<number>>();

  blocks.forEach((block, blockIndex) => {
    for (const fragment of block.fragments) {
      if (!fragment.urlKey) {
        continue;
      }

      let blockSet = urlBlockSets.get(fragment.urlKey);

      if (!blockSet) {
        blockSet = new Set<number>();
        urlBlockSets.set(fragment.urlKey, blockSet);
      }

      blockSet.add(blockIndex);
    }
  });

  const detectedBlocks: AdSkipSegment[] = [];

  for (const block of blocks) {
    if (block.duration < 3 || block.duration > 180) {
      continue;
    }

    const blockPrefixDurations = new Map<string, number>();

    for (const fragment of block.fragments) {
      blockPrefixDurations.set(
        fragment.prefix,
        (blockPrefixDurations.get(fragment.prefix) ?? 0) + fragment.duration,
      );
    }

    let dominantPrefix = "";
    let dominantDuration = -1;

    for (const [prefix, duration] of blockPrefixDurations.entries()) {
      if (duration > dominantDuration) {
        dominantPrefix = prefix;
        dominantDuration = duration;
      }
    }

    let duplicateCount = 0;

    for (const fragment of block.fragments) {
      if (fragment.urlKey && (urlBlockSets.get(fragment.urlKey)?.size ?? 0) > 1) {
        duplicateCount += 1;
      }
    }

    const isMinorityPrefix = dominantPrefix !== mainPrefix;
    const isDuplicateBlock = duplicateCount >= block.fragments.length / 2;

    if (isMinorityPrefix || isDuplicateBlock) {
      detectedBlocks.push({
        start: block.start,
        end: block.end,
        source: "detected",
        label: "自动检测广告",
      });
    }
  }

  if (detectedBlocks.length === 0) {
    return [];
  }

  detectedBlocks.sort((left, right) => left.start - right.start || left.end - right.end);

  const merged: AdSkipSegment[] = [];

  for (const segment of detectedBlocks) {
    const previous = merged[merged.length - 1];

    if (previous && segment.start - previous.end < 0.5) {
      previous.end = Math.max(previous.end, segment.end);
    } else {
      merged.push({ ...segment });
    }
  }

  return merged;
}

function medianOfSorted(sorted: number[]): number {
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]!
    : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

const introCoordinateKeywordRe = /(?:空降|正片|跳过片头|片头|跳过\s*op|op\s*结束)/i;
const introTimestampRe = /(\d{1,2})\s*[:：]\s*(\d{2})/;
const introEndKeywordRe =
  /(?:正片开始|空降成功|跳过片头|片头结束|op\s*结束|欢迎空降|感谢指路|指路成功)/i;
const outroKeywordRe =
  /(?:下集预告|片尾曲|片尾|ed\s*来了|ed\s*好听|完结撒花|下周见|下集见|明天见|意犹未尽|卡在这里|又卡点|结束了)/i;

export function detectIntroOutroFromDanmaku(
  items: DanmakuItemLike[],
  duration?: number,
): DetectedIntroOutro {
  const valid = items.filter(
    (item) =>
      Number.isFinite(item.time) &&
      item.time >= 0 &&
      typeof item.text === "string" &&
      item.text.trim().length > 0,
  );

  if (valid.length === 0) {
    return {};
  }

  const hasDuration =
    typeof duration === "number" && Number.isFinite(duration) && duration > 0;
  const introMax = hasDuration ? Math.min(240, duration * 0.35) : 240;

  let introSeconds: number | undefined;

  // 1. Explicit coordinate votes in early danmaku (e.g. "空降 02:15").
  const coordinateVotes: number[] = [];

  for (const item of valid) {
    if (item.time > 240) {
      continue;
    }

    const text = item.text.trim();
    if (!introCoordinateKeywordRe.test(text)) {
      continue;
    }

    const match = text.match(introTimestampRe);
    if (!match) {
      continue;
    }

    const mins = Number(match[1]);
    const secs = Number(match[2]);
    if (!Number.isFinite(mins) || !Number.isFinite(secs) || secs >= 60) {
      continue;
    }

    const targetSec = mins * 60 + secs;
    if (targetSec >= 25 && targetSec <= introMax) {
      coordinateVotes.push(targetSec);
    }
  }

  if (coordinateVotes.length > 0) {
    coordinateVotes.sort((a, b) => a - b);
    const clusters: number[][] = [];

    for (const vote of coordinateVotes) {
      const current = clusters[clusters.length - 1];
      if (!current || vote - current[0]! > 10) {
        clusters.push([vote]);
      } else {
        current.push(vote);
      }
    }

    let bestCluster = clusters[0]!;
    for (const cluster of clusters) {
      if (cluster.length > bestCluster.length) {
        bestCluster = cluster;
      }
    }

    introSeconds = Math.round(medianOfSorted(bestCluster));
  } else {
    // 2. Intro-end keyword cluster in [25, introMax].
    const introHits = valid
      .filter(
        (item) =>
          item.time >= 25 &&
          item.time <= introMax &&
          introEndKeywordRe.test(item.text.trim()),
      )
      .map((item) => item.time)
      .sort((a, b) => a - b);

    if (introHits.length >= 2) {
      let bestWindow: number[] = [];
      let right = 0;

      for (let left = 0; left < introHits.length; left += 1) {
        while (right < introHits.length && introHits[right]! - introHits[left]! <= 8) {
          right += 1;
        }
        if (right - left > bestWindow.length) {
          bestWindow = introHits.slice(left, right);
        }
      }

      if (bestWindow.length >= 2) {
        introSeconds = Math.round(medianOfSorted(bestWindow));
      }
    }
  }

  // 3. Outro detection near the end of videos longer than 5 minutes.
  let outroSeconds: number | undefined;

  if (hasDuration && duration > 300) {
    const outroMin = Math.max(duration - 300, duration * 0.65);
    const outroMax = duration - 10;
    const outroHits = valid
      .filter(
        (item) =>
          item.time >= outroMin &&
          item.time <= outroMax &&
          outroKeywordRe.test(item.text.trim()),
      )
      .map((item) => item.time)
      .sort((a, b) => a - b);

    if (outroHits.length >= 2) {
      const preferredMinHits = valid.length > 200 ? 3 : 2;
      let chosenWindow: number[] = [];
      let bestWindow: number[] = [];
      let right = 0;

      for (let left = 0; left < outroHits.length; left += 1) {
        while (right < outroHits.length && outroHits[right]! - outroHits[left]! <= 10) {
          right += 1;
        }
        const windowSlice = outroHits.slice(left, right);
        if (chosenWindow.length === 0 && windowSlice.length >= preferredMinHits) {
          chosenWindow = windowSlice;
        }
        if (windowSlice.length > bestWindow.length) {
          bestWindow = windowSlice;
        }
      }

      const targetWindow = chosenWindow.length > 0 ? chosenWindow : bestWindow;
      if (targetWindow.length >= 2) {
        const outroStart = medianOfSorted(targetWindow.slice(0, 3));
        const candidateOutro = Math.round(duration - outroStart);
        if (candidateOutro >= 15 && candidateOutro <= 240) {
          outroSeconds = candidateOutro;
        }
      }
    }
  }

  return {
    ...(introSeconds !== undefined ? { introSeconds } : {}),
    ...(outroSeconds !== undefined ? { outroSeconds } : {}),
  };
}

export function mergeAdSkipSegments(
  detected: AdSkipSegment[],
  rule: SourceAdSkipRule,
  seriesConfig?: SeriesAdSkipConfig | null,
  duration?: number,
  detectedIntroOutro?: DetectedIntroOutro | null,
): AdSkipSegment[] {
  const result: AdSkipSegment[] = [];
  const {
    enableAutoDetect,
    introSeconds,
    outroSeconds,
    introSource,
    outroSource,
  } = resolveEffectiveAdSkipSettings(rule, seriesConfig, detectedIntroOutro);

  if (enableAutoDetect) {
    for (const segment of detected) {
      if (
        Number.isFinite(segment.start) &&
        Number.isFinite(segment.end) &&
        segment.start >= 0 &&
        segment.end > segment.start
      ) {
        result.push(segment);
      }
    }
  }

  const pushCustomRanges = (
    ranges: AdSkipRange[],
    scope: AdSkipScope,
    defaultLabel: string,
  ) => {
    for (const range of ranges) {
      if (
        Number.isFinite(range.start) &&
        Number.isFinite(range.end) &&
        range.start >= 0 &&
        range.end > range.start
      ) {
        result.push({
          start: range.start,
          end: range.end,
          source: "custom",
          scope,
          label: range.label?.trim() || defaultLabel,
        });
      }
    }
  };

  pushCustomRanges(rule.customRanges, "source", "自定义广告");
  if (seriesConfig?.customRanges.length) {
    pushCustomRanges(seriesConfig.customRanges, "series", "本剧广告");
  }

  if (
    introSeconds > 0 &&
    (duration === undefined ||
      !Number.isFinite(duration) ||
      duration <= 0 ||
      introSeconds < duration)
  ) {
    result.push({
      start: 0,
      end: introSeconds,
      source: introSource === "detected" ? "detected" : "custom",
      ...(introSource === "series" || introSource === "source"
        ? { scope: introSource }
        : {}),
      kind: "intro",
      label: introSource === "detected" ? "自动检测片头" : "片头",
    });
  }

  if (
    outroSeconds > 0 &&
    typeof duration === "number" &&
    Number.isFinite(duration) &&
    duration > outroSeconds + 1
  ) {
    result.push({
      start: duration - outroSeconds,
      end: duration,
      source: outroSource === "detected" ? "detected" : "custom",
      ...(outroSource === "series" || outroSource === "source"
        ? { scope: outroSource }
        : {}),
      kind: "outro",
      label: outroSource === "detected" ? "自动检测片尾" : "片尾",
    });
  }

  return result.sort((left, right) => left.start - right.start || left.end - right.end);
}

export function findActiveAdSegment(
  segments: AdSkipSegment[],
  currentTime: number,
): AdSkipSegment | null {
  if (!Number.isFinite(currentTime) || currentTime < 0) {
    return null;
  }

  for (const segment of segments) {
    const endLimit = segment.kind === "outro" ? segment.end : segment.end - 0.3;
    if (currentTime >= segment.start && currentTime < endLimit) {
      return segment;
    }
  }

  return null;
}

export function getAdSegmentKey(segment: AdSkipSegment): string {
  return `${segment.source}:${segment.scope ?? "default"}:${segment.kind ?? "ad"}:${segment.start.toFixed(1)}-${segment.end.toFixed(1)}`;
}

export function formatAdTime(seconds: number): string {
  const safeSeconds = Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds) : 0;
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const secs = safeSeconds % 60;

  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  return `${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function parseAdTime(input: string): number | null {
  const trimmed = input.trim();

  if (!trimmed) {
    return null;
  }

  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const value = Number(trimmed);
    return Number.isFinite(value) && value >= 0 ? value : null;
  }

  const parts = trimmed.split(":");

  if (parts.length !== 2 && parts.length !== 3) {
    return null;
  }

  if (parts.length === 2) {
    if (!/^\d+$/.test(parts[0]) || !/^\d+(\.\d+)?$/.test(parts[1])) {
      return null;
    }

    const minutes = Number(parts[0]);
    const seconds = Number(parts[1]);

    if (!Number.isFinite(minutes) || !Number.isFinite(seconds) || minutes < 0 || seconds < 0 || seconds >= 60) {
      return null;
    }

    return minutes * 60 + seconds;
  }

  if (!/^\d+$/.test(parts[0]) || !/^\d+$/.test(parts[1]) || !/^\d+(\.\d+)?$/.test(parts[2])) {
    return null;
  }

  const hours = Number(parts[0]);
  const minutes = Number(parts[1]);
  const seconds = Number(parts[2]);

  if (
    !Number.isFinite(hours) ||
    !Number.isFinite(minutes) ||
    !Number.isFinite(seconds) ||
    hours < 0 ||
    minutes < 0 ||
    minutes >= 60 ||
    seconds < 0 ||
    seconds >= 60
  ) {
    return null;
  }

  return hours * 3600 + minutes * 60 + seconds;
}

function normalizeCustomRange(raw: unknown): AdSkipRange | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }

  const record = raw as Record<string, unknown>;
  const id = typeof record.id === "string" ? record.id.trim() : "";
  const start = typeof record.start === "number" ? record.start : Number(record.start);
  const end = typeof record.end === "number" ? record.end : Number(record.end);
  const label = typeof record.label === "string" && record.label.trim() ? record.label.trim() : undefined;

  if (!id || !Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) {
    return null;
  }

  return label ? { id, start, end, label } : { id, start, end };
}

function normalizeDurationSeconds(raw: unknown): number | undefined {
  if (raw === undefined || raw === null || raw === "") {
    return undefined;
  }

  const value = typeof raw === "number" ? raw : Number(raw);

  if (!Number.isFinite(value) || value < 0) {
    return undefined;
  }

  return value;
}

export function normalizeSourceAdSkipRule(raw: unknown): SourceAdSkipRule {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return cloneDefaultRule();
  }

  const record = raw as Record<string, unknown>;
  const skipMode: AdSkipMode =
    record.skipMode === "auto" || record.skipMode === "manual" || record.skipMode === "off"
      ? record.skipMode
      : defaultSourceAdSkipRule.skipMode;
  const enableAutoDetect =
    typeof record.enableAutoDetect === "boolean"
      ? record.enableAutoDetect
      : defaultSourceAdSkipRule.enableAutoDetect;
  const enableAutoIntroOutro =
    typeof record.enableAutoIntroOutro === "boolean"
      ? record.enableAutoIntroOutro
      : (defaultSourceAdSkipRule.enableAutoIntroOutro ?? true);
  const introSeconds = normalizeDurationSeconds(record.introSeconds);
  const outroSeconds = normalizeDurationSeconds(record.outroSeconds);
  const customRanges = Array.isArray(record.customRanges)
    ? record.customRanges
        .map(normalizeCustomRange)
        .filter((range): range is AdSkipRange => range !== null)
    : [];

  return {
    enableAutoDetect,
    enableAutoIntroOutro,
    skipMode,
    ...(introSeconds === undefined ? {} : { introSeconds }),
    ...(outroSeconds === undefined ? {} : { outroSeconds }),
    customRanges,
  };
}

export function normalizeSeriesAdSkipConfig(raw: unknown): SeriesAdSkipConfig {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return cloneDefaultSeriesConfig();
  }

  const record = raw as Record<string, unknown>;
  const skipMode: AdSkipMode | undefined =
    record.skipMode === "auto" || record.skipMode === "manual" || record.skipMode === "off"
      ? record.skipMode
      : undefined;
  const introOutroSkipMode: AdSkipMode | undefined =
    record.introOutroSkipMode === "auto" ||
    record.introOutroSkipMode === "manual" ||
    record.introOutroSkipMode === "off"
      ? record.introOutroSkipMode
      : undefined;
  const enableAutoDetect: boolean | undefined =
    typeof record.enableAutoDetect === "boolean" ? record.enableAutoDetect : undefined;
  const enableAutoIntroOutro: boolean | undefined =
    typeof record.enableAutoIntroOutro === "boolean"
      ? record.enableAutoIntroOutro
      : undefined;
  const introSeconds = normalizeDurationSeconds(record.introSeconds);
  const outroSeconds = normalizeDurationSeconds(record.outroSeconds);
  const customRanges = Array.isArray(record.customRanges)
    ? record.customRanges
        .map(normalizeCustomRange)
        .filter((range): range is AdSkipRange => range !== null)
    : [];

  return {
    ...(skipMode === undefined ? {} : { skipMode }),
    ...(introOutroSkipMode === undefined ? {} : { introOutroSkipMode }),
    ...(enableAutoDetect === undefined ? {} : { enableAutoDetect }),
    ...(enableAutoIntroOutro === undefined ? {} : { enableAutoIntroOutro }),
    ...(introSeconds === undefined ? {} : { introSeconds }),
    ...(outroSeconds === undefined ? {} : { outroSeconds }),
    customRanges,
  };
}

function readStoredRuleMap<T>(
  storageKey: string,
  normalize: (raw: unknown) => T,
): Record<string, T> {
  if (typeof window === "undefined") {
    return {};
  }

  try {
    const raw = window.localStorage.getItem(storageKey);

    if (!raw) {
      return {};
    }

    const parsed = JSON.parse(raw) as unknown;

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }

    const entries: Record<string, T> = {};

    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      const normalizedKey = key.trim();

      if (normalizedKey) {
        entries[normalizedKey] = normalize(value);
      }
    }

    return entries;
  } catch {
    return {};
  }
}

function writeStoredRuleMap<T>(storageKey: string, value: Record<string, T>) {
  if (typeof window === "undefined") {
    return;
  }

  try {
    window.localStorage.setItem(storageKey, JSON.stringify(value));
  } catch {
    // Ignore storage write errors (e.g. private browsing quota).
  }
}

export function isEmptySeriesAdSkipConfig(config: SeriesAdSkipConfig): boolean {
  return (
    config.skipMode === undefined &&
    config.introOutroSkipMode === undefined &&
    config.enableAutoDetect === undefined &&
    config.enableAutoIntroOutro === undefined &&
    config.introSeconds === undefined &&
    config.outroSeconds === undefined &&
    config.customRanges.length === 0
  );
}

export function replaceAllSourceAdSkipRules(
  rules: Record<string, SourceAdSkipRule>,
): Record<string, SourceAdSkipRule> {
  const nextRules: Record<string, SourceAdSkipRule> = {};

  for (const [key, value] of Object.entries(rules)) {
    const normalizedKey = key.trim();

    if (normalizedKey) {
      nextRules[normalizedKey] = normalizeSourceAdSkipRule(value);
    }
  }

  writeStoredRuleMap(adSkipStorageKey, nextRules);

  return nextRules;
}

export function replaceAllSeriesAdSkipConfigs(
  configs: Record<string, SeriesAdSkipConfig>,
): Record<string, SeriesAdSkipConfig> {
  const nextConfigs: Record<string, SeriesAdSkipConfig> = {};

  for (const [key, value] of Object.entries(configs)) {
    const normalizedKey = key.trim();

    if (!normalizedKey) {
      continue;
    }

    const normalizedConfig = normalizeSeriesAdSkipConfig(value);

    if (!isEmptySeriesAdSkipConfig(normalizedConfig)) {
      nextConfigs[normalizedKey] = normalizedConfig;
    }
  }

  writeStoredRuleMap(seriesAdSkipStorageKey, nextConfigs);

  return nextConfigs;
}

export function readAllSourceAdSkipRules(): Record<string, SourceAdSkipRule> {
  return readStoredRuleMap(adSkipStorageKey, normalizeSourceAdSkipRule);
}

export function getSourceAdSkipRule(sourceKey: string): SourceAdSkipRule {
  const normalizedKey = sourceKey.trim();

  if (!normalizedKey) {
    return cloneDefaultRule();
  }

  const allRules = readAllSourceAdSkipRules();
  const stored = allRules[normalizedKey];

  return stored
    ? {
        enableAutoDetect: stored.enableAutoDetect,
        enableAutoIntroOutro: stored.enableAutoIntroOutro ?? true,
        skipMode: stored.skipMode,
        ...(stored.introSeconds === undefined ? {} : { introSeconds: stored.introSeconds }),
        ...(stored.outroSeconds === undefined ? {} : { outroSeconds: stored.outroSeconds }),
        customRanges: stored.customRanges.map((range) => ({ ...range })),
      }
    : cloneDefaultRule();
}

export function saveSourceAdSkipRule(
  sourceKey: string,
  rule: SourceAdSkipRule,
): Record<string, SourceAdSkipRule> {
  const normalizedKey = sourceKey.trim();
  const allRules = readAllSourceAdSkipRules();

  if (!normalizedKey) {
    return allRules;
  }

  const normalizedRule = normalizeSourceAdSkipRule(rule);
  const nextRules: Record<string, SourceAdSkipRule> = {
    ...allRules,
    [normalizedKey]: normalizedRule,
  };

  writeStoredRuleMap(adSkipStorageKey, nextRules);

  return nextRules;
}

export function readAllSeriesAdSkipConfigs(): Record<string, SeriesAdSkipConfig> {
  return readStoredRuleMap(seriesAdSkipStorageKey, normalizeSeriesAdSkipConfig);
}

export function getSeriesAdSkipConfig(seriesKey: string): SeriesAdSkipConfig {
  const normalizedKey = seriesKey.trim();

  if (!normalizedKey) {
    return cloneDefaultSeriesConfig();
  }

  const allConfigs = readAllSeriesAdSkipConfigs();
  const stored = allConfigs[normalizedKey];

  return stored
    ? {
        ...(stored.skipMode === undefined ? {} : { skipMode: stored.skipMode }),
        ...(stored.introOutroSkipMode === undefined
          ? {}
          : { introOutroSkipMode: stored.introOutroSkipMode }),
        ...(stored.enableAutoDetect === undefined
          ? {}
          : { enableAutoDetect: stored.enableAutoDetect }),
        ...(stored.enableAutoIntroOutro === undefined
          ? {}
          : { enableAutoIntroOutro: stored.enableAutoIntroOutro }),
        ...(stored.introSeconds === undefined ? {} : { introSeconds: stored.introSeconds }),
        ...(stored.outroSeconds === undefined ? {} : { outroSeconds: stored.outroSeconds }),
        customRanges: stored.customRanges.map((range) => ({ ...range })),
      }
    : cloneDefaultSeriesConfig();
}

export function saveSeriesAdSkipConfig(
  seriesKey: string,
  config: SeriesAdSkipConfig,
): Record<string, SeriesAdSkipConfig> {
  const normalizedKey = seriesKey.trim();
  const allConfigs = readAllSeriesAdSkipConfigs();

  if (!normalizedKey) {
    return allConfigs;
  }

  const normalizedConfig = normalizeSeriesAdSkipConfig(config);
  const isEmpty = isEmptySeriesAdSkipConfig(normalizedConfig);

  const nextConfigs: Record<string, SeriesAdSkipConfig> = { ...allConfigs };

  if (isEmpty) {
    delete nextConfigs[normalizedKey];
  } else {
    nextConfigs[normalizedKey] = normalizedConfig;
  }

  writeStoredRuleMap(seriesAdSkipStorageKey, nextConfigs);

  return nextConfigs;
}
