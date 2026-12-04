import { createDbAdapter } from "@/infrastructure/db/db-adapter";
import type { DbPort } from "@/shared/db/db-port";

export type StatsBucketKind = "page" | "api" | "third-party";

export interface PageVisitStatInput {
  durationMs?: number;
}

export interface ApiRequestStatInput {
  durationMs?: number;
  ok: boolean;
}

export interface ThirdPartyRequestStatInput {
  durationMs?: number;
  ok: boolean;
}

export interface TrafficMinuteMetric {
  averageDurationMs: number;
  count: number;
  failCount: number;
  successCount: number;
  totalDurationMs: number;
}

export interface TrafficSnapshot {
  checkedAt: string;
  minuteKey: string;
  page: TrafficMinuteMetric;
  api: TrafficMinuteMetric;
  thirdParty: TrafficMinuteMetric;
}

export interface TrafficDaySummary {
  dayKey: string;
  label: string;
  page: TrafficMinuteMetric;
  api: TrafficMinuteMetric;
  thirdParty: TrafficMinuteMetric;
}

export interface TrafficTimelinePoint {
  dayKey: string;
  label: string;
  minuteKey: string;
  page: TrafficMinuteMetric;
  api: TrafficMinuteMetric;
  thirdParty: TrafficMinuteMetric;
}

export interface TrafficOverview {
  checkedAt: string;
  currentMinute: TrafficSnapshot;
  dailySummaries: TrafficDaySummary[];
  timeline: TrafficTimelinePoint[];
}

type StatsStore = DbPort;

interface TrafficStatRow {
  day_key: unknown;
  minute_key: unknown;
  kind: unknown;
  count: unknown;
  duration_ms: unknown;
  success_count: unknown;
  fail_count: unknown;
}

const statsTtlSeconds = 8 * 24 * 60 * 60;

let statsStore: StatsStore | null = null;

function getStatsStore() {
  statsStore ??= createDbAdapter();

  return statsStore;
}

export function createStatsStore() {
  return createDbAdapter();
}

export function resetStatsStoreForTest() {
  statsStore = null;
}

function now() {
  return new Date();
}

function toUtcMinuteParts(date: Date) {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  const hour = String(date.getUTCHours()).padStart(2, "0");
  const minute = String(date.getUTCMinutes()).padStart(2, "0");

  return {
    dayKey: `${year}-${month}-${day}`,
    minuteKey: `${hour}:${minute}`,
  };
}

function normalizeDurationMs(value: number | undefined) {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return 0;
  }

  return Math.floor(value);
}

function readCount(value: unknown) {
  const num = typeof value === "number" ? value : Number(value);
  return Number.isFinite(num) && num > 0 ? Math.round(num) : 0;
}

function createEmptyMetric(): TrafficMinuteMetric {
  return {
    averageDurationMs: 0,
    count: 0,
    failCount: 0,
    successCount: 0,
    totalDurationMs: 0,
  };
}

function getUtcDateParts(date: Date) {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");

  return { dayKey: `${year}-${month}-${day}` };
}

function getUtcMinuteLabel(date: Date) {
  const hour = String(date.getUTCHours()).padStart(2, "0");
  const minute = String(date.getUTCMinutes()).padStart(2, "0");

  return `${hour}:${minute}`;
}

function getDayLabel(dayKey: string) {
  const date = new Date(`${dayKey}T00:00:00.000Z`);

  if (Number.isNaN(date.getTime())) {
    return dayKey;
  }

  return new Intl.DateTimeFormat("zh-CN", {
    day: "2-digit",
    month: "short",
    timeZone: "UTC",
  }).format(date);
}

function toMetric(row?: TrafficStatRow): TrafficMinuteMetric {
  if (!row) {
    return createEmptyMetric();
  }

  const count = readCount(row.count);
  const totalDurationMs = readCount(row.duration_ms);
  const successCount = readCount(row.success_count);
  const failCount = readCount(row.fail_count);

  return {
    averageDurationMs: count > 0 ? Math.round(totalDurationMs / count) : 0,
    count,
    failCount,
    successCount,
    totalDurationMs,
  };
}

function addToMetric(target: TrafficMinuteMetric, row: TrafficStatRow) {
  target.count += readCount(row.count);
  target.totalDurationMs += readCount(row.duration_ms);
  target.successCount += readCount(row.success_count);
  target.failCount += readCount(row.fail_count);
}

function finalizeMetric(metric: TrafficMinuteMetric): TrafficMinuteMetric {
  return {
    ...metric,
    averageDurationMs: metric.count > 0 ? Math.round(metric.totalDurationMs / metric.count) : 0,
  };
}

async function recordStat(
  kind: StatsBucketKind,
  input: { countDelta?: number; durationMs?: number; ok?: boolean },
  timestamp = now(),
) {
  if (process.env.NODE_ENV === "test") {
    return;
  }

  const { dayKey, minuteKey } = toUtcMinuteParts(timestamp);
  const countDelta = Math.trunc(input.countDelta ?? 0);
  const durationDelta = normalizeDurationMs(input.durationMs);
  const successDelta = input.ok === true ? 1 : 0;
  const failDelta = input.ok === false ? 1 : 0;
  const expiresAt = new Date(timestamp.getTime() + statsTtlSeconds * 1000).toISOString();

  try {
    await getStatsStore().query(
      `INSERT INTO traffic_stats (
         day_key, minute_key, kind, count, duration_ms, success_count, fail_count, expires_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (day_key, minute_key, kind) DO UPDATE SET
         count = traffic_stats.count + EXCLUDED.count,
         duration_ms = traffic_stats.duration_ms + EXCLUDED.duration_ms,
         success_count = traffic_stats.success_count + EXCLUDED.success_count,
         fail_count = traffic_stats.fail_count + EXCLUDED.fail_count,
         expires_at = EXCLUDED.expires_at`,
      [
        dayKey,
        minuteKey,
        kind,
        countDelta,
        durationDelta,
        successDelta,
        failDelta,
        expiresAt,
      ],
    );
  } catch {
    // Stats collection must never break the request flow.
  }
}

export async function recordPageVisit(input: PageVisitStatInput = {}) {
  await recordStat("page", { countDelta: 1, durationMs: input.durationMs });
}

export async function recordPageDuration(input: PageVisitStatInput = {}) {
  await recordStat("page", { durationMs: input.durationMs });
}

export async function recordApiRequest(input: ApiRequestStatInput) {
  await recordStat("api", { countDelta: 1, durationMs: input.durationMs, ok: input.ok });
}

export async function recordThirdPartyRequest(input: ThirdPartyRequestStatInput) {
  await recordStat("third-party", { countDelta: 1, durationMs: input.durationMs, ok: input.ok });
}

export async function getTrafficSnapshot(timestamp = now()): Promise<TrafficSnapshot> {
  if (process.env.NODE_ENV === "test") {
    return {
      checkedAt: timestamp.toISOString(),
      minuteKey: `${toUtcMinuteParts(timestamp).dayKey} ${toUtcMinuteParts(timestamp).minuteKey}`,
      page: createEmptyMetric(),
      api: createEmptyMetric(),
      thirdParty: createEmptyMetric(),
    };
  }

  const { dayKey, minuteKey } = toUtcMinuteParts(timestamp);

  try {
    const result = await getStatsStore().query<TrafficStatRow>(
      `SELECT day_key, minute_key, kind, count, duration_ms, success_count, fail_count
       FROM traffic_stats
       WHERE day_key = $1 AND minute_key = $2 AND expires_at > NOW()`,
      [dayKey, minuteKey],
    );

    const byKind = new Map<string, TrafficStatRow>();
    for (const row of result.rows) {
      if (typeof row.kind === "string") {
        byKind.set(row.kind, row);
      }
    }

    return {
      checkedAt: timestamp.toISOString(),
      minuteKey: `${dayKey} ${minuteKey}`,
      page: toMetric(byKind.get("page")),
      api: toMetric(byKind.get("api")),
      thirdParty: toMetric(byKind.get("third-party")),
    };
  } catch {
    return {
      checkedAt: timestamp.toISOString(),
      minuteKey: `${dayKey} ${minuteKey}`,
      page: createEmptyMetric(),
      api: createEmptyMetric(),
      thirdParty: createEmptyMetric(),
    };
  }
}

export async function getTrafficOverview({
  dayCount = 7,
  now: nowProvider = now,
  timelineMinutes = 180,
}: {
  dayCount?: number;
  now?: () => Date;
  timelineMinutes?: number;
} = {}): Promise<TrafficOverview> {
  const current = nowProvider();
  const safeDayCount = Math.max(1, Math.floor(dayCount));
  const safeTimelineMinutes = Math.max(1, Math.floor(timelineMinutes));
  const currentMinute = await getTrafficSnapshot(current);

  if (process.env.NODE_ENV === "test") {
    return {
      checkedAt: current.toISOString(),
      currentMinute,
      dailySummaries: Array.from({ length: safeDayCount }, (_, index) => {
        const dayOffset = safeDayCount - index - 1;
        const date = new Date(current.getTime() - dayOffset * 24 * 60 * 60 * 1000);
        const { dayKey } = getUtcDateParts(date);

        return {
          dayKey,
          label: getDayLabel(dayKey),
          page: createEmptyMetric(),
          api: createEmptyMetric(),
          thirdParty: createEmptyMetric(),
        };
      }),
      timeline: Array.from({ length: safeTimelineMinutes }, (_, index) => {
        const minuteOffset = safeTimelineMinutes - index - 1;
        const date = new Date(current.getTime() - minuteOffset * 60 * 1000);
        const { dayKey } = getUtcDateParts(date);
        const minuteKey = getUtcMinuteLabel(date);

        return {
          dayKey,
          label: minuteKey,
          minuteKey,
          page: createEmptyMetric(),
          api: createEmptyMetric(),
          thirdParty: createEmptyMetric(),
        };
      }),
    };
  }

  const dayKeys = Array.from({ length: safeDayCount }, (_, index) => {
    const dayOffset = safeDayCount - index - 1;
    const date = new Date(current.getTime() - dayOffset * 24 * 60 * 60 * 1000);
    return getUtcDateParts(date).dayKey;
  });

  const result = await getStatsStore().query<TrafficStatRow>(
    `SELECT day_key, minute_key, kind, count, duration_ms, success_count, fail_count
     FROM traffic_stats
     WHERE day_key = ANY($1) AND expires_at > NOW()`,
    [dayKeys],
  );

  const dayTotals = new Map<string, { page: TrafficMinuteMetric; api: TrafficMinuteMetric; thirdParty: TrafficMinuteMetric }>();
  const minuteRows = new Map<string, TrafficStatRow>();

  for (const row of result.rows) {
    const dayKey = typeof row.day_key === "string" ? row.day_key : "";
    const minuteKey = typeof row.minute_key === "string" ? row.minute_key : "";
    const kind = typeof row.kind === "string" ? row.kind : "";

    if (!dayKey || !minuteKey || !kind) {
      continue;
    }

    let totals = dayTotals.get(dayKey);
    if (!totals) {
      totals = {
        page: createEmptyMetric(),
        api: createEmptyMetric(),
        thirdParty: createEmptyMetric(),
      };
      dayTotals.set(dayKey, totals);
    }

    if (kind === "page") {
      addToMetric(totals.page, row);
    } else if (kind === "api") {
      addToMetric(totals.api, row);
    } else if (kind === "third-party") {
      addToMetric(totals.thirdParty, row);
    }

    minuteRows.set(`${dayKey}:${minuteKey}:${kind}`, row);
  }

  const dailySummaries = dayKeys.map((dayKey) => {
    const totals = dayTotals.get(dayKey);
    return {
      dayKey,
      label: getDayLabel(dayKey),
      page: totals ? finalizeMetric(totals.page) : createEmptyMetric(),
      api: totals ? finalizeMetric(totals.api) : createEmptyMetric(),
      thirdParty: totals ? finalizeMetric(totals.thirdParty) : createEmptyMetric(),
    };
  });

  const timeline = Array.from({ length: safeTimelineMinutes }, (_, index) => {
    const minuteOffset = safeTimelineMinutes - index - 1;
    const date = new Date(current.getTime() - minuteOffset * 60 * 1000);
    const { dayKey } = getUtcDateParts(date);
    const minuteKey = getUtcMinuteLabel(date);

    return {
      dayKey,
      label: minuteKey,
      minuteKey,
      page: toMetric(minuteRows.get(`${dayKey}:${minuteKey}:page`)),
      api: toMetric(minuteRows.get(`${dayKey}:${minuteKey}:api`)),
      thirdParty: toMetric(minuteRows.get(`${dayKey}:${minuteKey}:third-party`)),
    };
  });

  return {
    checkedAt: current.toISOString(),
    currentMinute,
    dailySummaries,
    timeline,
  };
}

export function formatDurationMs(value: number) {
  if (!Number.isFinite(value) || value <= 0) {
    return "0ms";
  }

  if (value < 1000) {
    return `${Math.round(value)}ms`;
  }

  const seconds = value / 1000;
  return `${seconds >= 10 ? seconds.toFixed(1) : seconds.toFixed(2)}s`;
}

export function formatRate(count: number, totalDurationMs: number) {
  return `${Math.round(count)} 次 · ${formatDurationMs(totalDurationMs)}`;
}
